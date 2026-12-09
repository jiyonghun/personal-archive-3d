import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from server.plan import Plan, PlanError, PERMISSION


class Provider:
    def __init__(self):
        self.grants = PERMISSION
        self.calls = []
        self.refresh_count = 0
        self.subject = "person"

    def exchange(self, **fields):
        self.calls.append(fields)
        if fields["grant_type"] == "refresh_token":
            self.refresh_count += 1
        return dict(access_token="access", refresh_token="renew", id_token="identity",
                    scope=self.grants, token_type="Bearer", expires_in=3600)

    def identify(self, token, client, nonce):
        return self.subject

    def models(self, token):
        return [{"slug": "model", "name": "Test model"}]

    def summarize(self, token, model, body):
        self.calls.append((model, body))
        return "발표 초안을 금요일에 검토한다."

    def revoke(self, client, token):
        return True


class PlanTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.provider = Provider()
        self.plan = Plan(self.path, self.provider, "http://127.0.0.1:8080")

    def start(self):
        url = self.plan.start("browser")
        return {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}

    def connect(self):
        args = self.start()
        self.plan.finish(dict(state=args["state"], client_id="oaiapp_test", code="once"), "browser")

    def test_register_once_and_bind_to_browser(self):
        args = self.start()
        self.assertEqual(args["client_id"], "dynamic_agent_client")
        self.assertEqual(args["code_challenge_method"], "S256")
        callback = dict(state=args["state"], client_id="oaiapp_test", code="once")
        with self.assertRaises(PlanError):
            self.plan.finish(callback, "other browser")
        self.assertFalse(self.provider.calls)
        self.plan.finish(callback, "browser")
        with self.assertRaises(PlanError):
            self.plan.finish(callback, "browser")
        self.assertEqual(self.provider.calls[0]["client_id"], "oaiapp_test")
        self.assertEqual(self.provider.calls[0]["redirect_uri"], args["redirect_uri"])

    def test_missing_plan_grant_never_sends_memo(self):
        self.provider.grants = "openid"
        self.connect()
        self.assertFalse(self.plan.status()["permitted"])
        with self.assertRaises(PlanError):
            self.plan.summary("메모")
        self.assertEqual(len(self.provider.calls), 1)

    def test_summary_restart_and_disconnect(self):
        self.connect()
        self.plan.catalog()
        self.plan.choose("model")
        self.assertEqual(self.plan.summary("금요일에 발표 초안 검토")["model"], "model")
        resumed = Plan(self.path, self.provider, self.plan.origin)
        self.assertTrue(resumed.status()["lastSuccess"])
        self.assertNotIn("access_token", resumed.status())
        resumed.disconnect()
        self.assertFalse(resumed.status()["connected"])
        self.assertEqual(parse_qs(urlparse(resumed.start("next")).query)["client_id"], ["oaiapp_test"])

    def test_invalid_state_and_oauth_denial(self):
        args = self.start()
        for state in ["wrong", args["state"]]:
            with self.assertRaises(PlanError):
                self.plan.finish(dict(state=state, error="access_denied"), "browser")
        self.assertFalse(self.provider.calls)

    def test_registered_subject_cannot_change(self):
        self.connect()
        self.provider.subject = "different"
        with self.assertRaises(PlanError):
            self.connect()
        self.assertTrue(self.plan.status()["connected"])

    def test_serialized_refresh_reused_by_next_request(self):
        self.connect()
        old = self.plan.record["tokens"]
        self.plan.save({**self.plan.record, "tokens": {**old, "expires": 0}})
        self.plan.catalog()
        self.plan.catalog()
        self.assertEqual(self.provider.refresh_count, 1)
        self.assertGreater(self.plan.record["tokens"]["expires"], 0)

    def test_unconfirmed_response_is_not_automatically_replayed(self):
        self.connect()
        self.plan.choose("model")
        attempts = []
        def fail(token, model, body):
            attempts.append(model)
            raise PlanError("완료 확인 필요", 502)
        self.provider.summarize = fail
        with self.assertRaises(PlanError):
            self.plan.summary("금요일에 초안 검토")
        self.assertEqual(attempts, ["model"])
        self.assertIsNone(self.plan.status()["lastSuccess"])
