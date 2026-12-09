import json
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4

from server.archive import Archive, ArchiveError
from server.links import WebLinks
from server.quizzes import Quizzes, distribution, excerpts
from server.vision import Vision

FIXTURES=Path(__file__).parent/"fixtures"


class QuizTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store=Archive(Path(tmp.name)/"archive.db")
        self.doc=str(uuid4())
        self.store.receive(self.doc,"개인 메모.md","봄 기록의 표식은 라일락입니다.".encode(),False,"text/markdown",allow_ai=False)
        self.store.process_one()
        self.key=str(uuid4())
        self.calls=[]
        self.engine=Quizzes(self.store,self.generate)
        self.scope=[{"id":self.doc,"revision":1}]

    def generate(self, instructions, data, check):
        check()
        self.calls.append(data)
        if "responses" in data:
            return {"text":json.dumps({"grades":[{"id":item["id"],"met":[True, False]} for item in data["responses"]]}),"model":"test"}
        items=[]
        for kind,n in data["counts"].items():
            for i in range(n):
                items.append({"type":kind,"prompt":f"{kind} {i}의 표식은?","answer":"라일락","explanation":"메모에 적혀 있습니다.",
                    "choices":["라일락","민들레","단풍","동백"] if kind=="choice" else [],
                    "aliases":["라일락꽃"] if kind=="short" else [],"criteria":["표식","근거"] if kind=="essay" else [],
                    "source":"S1","quote":"라일락"})
        return {"text":json.dumps({"questions":items}),"model":"test"}

    def create(self, types):
        self.engine.create(self.key,self.scope,types,10,True)
        self.engine.process_one()
        return self.engine.get(self.key)

    def test_selection_distribution_and_retry(self):
        self.assertEqual(distribution(["short","choice"],10),{"choice":5,"short":5})
        self.assertEqual(list(distribution(["essay","short","choice"],20).values()),[7,7,6])
        self.assertEqual(distribution(["essay"],30),{"essay":30})
        quiz=self.create(["choice","short"])
        self.assertEqual(len(quiz["questions"]),10)
        self.assertNotIn("answer",quiz["questions"][0])
        self.assertNotIn("source",quiz["questions"][0])
        answers={str(q["id"]):("라 일 락 꽃" if q["type"]=="short" else "라일락") for q in quiz["questions"]}
        answers["1"]="동백"
        self.engine.submit(self.key,1,answers,False)
        self.engine.submit(self.key,1,answers,False)
        first=self.engine.get(self.key)
        self.assertEqual(first["score"],9)
        self.assertEqual(first["questions"][0]["source"]["doc"],self.doc)
        self.store.edit(self.doc,1,"새 제목","완전히 고친 내용")
        self.assertEqual(self.engine.retry(self.key,1),2)
        self.assertEqual(self.engine.retry(self.key,1),2)
        repeat=self.engine.get(self.key,2)
        self.assertEqual([q["id"] for q in repeat["questions"]],[1])
        self.assertNotIn("answer",repeat["questions"][0])
        self.engine.submit(self.key,2,{"1":"라일락"},False)
        self.assertEqual(self.engine.get(self.key,2)["score"],1)
        self.assertEqual(self.engine.get(self.key,1)["score"],9)
        self.assertEqual(len(self.calls),1)

    def test_essay_requires_consent_and_shows_criteria(self):
        quiz=self.create(["essay"])
        answers={str(q["id"]):"라일락" for q in quiz["questions"]}
        with self.assertRaises(ArchiveError):
            self.engine.submit(self.key,1,answers,False)
        self.engine.submit(self.key,1,answers,True)
        self.engine.process_one()
        q=self.engine.get(self.key)["questions"][0]
        self.assertFalse(q["correct"])
        self.assertEqual(q["met"],[True,False])

    def test_deleting_quiz_source_preserves_graded_attempt(self):
        quiz = self.create(["short"])
        self.engine.submit(self.key, 1, {str(q["id"]): "라일락" for q in quiz["questions"]}, False)
        self.store.delete(self.doc, 1)
        self.assertEqual(self.engine.history()[0]["id"], self.key)
        result = self.engine.get(self.key, 1)
        self.assertEqual(result["score"], 10)
        self.assertEqual(result["questions"][0]["source"]["quote"], "라일락")
        with self.assertRaises(ArchiveError):
            self.store.version(self.doc, 1)

    def test_refuse_stale_and_recover_inflight(self):
        with self.assertRaises(ArchiveError):
            self.engine.create(self.key,self.scope,["short"],10,False)
        self.engine.create(self.key,self.scope,["short"],10,True)
        self.store.edit(self.doc,1,"변경","다른 버전")
        self.engine.process_one()
        self.assertEqual(self.engine.get(self.key)["status"],"failed")
        self.assertEqual(self.calls,[])

    def test_invalid_citation_rejects_entire_quiz(self):
        generate=self.engine.generate
        def bad(*args):
            answer=generate(*args)
            data=json.loads(answer["text"])
            data["questions"][0]["quote"]="원문에 없는 인용"
            answer["text"]=json.dumps(data)
            return answer
        self.engine.generate=bad
        self.assertEqual(self.create(["choice"])["status"],"failed")

    def test_mixed_retry_uses_original_settings_once_and_keeps_citations(self):
        def generate(instructions, data, check):
            answer=self.generate(instructions,data,check)
            questions=json.loads(answer["text"])["questions"]
            for q in questions:
                del q["quote"]
                q["line"]=1
                if q["type"]=="choice":
                    q["answerIndex"]=1
                    del q["answer"]
            if len(self.calls)==1:
                questions[6]["line"]=99
            answer["text"]=json.dumps({"questions":questions})
            return answer
        self.engine.generate=generate
        failed=self.create(["choice","short","essay"])
        self.assertIn("7번",failed["error"])
        self.assertIn("인용",failed["error"])
        self.assertEqual(failed["questions"],[])
        self.assertEqual(failed["scope"][0]["revision"],1)
        with self.assertRaises(ArchiveError):
            self.engine.regenerate(self.key,1,False)
        self.engine.regenerate(self.key,1,True)
        self.engine.regenerate(self.key,1,True)
        self.engine.process_one()
        self.engine.regenerate(self.key,1,True)
        self.assertFalse(self.engine.process_one())
        self.assertEqual(self.calls[0],self.calls[1])
        self.assertEqual(len(self.calls),2)
        self.assertEqual(self.calls[1]["counts"],{"choice":4,"short":3,"essay":3})
        quiz=self.engine.get(self.key)
        self.assertEqual(len(quiz["questions"]),10)
        self.engine.submit(self.key,1,{str(n):"" for n in range(1,11)},False)
        quote=self.engine.get(self.key)["questions"][0]["source"]
        self.assertEqual((quote["quote"],quote["start"]),("봄 기록의 표식은 라일락입니다.",0))

    def test_retry_after_edit_does_not_send_another_revision(self):
        self.engine.create(self.key,self.scope,["short"],10,True)
        with self.store.connection(True) as db:
            db.execute("UPDATE quizzes SET state='generating'")
        self.engine.recover()
        self.store.edit(self.doc,1,"새 메모","버전 2")
        with self.assertRaises(ArchiveError):
            self.engine.regenerate(self.key,1,True)
        self.assertFalse(self.engine.process_one())
        self.assertEqual(self.calls,[])

    def test_history_cursor_survives_newer_insert(self):
        def create():
            self.engine.create(str(uuid4()),self.scope,["short"],10,True)
        for _ in range(101):
            create()
        first=self.engine.history()
        self.assertEqual(len(first),100)
        create()
        older=self.engine.history(before=first[-1]["cursor"])
        self.assertEqual(len(older),1)
        self.assertNotIn(older[0]["id"],{row["id"] for row in first})

    def test_preexisting_v10_failed_quiz_can_regenerate(self):
        self.engine.create(self.key,self.scope,["choice","short","essay"],10,True)
        with self.store.connection(True) as db:
            db.execute("UPDATE quizzes SET state='failed',error='이전 검증 오류'")
            db.execute("ALTER TABLE quizzes DROP COLUMN generation")
            db.execute("PRAGMA user_version=10")
        upgraded=Quizzes(Archive(self.store.path),self.generate)
        failed=upgraded.get(self.key)
        self.assertEqual(failed["error"],"이전 검증 오류")
        self.assertEqual(failed["counts"],{"choice":4,"short":3,"essay":3})
        upgraded.regenerate(self.key,failed["generation"],True)
        self.assertTrue(upgraded.process_one())
        self.assertEqual(upgraded.get(self.key)["status"],"open")

    def test_file_formats_supply_reopenable_evidence(self):
        files=list((FIXTURES/"m3").glob("*"))+[FIXTURES/"quiz"/"field-chat.txt"]
        for file in files:
            with self.subTest(file=file.name):
                key=str(uuid4())
                self.store.receive(key,file.name,file.read_bytes(),allow_ai=False)
                self.store.process_one()
                with self.store.connection() as db:
                    refs=excerpts(db,[{"id":key,"revision":1}])
                ref=next(iter(refs.values()))
                view=self.store.location(key,1,ref["seq"])
                self.assertEqual(ref["label"],view["target"]["label"])
                self.assertIn(ref["text"],view["target"]["text"])
        for name,memo in [("표.csv",False),("메모.txt",True),("기록.md",False)]:
            with self.subTest(name=name):
                key=str(uuid4())
                body="🌷기록\n"*300
                self.store.receive(key,name,body.encode(),memo=memo,allow_ai=False)
                self.store.process_one()
                with self.store.connection() as db:
                    refs=excerpts(db,[{"id":key,"revision":1}])
                ref=list(refs.values())[-1]
                self.assertIsNone(ref["seq"])
                self.assertEqual(body[ref["offset"]:],ref["text"])

    def test_image_and_scanned_page_reuse_only_visible_reading(self):
        for name in ["screen.png","scan.pdf"]:
            key=str(uuid4())
            self.store.receive(key,name,(FIXTURES/"vision"/name).read_bytes(),allow_ai=False)
            self.store.process_one()
            scope=[{"id":key,"revision":1}]
            with self.store.connection() as db:
                if name.endswith(".png"):
                    with self.assertRaises(ArchiveError):
                        excerpts(db,scope)
                else:
                    self.assertTrue(all(ref["seq"]==1 for ref in excerpts(db,scope).values()))
            def read(pixels,check):
                check()
                return {"text":json.dumps({"transcription":"격자 표식","description":"두 개의 칸"}),"model":"test"}
            reader=Vision(self.store,read)
            reader.policy(key,True)
            while reader.process_one():
                pass
            with self.store.connection() as db:
                refs=excerpts(db,scope)
            visual_seq=1 if name.endswith(".png") else 2
            visual=[r for r in refs.values() if r["seq"]==visual_seq]
            self.assertEqual({r["text"] for r in visual},{"격자 표식","두 개의 칸"})
            ref=visual[0]
            self.assertEqual(self.store.location(key,1,ref["seq"])["visual"]["transcription"],"격자 표식")

    def test_article_and_caption_retain_original_locator(self):
        video="https://www.youtube.com/watch?v=M7lc1UVf-VE"
        for url,extra,label in [
            ("https://example.org/notes",{},"기사 문단 1"),
            (video,{"video_id":"M7lc1UVf-VE","lang":"ko","generated":False,"cues":[(65250,68000,"관찰 기록")]},"1:05.250")
        ]:
            key=str(uuid4())
            page={"title":"자료","lines":["관찰 기록"],"raw":b"<html></html>","final_url":url,**extra}
            capture=WebLinks(self.store,lambda _:page)
            capture.submit(key,url,False)
            capture.process_one()
            with self.store.connection() as db:
                ref=next(iter(excerpts(db,[{"id":key,"revision":1}]).values()))
            self.assertEqual(ref["label"],label)
            loc=self.store.location(key,1,ref["seq"])
            self.assertEqual(loc["target"]["text"],ref["text"])
            self.assertEqual(loc["web"]["url"],url)

    def test_30_question_generation_and_restart_states(self):
        self.engine.create(self.key,self.scope,["choice","short","essay"],30,True)
        self.assertEqual(self.engine.history()[0]["state"],"queued")
        self.engine.process_one()
        self.assertEqual(len(self.engine.get(self.key)["questions"]),30)
        with self.store.connection(True) as db:
            db.execute("UPDATE quiz_attempts SET state='marking'")
        reopened=Quizzes(Archive(self.store.path),self.generate)
        reopened.recover()
        self.assertEqual(reopened.history()[0]["state"],"grade_error")
        self.assertFalse(reopened.process_one())
