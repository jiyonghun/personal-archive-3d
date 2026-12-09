import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from uuid import uuid4
from PIL import Image

from server import analysis, sources
from server.archive import Archive, SCHEMA
from server.vision import Vision


class VisionTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = Archive(Path(tmp.name) / "library.sqlite3")
        image = BytesIO()
        Image.new("RGB", (40, 60), "green").save(image, "PNG")
        self.raw = image.getvalue()
        self.sent = []
        def read(pixels, before_send):
            before_send()
            self.sent.append(pixels)
            return {"text": json.dumps({"transcription":"기차표 314", "description":"초록색 안내판"}), "model":"test"}
        self.worker = Vision(self.store, read)

    def put(self, allowed=False, name="자료.png", raw=None):
        key = str(uuid4())
        self.store.receive(key, name, self.raw if raw is None else raw, allow_ai=True, allow_visual=allowed)
        self.store.process_one()
        return key

    def test_consent_cache_location_and_restart(self):
        private = self.put()
        self.assertFalse(self.worker.process_one())
        first = self.put(True)
        self.assertTrue(self.worker.process_one())
        self.assertEqual(self.store.search("기차표"), [first])
        second = self.put(True)
        self.assertFalse(self.worker.process_one())
        self.assertEqual(len(self.sent), 1)
        self.assertNotIn(private, self.store.search("안내판"))
        self.worker.policy(first, False)
        self.store = Archive(self.store.path)
        for key in (first, second):
            hit = self.store.search_results("기차표")["locations"][key][0]
            self.assertEqual(hit["label"], "원본 이미지")
            self.assertEqual(self.store.location(key, 1, 1)["visual"]["description"], "초록색 안내판")
            self.assertEqual(self.store.original(key)["data"], self.raw)

    def test_revoke_while_waiting_blocks_dispatch(self):
        key = self.put(True)
        def revoke(pixels, check):
            self.worker.policy(key, False)
            check()
            self.fail("revoked input sent")
        self.worker.read = revoke
        self.worker.process_one()
        self.assertFalse(self.worker.process_one())
        self.assertEqual(self.store.snapshot()["items"][0]["visual"]["attempts"], 0)

    def test_ambiguous_delivery_requires_manual_retry(self):
        key = self.put(True)
        def interrupted(pixels, check):
            check()
            raise TimeoutError()
        Vision(self.store, interrupted).process_one()
        self.worker.recover()
        self.assertFalse(self.worker.process_one())
        self.worker.retry(key)
        self.assertTrue(self.worker.process_one())
        self.assertEqual(self.store.snapshot()["items"][0]["visual"]["attempts"], 2)

    def test_existing_m3_files_need_separate_picture_consent(self):
        path = self.store.path.with_name("v3.sqlite3")
        pdf = (Path(__file__).parent / "fixtures" / "vision" / "scan.pdf").read_bytes()
        with closing(sqlite3.connect(path)) as db, db:
            for schema in (SCHEMA,analysis.SCHEMA,sources.SCHEMA):
                db.executescript(schema)
            db.execute("UPDATE analysis_settings SET auto=1")
            for key,raw,kind,status,body in (("old-photo",self.raw,"IMAGE","stored",""),
                                           ("old-pdf",pdf,"PDF","ready","LOCAL-COVER\n")):
                digest = sha256(raw).hexdigest()
                db.execute("INSERT INTO originals VALUES(?,?)",(digest,raw))
                db.execute("""INSERT INTO jobs(id,title,filename,type,hash,status,revision,authoredMemo)
                              VALUES(?,?,?,?,?,?,1,0)""",(key,key,key,kind,digest,status))
                db.execute("INSERT INTO versions(job,revision,title,body) VALUES(?,1,?,?)",(key,key,body))
                if kind=="PDF":
                    sources.save(db,key,1,digest,[("",1,0,"LOCAL-COVER"),("",2,0,"")])
        store = Archive(path)
        self.assertTrue(store.process_one())
        worker = Vision(store,self.worker.read)
        self.assertFalse(worker.process_one())
        for row in store.snapshot()["items"]:
            self.assertTrue(row["allowed"])
            self.assertEqual(row["visual"]["state"],"local")
        worker.policy("old-pdf",True)
        worker.process_one()
        self.assertEqual(store.search_results("기차표")["locations"]["old-pdf"][0]["label"],"2쪽")
        self.assertIsNone(store.location("old-photo",2,1)["visual"])

    def test_mixed_pdf_only_sends_image_page(self):
        raw = (Path(__file__).parent / "fixtures" / "vision" / "scan.pdf").read_bytes()
        key = self.put(True, "mixed.pdf", raw)
        self.assertEqual(self.store.search("INDEX-COVER-159"), [key])
        self.worker.process_one()
        self.assertFalse(self.worker.process_one())
        self.assertEqual(len(self.sent), 1)
        self.assertIsNone(self.store.location(key, 1, 1)["visual"])
        self.assertEqual(self.store.search_results("기차표")["locations"][key][0]["label"], "2쪽")

    def test_partial_document_recovery_retries_only_unfinished_pages(self):
        data = BytesIO()
        image = Image.new("RGB",(60,40),"red")
        image.save(data,"PDF",save_all=True,append_images=[image,image])
        key = self.put(True, "scan.pdf", data.getvalue())
        self.worker.process_one()
        # A hard stop after dispatch leaves the outcome unknown. No automatic replay.
        class PowerLoss(BaseException):
            pass
        def terminate(pixels, check):
            check()
            raise PowerLoss()
        with self.assertRaises(PowerLoss):
            Vision(self.store, terminate).process_one()
        self.worker.recover()
        self.assertFalse(self.worker.process_one())
        progress = self.store.snapshot()["items"][0]["visual"]
        self.assertEqual((progress["done"], progress["attempts"], progress["state"]), (1,2,"blocked"))
        self.assertEqual(self.store.search_results("기차표")["locations"][key][0]["label"], "1쪽")
        self.worker.retry(key)
        while self.worker.process_one():
            pass
        with self.store.connection() as db:
            self.assertEqual([r[0] for r in db.execute("SELECT attempts FROM visual_cache ORDER BY page")], [1,2,1])

    def test_original_replayed_request_does_not_grant_permission(self):
        key = self.put(False)
        self.store.receive(key, "자료.png", self.raw, allow_visual=True)
        self.assertFalse(self.worker.process_one())
        self.worker.policy(key, True)
        self.assertTrue(self.worker.process_one())

    def test_invalid_image_never_sent(self):
        self.put(True, raw=b"not an image")
        self.assertFalse(self.worker.process_one())
        self.assertFalse(self.store.snapshot()["items"][0]["hasLocations"])
