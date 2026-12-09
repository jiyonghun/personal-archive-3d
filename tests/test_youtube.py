from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4

from server import article_worker, youtube
from server.archive import Archive
from server.links import WebLinks
from server.errors import ArchiveError

VIDEO = "M7lc1UVf-VE"
URL = "https://www.youtube.com/watch?v=" + VIDEO
HTML = b"<html><title>Public video</title></html>"


class VideoTests(unittest.TestCase):
    def test_video_url_variants_and_non_video_pages(self):
        for url in (URL, URL+"&t=51", "https://youtu.be/"+VIDEO+"?si=abc",
                    "https://m.youtube.com/shorts/"+VIDEO, "https://www.youtube.com/embed/"+VIDEO,
                    "https://youtube.com/live/"+VIDEO):
            self.assertEqual(youtube.video_id(url), VIDEO)
        for url in ("https://example.org/watch?v="+VIDEO, "https://youtube.com.evil.example/"+VIDEO,
                    "https://www.youtube.com/playlist?list=example", URL+"extra"):
            self.assertIsNone(youtube.video_id(url))

    def test_video_is_not_parsed_as_an_article(self):
        with patch.object(article_worker, "open_page", return_value=(None, HTML, "text/html")), \
             patch.object(youtube, "read_captions", return_value=("ko", False, [(65250,68000,"달빛 부호")])) as read:
            page = article_worker.capture("https://youtu.be/"+VIDEO)
            read.assert_called_once_with(VIDEO)
            self.assertEqual(page["cues"][0][0], 65250)
            self.assertEqual(page["raw"], HTML)
            self.assertEqual(page["title"], "Public video")

    def test_reopen_search_context_citation_and_original(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"library.sqlite3"
            store = Archive(path)
            url = "https://youtu.be/"+VIDEO+"?t=5"
            key = str(uuid4())
            cues = [(0,2500,"시작"),(65250,68000,"별무리 초대"),(3663500,3665000,"마지막 별무리")]
            page = {"title":"시험 영상","raw":HTML,"final_url":URL,"video_id":VIDEO,
                    "lang":"ko","generated":False,"cues":cues,"lines":[c[2] for c in cues]}
            worker = WebLinks(store, lambda _:page)
            worker.submit(key,url,False)
            self.assertTrue(worker.process_one())
            worker.submit(key,url,False)
            self.assertFalse(worker.process_one())
            store = Archive(path)
            hits = store.search_results("별무리")["locations"][key]
            self.assertEqual([h["label"] for h in hits], ["1:05.250","1:01:03.500"])
            view = store.location(key,1,hits[0]["seq"])
            self.assertEqual(view["video"]["playUrl"], URL+"&t=65s")
            self.assertEqual(view["video"]["language"], "ko")
            self.assertEqual(view["target"]["start_ms"],65250)
            self.assertEqual(view["target"]["end_ms"],68000)
            self.assertEqual([p["text"] for p in view["context"]], [c[2] for c in cues])
            self.assertEqual(view["web"]["url"],url)
            self.assertEqual(store.original(key)["data"],HTML)
            self.assertEqual(store.location(key,1,3)["video"]["playUrl"],URL+"&t=3663s")

    def test_missing_captions_are_retryable_without_indexing_the_page(self):
        with TemporaryDirectory() as tmp:
            store = Archive(Path(tmp)/"library.sqlite3")
            worker = WebLinks(store, article_worker.capture)
            key = str(uuid4())
            worker.submit(key,URL,False)
            with patch.object(article_worker,"open_page",return_value=(None,HTML,"text/html")), \
                 patch.object(youtube,"read_captions",side_effect=ArchiveError("공개 자막 없음",422)):
                self.assertTrue(worker.process_one())
            item = store.snapshot()["items"][0]
            self.assertEqual((item["status"],item["revision"],item["webUrl"]),("failed",0,URL))
            self.assertNotIn(key,store.search("Public video"))
            worker.retry(key,1)
            with patch.object(article_worker,"open_page",return_value=(None,HTML,"text/html")), \
                 patch.object(youtube,"read_captions",return_value=("en",True,[(0,2500,"retry succeeded")])):
                worker.process_one()
            view = store.location(key,1,1)
            self.assertEqual(view["target"]["label"],"0:00")
            self.assertEqual(view["video"]["playUrl"],URL+"&t=0s")
            self.assertTrue(view["video"]["generated"])
            self.assertEqual(store.search("succeeded"),[key])

    def test_timing_and_language_selection(self):
        entry = SimpleNamespace(start=59.999,duration=1.25,text="  문장  ")
        self.assertEqual(youtube.cue_rows([entry]),[(59999,61249,"문장")])
        for value in (-1,float("nan"),float("inf")):
            with self.subTest(value=value), self.assertRaises(ArchiveError):
                youtube.cue_rows([SimpleNamespace(start=value,duration=1,text="본문")])
        with self.assertRaises(ArchiveError):
            youtube.cue_rows([])
        tracks = [SimpleNamespace(language_code=lang,is_generated=auto)
                  for lang,auto in (("en",False),("ko",True),("fr",False),("ko",False))]
        self.assertEqual([(t.language_code,t.is_generated) for t in sorted(tracks,key=youtube.language_rank)],
                         [("ko",False),("ko",True),("en",False),("fr",False)])
