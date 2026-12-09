import tempfile
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient

from server.app import create_app
from server.plan import Plan
from test_plan import Provider


class HttpPlanTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.origin = "http://127.0.0.1:8080"
        self.provider = Provider()
        self.plan = Plan(Path(self.tmp.name), self.provider, self.origin)
        self.client = TestClient(create_app(self.plan), base_url=self.origin)
        status = self.client.get("/api/ai/status")
        self.headers = {"Origin": self.origin, "X-Archive-CSRF": status.json()["csrf"]}

    def test_browser_session_through_summary(self):
        login = self.client.post("/api/ai/login", headers=self.headers)
        query = parse_qs(urlsplit(login.json()["url"]).query)
        callback = self.client.get("/auth/callback", params={"state":query["state"][0],
                                   "client_id":"oaiapp_test", "code":"once"}, follow_redirects=False)
        self.assertEqual(callback.status_code,303)
        self.assertEqual(callback.headers["referrer-policy"], "no-referrer")
        self.assertTrue(self.client.get("/api/ai/status").json()["permitted"])
        self.assertEqual(self.client.get("/api/ai/models").json()["models"][0]["slug"], "model")
        reply = self.client.post("/api/ai/summary",headers=self.headers,json={"body":"금요일에 초안 검토", "model":"model"})
        self.assertEqual(reply.status_code, 200)
        self.assertEqual(self.provider.calls[-1], ("model","금요일에 초안 검토"))
        self.assertTrue(self.client.post("/api/ai/disconnect",headers=self.headers).json()["revoked"])
        self.assertFalse(self.plan.status()["connected"])

    def test_only_local_ui_can_start_a_request(self):
        self.assertEqual(self.client.get("/api/ai/status",headers={"host":"unrelated.invalid"}).status_code,403)
        for headers in [{}, {**self.headers,"Origin":"https://unrelated.invalid"}]:
            res = self.client.post("/api/ai/login",headers=headers)
            self.assertEqual(res.status_code,403)
        self.assertFalse(self.provider.calls)
