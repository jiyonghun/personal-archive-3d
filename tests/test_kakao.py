from contextlib import closing
from hashlib import sha256
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from uuid import uuid4

from server import analysis, kakao, links, sources, vision
from server.archive import Archive, SCHEMA
from server.backup import copy_archive

FILES = Path(__file__).parent / "fixtures" / "kakaotalk"


class ChatArchiveTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "library.sqlite3"
        self.store = Archive(self.path)

    def put(self, data, memo=False):
        key = str(uuid4())
        self.store.receive(key, "기록.txt", data, memo=memo, allow_ai=False)
        self.assertTrue(self.store.process_one())
        return key

    def test_public_mobile_export_finds_continuation_and_its_neighbors(self):
        raw = (FILES / "mobile-public.txt").read_bytes()
        key = self.put(raw)
        hit, = self.store.search_results("28000원")["locations"][key]
        self.assertEqual(hit["label"], "2024-03-14 19:24 · 이영희")
        view = self.store.location(key, 1, hit["seq"])
        self.assertEqual(view["type"], "KAKAO")
        self.assertEqual([p["sender"] for p in view["context"]], ["김철수", "이영희", "이영희", "김철수", "홍길동"])
        target = view["target"]
        self.assertIn("포장도 예쁘게 해줌", target["text"])
        self.assertEqual(raw.decode()[target["start"]:target["end"]], target["text"])
        self.assertEqual(self.store.original(key)["data"], raw)

    def test_desktop_crlf_encodings_repeated_hits_and_midnight(self):
        body = (FILES / "desktop.txt").read_text().replace("\n", "\r\n")
        for encoding in ("utf-8-sig", "utf-16", "cp949"):
            with self.subTest(encoding=encoding):
                key = self.put(body.encode(encoding))
                hits = self.store.search_results("붉은등대지도")["locations"][key]
                self.assertEqual([h["seq"] for h in hits], [2, 5])
                view = self.store.location(key, 1, 2)
                self.assertEqual(view["target"]["sender"], "다온 [디자인]")
                self.assertIn("\r\n표지 이름:", view["target"]["text"])
                self.assertEqual(view["context"][2]["label"], "2026-11-28 00:01 · 수현")
                self.assertIsNone(view["context"][3]["clock"])
                self.assertIsNone(view["context"][3]["sender"])
                self.assertEqual(self.store.location(key, 1, 5)["target"]["clock"], "12:00")

    def test_date_heading_ios_and_old_timestamp_first(self):
        body = ("연구팀 님과 카카오톡 대화\n2024년 5월 6일 월요일\n"
                "오후 12:03, 민아 : 점심 모임\n\n메뉴: 김밥\n"
                "오후 10:50, 2024년 5월 7일, 도현 : 다음날 저녁")
        key = self.put(body.encode())
        self.assertEqual(self.store.location(key, 1, 1)["target"]["text"], "점심 모임\n\n메뉴: 김밥")
        self.assertEqual(self.store.location(key, 1, 2)["target"]["label"], "2024-05-07 22:50 · 도현")

    def test_edit_rebuilds_only_new_version_and_keeps_original(self):
        raw = (FILES / "desktop.txt").read_bytes()
        key = self.put(raw)
        self.store.edit(key, 1, "편집본", raw.decode().replace("붉은등대지도", "별무늬책갈피"))
        self.assertFalse(self.store.search_results("붉은등대지도")["ids"])
        self.assertEqual(self.store.search_results("별무늬책갈피")["locations"][key][0]["revision"], 2)
        self.assertIn("붉은등대지도", self.store.location(key, 1, 2)["target"]["text"])
        self.store.edit(key, 2, "일반 문서", "이제 평범한 평문입니다")
        self.assertFalse(self.store.snapshot()["items"][0]["isChat"])
        self.assertEqual(self.store.original(key)["data"], raw)

    def test_authored_memo_and_plain_text_keep_their_behavior(self):
        for data, memo in (((FILES / "desktop.txt").read_bytes(), True),
                           ("업무 메모\n2024년 5월 6일\n오후 12:03, 민아 : 점심 모임".encode(), False)):
            key = self.put(data, memo)
            row = next(r for r in self.store.snapshot()["items"] if r["id"] == key)
            self.assertFalse(row["isChat"])
            self.assertFalse(row["hasLocations"])
            self.assertTrue(row["hasText"])

    def test_v6_backfill_all_versions_survives_restart_and_backup(self):
        old = self.path.with_name("v6.sqlite3")
        key = str(uuid4())
        raw = (FILES / "desktop.txt").read_bytes()
        digest = sha256(raw).hexdigest()
        with closing(sqlite3.connect(old)) as db, db:
            db.row_factory = sqlite3.Row
            for schema in (SCHEMA, analysis.SCHEMA, sources.SCHEMA, vision.SCHEMA, sources.OFFICE_SCHEMA, links.SCHEMA):
                db.executescript(schema)
            db.execute("INSERT INTO originals VALUES(?,?)", (digest, raw))
            db.execute("""INSERT INTO jobs(id,title,filename,type,hash,authoredMemo,status,revision)
                VALUES(?,'기존 대화','이전.txt','TXT',?,0,'ready',2)""", (key, digest))
            for revision in (1, 2):
                body = raw.decode() if revision == 1 else raw.decode().replace("붉은등대지도", "우주등대지도")
                db.execute("INSERT INTO versions(job,revision,title,body) VALUES(?,?,?,?)", (key, revision, "기존 대화", body))
            Archive.reindex(db, key)
        store = Archive(old)
        self.assertTrue(store.process_one())
        store = Archive(old)
        self.assertTrue(store.process_one())
        self.assertFalse(store.process_one())
        self.assertEqual(store.location(key, 1, 2)["target"]["sender"], "다온 [디자인]")
        self.assertEqual(store.search_results("우주등대지도")["locations"][key][0]["revision"], 2)
        with store.connection() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM analyses").fetchone()[0], 0)
        backup = old.with_name("backup.sqlite3")
        copy_archive(old, backup)
        restored = Archive(backup)
        self.assertTrue(restored.snapshot()["items"][0]["isChat"])
        self.assertEqual(restored.original(key)["data"], raw)
        self.assertEqual(restored.location(key, 2, 3)["previous"], 2)

    def test_single_message_date_validation_and_timestamped_event(self):
        chat = "동아리 님과 카카오톡 대화\n2025년 2월 28일 오전 9:01, 민수 : 모임 안내"
        self.assertTrue(kakao.is_export(chat))
        self.assertFalse(kakao.is_export(chat.replace("2월 28일", "2월 30일")))
        self.assertFalse(kakao.is_export(chat.replace("오전 9:01", "오전 14:01")))
        key = self.put((chat+"\n2025년 2월 28일 오전 9:03, 예지님이 들어왔습니다.").encode())
        view = self.store.location(key, 1, 2)
        self.assertEqual(view["target"]["label"], "2025-02-28 09:03 · 시스템 알림")
        self.assertIsNone(view["next"])
        self.assertIsNone(self.store.location(key, 1, 1)["previous"])

    def test_many_identical_timestamps_paginate_by_message(self):
        chat = "시험 님과 카카오톡 대화\n2026. 3. 1.\n" + "[민아] [15:42] 일치본문\n" * 523
        key = self.put(chat.encode())
        first = self.store.search_results("일치본문")["locations"][key]
        self.assertEqual([h["seq"] for h in first], [1, 2, 3])
        self.assertEqual(first[0]["total"], 523)
        last = self.store.matching_locations(key, "일치본문", 520)
        self.assertEqual([h["seq"] for h in last], [521, 522, 523])
        view = self.store.location(key, 1, 523)
        self.assertEqual([p["seq"] for p in view["context"]], [521, 522, 523])
