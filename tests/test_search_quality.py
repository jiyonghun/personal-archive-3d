import json
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4

from server.archive import Archive


class SearchQuality(unittest.TestCase):
    def test_korean_top_five(self):
        cases = json.loads(Path(__file__).with_name("search_cases.json").read_text())
        with tempfile.TemporaryDirectory() as directory:
            store = Archive(Path(directory)/"test.sqlite3")
            expected = []
            for title, body, *questions in cases:
                key = str(uuid4())
                store.receive(key,title+".md",body.encode())
                store.process_one()
                expected.extend((q,key) for q in questions)
            misses = [q for q,key in expected if key not in store.search(q)[:5]]
            print(f"검색 Top 5: {len(expected)-len(misses)}/{len(expected)}")
            self.assertEqual(len(expected),30)
            self.assertLessEqual(len(misses),3,misses)


    def test_title_match_ranks_ahead_of_newer_mentions(self):
        with tempfile.TemporaryDirectory() as directory:
            store = Archive(Path(directory)/"test.sqlite3")
            target = str(uuid4())
            store.receive(target,"워크숍 준비.md","발표자 명단".encode())
            store.process_one()
            for n in range(6):
                store.receive(str(uuid4()),f"비용 {n}.txt","워크숍 교통비".encode())
                store.process_one()
            self.assertEqual(store.search('워크숍')[0],target)
