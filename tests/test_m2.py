import json
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4

from server.archive import Archive, ArchiveError
from server.analysis import Analyses
from server.plan import PlanError


class AnalysisTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = Archive(Path(tmp.name) / "library.sqlite3")
        self.calls = []
        self.during = lambda: None
        self.engine = Analyses(self.store, self.generate)

    def generate(self, instructions, payload, before_send):
        before_send()
        self.calls.append(payload)
        self.during()
        part = payload["sources"][0]
        return {"model":"test", "text":json.dumps({
            "category":"brand","tags":["브랜드", "패키지"],
            "claims":[{"text":"용기를 돌려준다.", "source":part["source"], "quote":part["text"]}]
        }, ensure_ascii=False)}

    def put(self, body="공병을 반납한다.", name="참고.md"):
        key = str(uuid4())
        self.store.receive(key, name, body.encode())
        self.store.process_one()
        return key

    def row(self, key):
        return next(r for r in self.store.snapshot()["items"] if r["id"] == key)

    def test_no_consent_no_call_then_grounded_analysis(self):
        key = self.put("🍀 유리병\n\n공병을 반납한다.")
        self.assertFalse(self.engine.process_one())
        self.engine.policy(key, True)
        self.assertTrue(self.engine.process_one())
        row = self.row(key)
        self.assertEqual(row["category"], "brand")
        claim = row["analysis"]["claims"][0]
        version = self.store.version(key, claim["revision"])
        self.assertEqual(version["body"][claim["start"]:claim["end"]], claim["quote"])
        self.assertEqual(self.store.search("패키지"), [key])

    def test_pin_survives_edit_and_old_result_not_published(self):
        key = self.put()
        self.engine.policy(key,True)
        self.engine.pin(key,"school")
        self.during = lambda: self.store.edit(key,1,"수정","새로운 본문")
        self.engine.process_one()
        self.assertIsNone(self.row(key)["analysis"])
        self.during = lambda: None
        self.engine.process_one()
        self.assertEqual(self.row(key)["category"],"school")
        self.assertEqual(self.row(key)["analysis"]["claims"][0]["revision"],2)

    def test_scope_excludes_private_and_rejects_fabrication(self):
        first = self.put()
        second = self.put("비공개 본문")
        self.engine.policy(first, True)
        self.engine.process_one()
        key = str(uuid4())
        scope = [{"id":doc,"revision":1} for doc in (first, second)]
        self.engine.ask(key,scope,"어떻게 반납하나요?")
        self.engine.ask(key,scope,"어떻게 반납하나요?")
        self.engine.process_one()
        answer = self.engine.get(key)
        self.assertEqual((answer["state"],answer["result"]["excluded"]),("done",1))
        self.assertNotIn("비공개",str(self.calls))
        self.engine.generate = lambda *_: {"model":"test","text":json.dumps({"claims":[{"text":"내용","source":"S1","quote":"가공된 인용"}]})}
        other = str(uuid4())
        self.engine.ask(other,scope,"질문")
        self.engine.process_one()
        self.assertEqual(self.engine.get(other)["state"],"failed")

    def test_revocation_quota_and_uncertain_request(self):
        key = self.put()
        self.engine.policy(key, True)
        def limited(*_):
            raise PlanError("한도",429)
        self.engine.generate = limited
        self.engine.process_one()
        self.assertEqual(self.row(key)["aiState"],"limited")
        self.assertEqual(self.store.search("공병"),[key])
        self.engine.retry_doc(key,1)
        self.engine.generate = self.generate
        self.during = lambda: self.engine.policy(key,False)
        self.engine.process_one()
        self.assertIsNone(self.row(key)["analysis"])
        self.engine.policy(key,True)
        with self.store.connection(True) as db:
            db.execute("UPDATE analyses SET state='running' WHERE state='queued'")
        self.engine.recover()
        self.assertEqual(self.row(key)["aiState"],"uncertain")
        self.assertFalse(self.engine.process_one())

    def test_new_input_default_only_affects_future_documents(self):
        first = self.put()
        self.engine.default(True)
        second = self.put()
        self.engine.default(False)
        self.assertTrue(self.engine.process_one())
        self.assertFalse(self.engine.process_one())
        self.assertTrue(self.row(second)["allowed"])
        self.assertFalse(self.row(first)["allowed"])


    def test_transmission_is_checked_at_the_provider_boundary(self):
        key = self.put()
        self.engine.policy(key,True)
        sent = []
        def waiting_for_plan(instructions,payload,before_send):
            self.engine.policy(key,False)
            before_send()
            sent.append(payload)
        self.engine.generate = waiting_for_plan
        self.engine.process_one()
        self.assertEqual(sent,[])
        self.assertEqual(self.row(key)["aiState"],"local")

    def test_delete_during_reanalysis_keeps_saved_answer_and_removes_document(self):
        doc = self.put()
        self.engine.policy(doc, True)
        self.engine.process_one()
        answer = str(uuid4())
        self.engine.ask(answer, [{"id": doc, "revision": 1}], "반납 방법")
        self.engine.process_one()
        saved = self.engine.get(answer)["result"]["claims"][0]
        self.engine.retry_doc(doc, 1)
        self.during = lambda: self.store.delete(doc, 1)
        self.assertTrue(self.engine.process_one())
        self.assertFalse(self.engine.process_one())
        self.assertEqual(self.store.search("반납"), [])
        self.assertEqual(self.engine.get(answer)["result"]["claims"][0]["quote"], saved["quote"])
        with self.assertRaises(ArchiveError):
            self.store.version(doc, 1)

    def test_restored_v1_and_private_upload_never_get_queued_by_default(self):
        from server.archive import SCHEMA
        import sqlite3
        legacy_path = self.store.path.with_name('legacy.sqlite3')
        db = sqlite3.connect(legacy_path)
        db.executescript(SCHEMA)
        db.close()
        legacy = Archive(legacy_path)
        engine = Analyses(legacy,self.generate)
        engine.default(True)
        key = str(uuid4())
        legacy.receive(key,"비공개.md",b'private',allow_ai=False)
        legacy.process_one()
        self.assertFalse(engine.process_one())
        self.assertEqual(legacy.search('private'),[key])

    def test_failed_reanalysis_keeps_last_good_search_and_manual_pin(self):
        key = self.put()
        self.engine.policy(key,True)
        self.engine.process_one()
        self.engine.pin(key,"life")
        self.engine.retry_doc(key,1)
        def fail(*args):
            raise PlanError("한도",429)
        self.engine.generate = fail
        self.engine.process_one()
        row = self.row(key)
        self.assertEqual((row["aiState"],row["category"]),("limited","life"))
        self.assertEqual(self.store.search("패키지"),[key])
        self.assertTrue(row["analysis"]["claims"])

    def test_scope_limit_retry_reuses_key_and_rechecks_scope(self):
        key = self.put()
        self.engine.policy(key,True)
        self.engine.process_one()
        answer = str(uuid4())
        self.engine.ask(answer,[{"id":key,"revision":1}],"질문")
        def fail(*args):
            raise PlanError("한도",429)
        self.engine.generate = fail
        self.engine.process_one()
        self.assertEqual(self.engine.get(answer)["state"],"limited")
        self.engine.policy(key,False)
        self.engine.retry_answer(answer)
        self.engine.process_one()
        self.assertEqual(self.engine.get(answer)["result"]["excluded"],1)
        self.assertEqual(len(self.engine.history()),1)
