from pathlib import Path
import tempfile
import unittest

from server.archive import Archive
from server import notices


FILES = Path(__file__).parent / "fixtures" / "notices"


class NoticesTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "archive.db"
        self.archive = Archive(self.path)

    def chat(self, key, body):
        if not body.startswith("전시 준비팀"):
            body = "전시 준비팀 카카오톡 대화\n--- 2026년 11월 25일 ---\n" + body
        self.archive.receive(key, key + ".txt", body.encode(), allow_ai=False)
        self.archive.process_one()

    def changes(self, term):
        return self.archive.search_results(term)["changes"]

    def test_fields_evidence_proposals_and_restart(self):
        self.chat("chat", (FILES / "준비팀 대화.txt").read_text())
        for query, old, new in [("오후 2시", "오후 2시", "오후 3시"), ("27일", "11월 27일 18시", "11월 28일 17시")]:
            change, = self.changes(query)
            self.assertEqual((change["before"]["value"], change["after"]["value"]), (old, new))
            for side in ("before", "after"):
                source = change[side]
                self.assertIn(source["value"], self.archive.location(source["job"], source["revision"], source["seq"])["target"]["text"])
        self.assertFalse(self.changes("401호"))
        self.assertFalse(self.changes("30일"))
        self.archive = Archive(self.path)
        self.assertEqual(len(self.changes("오후 2시")), 1)

    def test_reversed_import_chain_and_ambiguous_posts(self):
        self.chat("end", "[민] [15:00] [새봄 워크숍] 장소를 503호로 옮겼어요.")
        self.chat("start", "[민] [10:00] [새봄 워크숍] 장소는 301호입니다.")
        self.chat("mid", "[민] [12:00] [새봄 워크숍] 장소가 402호로 변경됐습니다.")
        chain = self.changes("301호")
        self.assertEqual([(c["before"]["value"], c["after"]["value"]) for c in chain],
                         [("402호", "503호"), ("301호", "402호")])
        self.assertFalse(self.changes("없는말"))
        self.chat("stale", "[민] [09:50] [새봄 워크숍] 장소가 202호로 변경됐습니다.")
        self.assertFalse(any(c["after"]["value"] == "202호" for c in self.changes("301호")))
        self.chat("tie", "[진] [15:00] [새봄 워크숍] 장소를 601호로 옮겼어요.")
        self.assertFalse(any(c["after"]["value"] in ("503호", "601호") for c in self.changes("301호")))

    def test_deleting_changed_notice_removes_card_preserves_other_source(self):
        self.chat("start", "[민] [10:00] [새봄 워크숍] 장소는 301호입니다.")
        self.chat("end", "[민] [15:00] [새봄 워크숍] 장소를 503호로 옮겼어요.")
        self.assertEqual(len(self.changes("301호")), 1)
        self.archive.delete("end", 1)
        result = self.archive.search_results("301호")
        self.assertEqual(result["changes"], [])
        self.assertEqual(result["ids"], ["start"])
        self.assertIn("301호", self.archive.location("start", 1, 1)["target"]["text"])

    def test_no_false_confirmation(self):
        self.chat("base", "[민] [08:00] 금요일 발표 연습 장소는 302호입니다.")
        for i, statement in enumerate(["금요일 발표 연습 장소는 401호로 변경될 수도 있습니다.",
                                      "금요일 발표 연습 장소는 401호로 변경하지 않습니다.",
                                      "금요일 발표 연습 장소를 401호로 옮기면 좋겠습니다.",
                                      "금요일 발표 연습 장소가 변경됐습니다.",
                                      "제안서\n[금요일 발표 연습] 장소를 401호로 변경합니다.",
                                      "금요일 발표 연습 장소가 401호로 바뀌었다고 들었어요.",
                                      "다른 팀 발표 연습 장소가 401호로 변경됐습니다."]):
            with self.subTest(statement=statement):
                self.chat("maybe" + str(i), f"[민] [09:{i:02}] " + statement)
                self.assertFalse(self.changes("302호"))

    def test_timestamp_comes_from_post_and_context_is_bounded(self):
        for sample in ["[전시 도록] 마감은 2026년 11월 29일 15:00입니다.",
                       "캡처 시각 2026-11-29 10:00\n[시사회] 장소는 105호입니다."]:
            self.assertFalse(list(notices.dated_blocks(sample)))
        self.chat("chat", "[민] [09:00] 금요일 발표 연습은 302호에서 모입니다.\n"
                          "[민] [09:10] 302호 공사라 501호로 옮겼어.")
        change, = self.changes("302호")
        self.assertEqual(change["after"]["value"], "501호")

    def test_post_without_time_cannot_order_two_notices_on_same_day(self):
        def fact(stamp, value, changed):
            return dict(stamp=stamp, value=value, field="장소", event="디자인발표회", prior="", changed=changed)
        rows = [fact("2026-11-25", "302호", False), fact("2026-11-25 10:00", "305호", True)]
        self.assertFalse(list(notices.chains(rows)))
        self.assertFalse(list(notices.dated_blocks("게시 일시 2026-02-31 10:00\n[디자인발표회] 장소는 302호입니다.")))

    def test_different_rooms_recurrences_and_equivalent_times(self):
        self.chat("one", "[민] [09:00] [공지] 주간 회의 장소는 101호입니다.\n"
                         "[민] [09:02] 금요일 발표 연습 시간은 오후 2시입니다.\n"
                         "[민] [10:00] 금요일 발표 연습 시간이 14:00로 변경됐습니다.")
        self.archive.receive("two", "two.txt", ("미술 소모임 님과 카카오톡 대화\n--- 2026년 11월 26일 ---\n"
                             "[현] [10:00] [공지] 주간 회의 장소가 305호로 변경됐습니다.").encode(), allow_ai=False)
        self.archive.process_one()
        self.chat("nextweek", "--- 2026년 12월 2일 ---\n[민] [09:00] 금요일 발표 연습 시간이 15:00로 변경됐습니다.")
        self.assertFalse(self.changes("101호"))
        self.assertFalse(self.changes("오후 2시"))

    def test_v11_upgrade_and_edit_invalidate_current_evidence(self):
        body = (FILES / "준비팀 대화.txt").read_text()
        self.chat("chat", body)
        with self.archive.connection(True) as db:
            db.execute("DROP TABLE notice_facts")
            db.execute("PRAGMA user_version=11")
        self.archive = Archive(self.path)
        self.assertEqual(len(self.changes("27일")), 1)
        self.archive.edit("chat", 1, "편집 대화", body.replace("연장됐습니다.", "연장할까요?"))
        self.assertFalse(self.changes("27일"))
        self.assertEqual(self.archive.location("chat", 1, 7)["target"]["text"].split()[-1], "연장됐습니다.")

    def test_ambiguous_reference_or_mismatched_prior_is_not_grounded(self):
        self.chat("chat", "[민] [09:00] [가을 사진전] 장소는 302호입니다.\n"
                          "[민] [09:01] [겨울 사진전] 장소는 302호입니다.\n"
                          "[민] [09:10] 302호 공사라 501호로 옮겼어.\n"
                          "[민] [09:15] [가을 사진전] 장소를 701호에서 901호로 변경했습니다.")
        self.assertFalse(self.changes("302호"))

    def test_export_order_resolves_same_minute_within_one_conversation(self):
        self.chat("chat", "[민] [09:00] [전시 세미나] 장소는 302호입니다.\n"
                          "[민] [09:00] [전시 세미나] 장소를 505호로 변경합니다.")
        change, = self.changes("302호")
        self.assertEqual((change["before"]["seq"], change["after"]["seq"]), (1, 2))

    def test_public_mobile_export_remains_searchable_without_false_changes(self):
        raw = (FILES.parent / "kakaotalk" / "mobile-public.txt").read_bytes()
        self.archive.receive("mobile", "mobile.txt", raw, allow_ai=False)
        self.archive.process_one()
        results = self.archive.search_results("28000원")
        self.assertIn("mobile", results["ids"])
        self.assertEqual(results["changes"], [])
