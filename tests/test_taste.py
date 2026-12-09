import json
import random
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from PIL import Image, PngImagePlugin
from server.archive import Archive, ArchiveError
from server.taste import Experiments, schedule, tendencies
from server.backup import copy_archive


class TasteTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.archive=Archive(Path(tmp.name)/"db.sqlite3")
        self.service=Experiments(self.archive)
        self.key=str(uuid4())
        self.items=[]
        for i,color in enumerate(["white","black","orange","navy"]):
            raw=BytesIO()
            meta=PngImagePlugin.PngInfo()
            meta.add_text("Source","Private studio")
            Image.new("RGB",(90,70),color).save(raw,format="PNG",pnginfo=meta)
            doc=str(uuid4())
            self.archive.receive(doc,f"Private studio {i}.png",raw.getvalue(),allow_ai=False)
            self.archive.process_one()
            self.items.append({"doc":doc,"revision":1,"masks":[]})

    def test_balanced_distinct_pairs(self):
        for n in range(3,101):
            pairs=schedule(n,random.Random(3))
            appearances=[sum(i in pair for pair in pairs) for i in range(n)]
            self.assertGreater(min(appearances),0)
            self.assertLessEqual(max(appearances)-min(appearances),1)
            self.assertEqual(len({tuple(sorted(p)) for p in pairs}),len(pairs))
            self.assertTrue(all(a!=b for a,b in pairs))

    def test_blind_replay_restart_and_save(self):
        self.items[0]["masks"]=[[0,0,.5,.5]]
        self.service.create(self.key,"전시",self.items)
        self.service.create(self.key,"전시",self.items)
        self.assertEqual(len(self.service.history()),1)
        with self.assertRaises(ArchiveError):
            self.service.save(self.key,[0,1,2])
        state=self.service.get(self.key)
        while state["state"]=="voting":
            blind=json.dumps(state)
            self.assertNotIn("Private",blind)
            self.assertTrue(all(i["doc"] not in blind for i in self.items))
            n=state["round"]
            self.assertNotIn(b"Private studio",self.service.picture(self.key,n,"left"))
            self.service.vote(self.key,n,"left")
            self.service.vote(self.key,n,"left")
            with self.assertRaises(ArchiveError):
                self.service.vote(self.key,n,"right")
            state=self.service.get(self.key)
        self.assertEqual(sum(i["wins"] for i in state["items"]),state["total"])
        with self.assertRaises(ArchiveError):
            self.service.save(self.key,[1,1,2])
        self.service.save(self.key,[3,1,0])
        reopened=Experiments(Archive(self.archive.path)).get(self.key)
        self.assertEqual(reopened["basis"],[3,1,0])
        self.assertEqual(reopened["state"],"saved")

    def test_feature_counts_skip_near_ties(self):
        result=tendencies([[0,0,0],[100,0,0],[106,0,0]],[(0,1,1),(2,0,2),(1,2,1)])
        self.assertEqual(result["brightness"],{"higher":2,"lower":0})
        self.assertEqual(result["saturation"],{"higher":0,"lower":0})

    def test_duplicate_bytes_wrong_type_and_future_votes(self):
        clone=str(uuid4())
        self.archive.receive(clone,"another.png",self.archive.original(self.items[0]["doc"])["data"],allow_ai=False)
        self.archive.process_one()
        with self.assertRaises(ArchiveError):
            self.service.create(self.key,"작업",[*self.items[:2],{"doc":clone,"revision":1,"masks":[]}])
        note=str(uuid4())
        self.archive.receive(note,"memo.txt",b"text",allow_ai=False)
        self.archive.process_one()
        self.assertNotIn(note,[p["doc"] for p in self.service.images()])
        with self.assertRaises(ArchiveError):
            self.service.create(self.key,"작업",[*self.items[:2],{"doc":note,"revision":1,"masks":[]}])
        self.service.create(self.key,"작업",self.items)
        with self.assertRaises(ArchiveError):
            self.service.vote(self.key,2,"left")
        with self.assertRaises(ArchiveError):
            self.service.picture(self.key,2,"right")
        self.assertEqual(self.service.get(self.key)["round"],1)

    def test_deleting_image_preserves_experiment_and_other_library_images(self):
        self.service.create(self.key, "조명", self.items)
        doc = self.items[0]["doc"]
        before = self.service.picture(self.key, 1, "left")
        # Exercise the upgrade with existing comparison slots, votes and preview blobs.
        self.service.vote(self.key, 1, "left")
        with self.archive.connection(True) as db:
            db.execute("PRAGMA user_version=12")
        self.archive = Archive(self.archive.path)
        self.service = Experiments(self.archive)
        self.assertEqual(self.service.get(self.key)["round"], 2)
        self.archive.delete(doc, 1)
        self.assertEqual(self.service.picture(self.key, 1, "left"), before)
        self.assertEqual({row["doc"] for row in self.service.images()}, {i["doc"] for i in self.items[1:]})
        state = self.service.get(self.key)
        while state["state"] == "voting":
            self.service.vote(self.key, state["round"], "left")
            state = self.service.get(self.key)
        self.assertEqual(len(state["items"]), len(self.items))
        deleted = next(item for item in state["items"] if item["slot"] == 0)
        self.assertIsNone(deleted["doc"])
        self.assertTrue(deleted["previewUrl"].startswith(f"/api/taste/{self.key}/rounds/"))
        self.service.save(self.key, [0, 1, 2])
        self.assertEqual(self.service.get(self.key)["basis"], [0, 1, 2])
        with self.assertRaises(ArchiveError):
            self.archive.original(doc)

    def test_migrate_v9_and_backup_mid_experiment(self):
        with self.archive.connection(True) as db:
            for table in ("taste_pairs","taste_images","taste_sessions"):
                db.execute("DROP TABLE "+table)
            db.execute("ALTER TABLE quizzes DROP COLUMN generation")
            db.execute("PRAGMA user_version=9")
        upgraded=Experiments(Archive(self.archive.path))
        self.assertEqual(len(upgraded.images()),4)
        upgraded.create(self.key,"현장",self.items)
        upgraded.vote(self.key,1,"right")
        backup=self.archive.path.with_name("backup.sqlite3")
        copy_archive(self.archive.path,backup)
        restored=Experiments(Archive(backup))
        self.assertEqual(restored.get(self.key),upgraded.get(self.key))
        self.assertEqual(restored.picture(self.key,2,"left"),upgraded.picture(self.key,2,"left"))

    def test_invalid_document_or_mask_leaves_no_session(self):
        for bad in [[self.items[0]]*3,[*self.items[:2],dict(self.items[2],revision=99)],
                    [*self.items[:2],dict(self.items[2],masks=[[0,0,1,1]])]]:
            with self.assertRaises(ArchiveError):
                self.service.create(self.key,"전시",bad)
            self.assertEqual(self.service.history(),[])
