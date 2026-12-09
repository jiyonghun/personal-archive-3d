from contextlib import closing
from hashlib import sha256
from pathlib import Path
import sqlite3
import tempfile
import unittest
from uuid import uuid4

from server.archive import Archive, SCHEMA
from server import analysis, sources, vision
from server.errors import ArchiveError

FIXTURES = Path(__file__).parent / "fixtures" / "m3"
CASES = [
    ("briefing.pptx","물비늘항로","슬라이드 3"),
    ("fieldwork.hwpx","은방울화단","문단 5"),
    ("field-notes.pdf","청자빛진열대","2쪽"),
    ("meeting.docx","솔방울서가","문단 3"),
    ("ledger.xlsx","별무리인쇄소","봄 예산!C5"),
    ("meeting.doc","솔방울서가","문단 3"),
    ("ledger.xls","별무리인쇄소","봄 예산!C5"),
]


class SourceTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path=Path(tmp.name)/"sample.sqlite3"
        self.store=Archive(self.path)

    def put(self,name,raw):
        key=str(uuid4())
        self.store.receive(key,name,raw,allow_ai=False)
        self.assertTrue(self.store.process_one())
        return key

    def test_real_files_search_and_open_original_location(self):
        for filename,term,label in CASES:
            with self.subTest(filename=filename):
                raw=(FIXTURES/filename).read_bytes()
                key=self.put(filename,raw)
                resp=self.store.search_results(term)
                self.assertIn(key,resp["ids"])
                hit=resp["locations"][key][0]
                self.assertEqual(hit["label"],label)
                view=self.store.location(key,hit["revision"],hit["seq"])
                target=view["target"]
                self.assertIn(term,target["text"])
                version=self.store.version(key,hit["revision"])
                self.assertEqual(version["body"][target["start"]:target["end"]],target["text"])
                self.assertEqual(self.store.original(key)["data"],raw)
                if filename.endswith("pptx"):
                    self.assertEqual(self.store.search_results("돌고래부두")["locations"][key][0]["label"],"슬라이드 3")
                    self.assertEqual(self.store.location(key,1,2)["target"]["text"],"")
                    self.assertEqual(self.store.search("발표자전용암호문구"),[])
                if filename.endswith("hwpx"):
                    cells=self.store.search_results("산들나비풀")["locations"][key]
                    self.assertEqual([(c["label"],c["total"]) for c in cells],[("문단 8",1)])
                    self.assertTrue(any("둘째 구역" in p["text"] for p in view["context"]))
                if filename.endswith("pdf"):
                    self.assertEqual(self.store.page_image(key,1,hit["seq"])[:8],b'\x89PNG\r\n\x1a\n')
                if filename.endswith("docx"):
                    self.assertEqual(self.store.search_results("청록편집팀")["locations"][key][0]["label"],"문단 6")
                if filename.endswith("xlsx"):
                    self.assertIn("42000",[c["text"] for c in view["context"]])
                    self.assertIn("D6",self.store.search_results("84000")["locations"][key][0]["label"])
                self.assertNotIn(key,self.store.search_results(filename)["locations"])
                with self.assertRaises(ArchiveError):
                    self.store.location(key,999,1)

    def test_damaged_input_keeps_original_and_worker_accepts_next_file(self):
        for ext in ["pdf","xlsx","docx","doc","xls","pptx","hwpx"]:
            raw=b'damaged'
            key=self.put("읽기불가."+ext,raw)
            row=next(r for r in self.store.snapshot()["items"] if r["id"]==key)
            self.assertEqual(row["status"],"stored")
            self.assertTrue(row["error"])
            self.assertEqual(self.store.original(key)["data"],raw)
        self.put("normal.txt",b"normal")

    def test_upgrade_preserves_original_revision_and_job_id(self):
        key=str(uuid4())
        raw=(FIXTURES/'field-notes.pdf').read_bytes()
        # A genuine v2 database from the previous schema, with a stored-only PDF.
        old=self.path.with_name("m2.sqlite3")
        with closing(sqlite3.connect(old)) as db, db:
            db.executescript(SCHEMA)
            db.executescript(analysis.SCHEMA)
            db.execute("INSERT INTO originals VALUES('test',?)",(raw,))
            db.execute("INSERT INTO jobs(id,title,filename,type,hash,authoredMemo) VALUES(?,?,?,?,?,0)",
                       (key,'옛 자료','old.pdf','PDF','test'))
            db.execute("INSERT INTO versions(job,revision,title,body) VALUES(?,1,'옛 자료','')",(key,))
            db.execute("UPDATE jobs SET status='stored',revision=1,annotation='주석' WHERE id=?",(key,))
            db.execute("UPDATE doc_policy SET allowed=1,pin='work' WHERE doc=?",(key,))
        upgraded=Archive(old)
        self.assertTrue(upgraded.process_one())
        self.assertFalse(Archive(old).process_one())
        row=upgraded.snapshot()["items"][0]
        self.assertEqual((row["id"],row["annotation"],row["pin"]),(key,"주석","work"))
        self.assertEqual(upgraded.version(key,1)["body"],"")
        self.assertEqual(upgraded.original(key)["data"],raw)
        self.assertEqual(upgraded.search("청자빛진열대"),[key])
        self.assertFalse(row["allowed"])

    def test_image_only_pdf_has_a_real_page_and_no_body_hit(self):
        from io import BytesIO
        from PIL import Image
        buf=BytesIO()
        Image.new("RGB",(200,140),"#5c827e").save(buf,format="PDF")
        key=self.put("스캔 자료.pdf",buf.getvalue())
        row=self.store.snapshot()["items"][0]
        self.assertEqual(row["status"],"stored")
        self.assertIn("이미지 판독",row["error"])
        self.assertTrue(row["hasLocations"])
        self.assertEqual(self.store.location(key,1,1)["target"]["label"],"1쪽")
        self.assertEqual(self.store.page_image(key,1,1)[:8],b'\x89PNG\r\n\x1a\n')
        self.assertEqual(self.store.search_results("스캔")["locations"],{})

    def test_all_matches_pagination_and_stable_paragraph_numbers(self):
        from zipfile import ZipFile
        from io import BytesIO
        out=BytesIO()
        with ZipFile(FIXTURES/"meeting.docx") as original, ZipFile(out,"w") as doc:
            for part in original.namelist():
                raw=original.read(part)
                if part=="word/document.xml":
                    insert='<w:p></w:p>'+('<w:p><w:r><w:t>은하색 구절</w:t></w:r></w:p>'*25)
                    raw=raw.replace(b'<w:sectPr',insert.encode()+b'<w:sectPr',1)
                doc.writestr(part,raw)
        key=self.put("여러 곳.docx",out.getvalue())
        hits=self.store.search_results("은하색")["locations"][key]
        self.assertEqual((len(hits),hits[0]["total"],hits[0]["label"]),(3,25,"문단 8"))
        first=self.store.matching_locations(key,"은하색",0)
        second=self.store.matching_locations(key,"은하색",20)
        self.assertEqual((len(first),len(second)),(20,5))
        self.assertEqual(len({p["seq"] for p in first+second}),25)

    def test_ai_claim_reopens_cell_and_backup_keeps_locator(self):
        import json
        from server.backup import copy_archive
        key=self.put("예산.xlsx",(FIXTURES/"ledger.xlsx").read_bytes())
        def respond(instructions,payload,before_send):
            before_send()
            line=next(p for p in payload["sources"] if "별무리인쇄소" in p["text"])
            return {"model":"fixture","text":json.dumps({"category":"work","tags":["인쇄"],
                "claims":[{"text":"거래처는 별무리인쇄소다.","source":line["source"],"quote":"별무리인쇄소"}]})}
        engine=analysis.Analyses(self.store,respond)
        engine.policy(key,True)
        self.assertTrue(engine.process_one())
        dest=self.path.with_name("copy.sqlite3")
        copy_archive(self.path,dest)
        restored=Archive(dest)
        claim=restored.snapshot()["items"][0]["analysis"]["claims"][0]
        self.assertEqual(claim["location"]["label"],"봄 예산!C5")
        self.assertEqual(restored.location(key,claim["revision"],claim["location"]["seq"])["target"]["text"],claim["quote"])

    def test_v4_office_upgrade_preserves_history_without_automatic_transmission(self):
        path=self.path.with_name("v4.sqlite3")
        files=("briefing.pptx","fieldwork.hwpx")
        with closing(sqlite3.connect(path)) as db, db:
            for schema in (SCHEMA,analysis.SCHEMA,sources.SCHEMA,vision.SCHEMA):
                db.executescript(schema)
            db.execute("UPDATE analysis_settings SET auto=1")
            for name in files:
                raw=(FIXTURES/name).read_bytes()
                digest=sha256(raw).hexdigest()
                db.execute("INSERT INTO originals VALUES(?,?)",(digest,raw))
                db.execute("""INSERT INTO jobs(id,title,filename,type,hash,authoredMemo,status,revision,annotation)
                           VALUES(?,?,?,?,?,0,'stored',1,'이관 전 주석')""",(name,name,name,name.split('.')[-1].upper(),digest))
                db.execute("INSERT INTO versions(job,revision,title,body) VALUES(?,1,?,'')",(name,name))
        store=Archive(path)
        while store.process_one():
            pass
        rows=store.snapshot()["items"]
        self.assertEqual(len(rows),2)
        for row in rows:
            self.assertFalse(row['allowed'])
            self.assertEqual((row['revision'],row['annotation']),(2,'이관 전 주석'))
            self.assertEqual(store.version(row['id'],1)['body'],'')
            self.assertEqual(store.original(row['id'])['data'],(FIXTURES/row['id']).read_bytes())
        self.assertEqual(store.search_results("물비늘항로")["locations"][files[0]][0]["revision"],2)
        self.assertEqual(store.search_results("산들나비풀")["locations"][files[1]][0]["label"],"문단 8")
        self.assertFalse(Archive(path).process_one())

    def test_slide_preview_cached_after_successful_page_count_check(self):
        from io import BytesIO
        from PIL import Image
        def make_pdf(count):
            out=BytesIO()
            page=Image.new("RGB",(120,80),"teal")
            page.save(out,"PDF",save_all=True,append_images=[page]*(count-1))
            return out.getvalue()
        raw=(FIXTURES/"briefing.pptx").read_bytes()
        key=self.put("deck.pptx",raw)
        counts=iter([2,3])
        def convert(source):
            self.assertEqual(source,raw)
            return make_pdf(next(counts))
        store=Archive(self.path,convert_slides=convert)
        with self.assertRaises(ArchiveError):
            store.page_image(key,1,2)
        self.assertEqual(store.search("물비늘항로"),[key])
        self.assertTrue(store.page_image(key,1,3).startswith(b'\x89PNG'))
        duplicate=self.put("사본.pptx",raw)
        reopened=Archive(self.path,convert_slides=lambda _: self.fail("이미 저장된 슬라이드 재변환"))
        self.assertTrue(reopened.page_image(duplicate,1,1).startswith(b'\x89PNG'))
        with self.assertRaises(ArchiveError):
            reopened.page_image(key,1,99)

    def test_hwpx_section_order_follows_spine_and_run_boundaries(self):
        from io import BytesIO
        from zipfile import ZipFile
        from xml.etree import ElementTree as ET
        buf=BytesIO()
        with ZipFile(FIXTURES/"fieldwork.hwpx") as src, ZipFile(buf,"w") as dst:
            for item in src.infolist():
                raw=src.read(item)
                if item.filename=="Contents/content.hpf":
                    root=ET.fromstring(raw)
                    spine=root.find("{*}spine")
                    spine[:]=[spine[0],spine[2],spine[1]]
                    raw=ET.tostring(root,encoding="utf-8")
                dst.writestr(item,raw)
        key=self.put("구역.hwpx",buf.getvalue())
        hit=self.store.search_results("은방울화단")["locations"][key][0]
        self.assertEqual(hit["label"],"문단 3")
        self.assertIn("자주색 은방울화단 옆에",self.store.location(key,1,hit["seq"])["target"]["text"])

    def test_word_source_keeps_intentional_whitespace(self):
        from io import BytesIO
        from zipfile import ZipFile
        doc=BytesIO()
        with ZipFile(FIXTURES/"meeting.docx") as original, ZipFile(doc,"w") as output:
            for entry in original.namelist():
                raw=original.read(entry)
                if entry=="word/document.xml":
                    raw=raw.replace("전시 안내문을 준비한다.".encode(),"  전시 안내문을 준비한다.  ".encode())
                output.writestr(entry,raw)
        key=self.put("공백.docx",doc.getvalue())
        hit=self.store.search_results("안내문")["locations"][key][0]
        self.assertEqual(self.store.location(key,1,hit["seq"])["target"]["text"],"  전시 안내문을 준비한다.  ")
