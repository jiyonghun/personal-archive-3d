import plistlib
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4
from unittest.mock import patch

from server.archive import Archive
from server.errors import ArchiveError
from server.links import WebLinks, bookmark_entries
from server.article_worker import capture, read_article, checked_addresses

URL = "https://example.org/story?a=1#top"
HTML = """<html lang="ko"><head><title>해안 관찰 기록</title></head>
<body><nav>제외할광고메뉴</nav><article><h1>해안 관찰 기록</h1>
<p>월요일 바닷가에서 청록조약돌의 크기를 측정했다. 바닷물이 빠진 뒤 같은 지점을 다시 찾았다.</p>
<p>오후에는 등대 건너편에서 기록을 정리하고 다음 관찰 일정을 정했다.</p>
</article><script>제외할스크립트</script></body></html>""".encode()


class LinkTests(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.store=Archive(Path(temp.name)/"archive.sqlite3")
        self.calls=[]
        def capture(url):
            self.calls.append(url)
            return {**read_article(HTML,"text/html; charset=utf-8"),"raw":HTML,"final_url":"https://example.org/final"}
        self.links=WebLinks(self.store,capture)

    def test_snapshot_keeps_title_text_both_addresses_and_original(self):
        key=str(uuid4())
        self.links.submit(key,URL,False)
        self.assertFalse(self.store.process_one())
        self.assertTrue(self.links.process_one())
        self.links.submit(key,URL,False)
        self.assertFalse(self.links.process_one())
        store=Archive(self.store.path)
        for word in ("청록조약돌","해안 관찰","example.org/story","example.org/final"):
            self.assertEqual(store.search(word),[key])
        for word in ("제외할광고메뉴","제외할스크립트"):
            self.assertEqual(store.search(word),[])
        hit=store.search_results("청록조약돌")["locations"][key][0]
        view=store.location(key,hit["revision"],hit["seq"])
        self.assertEqual(view["web"]["url"],URL)
        self.assertTrue(view["web"]["captured"])
        self.assertIn("다음 관찰",store.version(key,1)["body"])
        self.assertEqual(store.original(key)["data"],HTML)
        self.assertEqual(self.calls,[URL])

    def test_failure_and_retry_keep_job_id(self):
        key=str(uuid4())
        self.links.submit(key,URL,False)
        def unavailable(url):
            raise ArchiveError("수집할 수 없습니다.",422)
        WebLinks(self.store,unavailable).process_one()
        self.assertEqual(self.store.snapshot()["items"][0]["status"],"failed")
        self.links.retry(key,1)
        self.links.process_one()
        self.assertEqual(self.store.search("청록조약돌"),[key])
        self.assertEqual(self.store.snapshot()["items"][0]["attempts"],2)

    def test_bookmarks_import_unique_links_and_keep_source_file(self):
        key=str(uuid4())
        data=('''<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>
        <DT><A HREF="https://example.org/story?a=1#top">해안 기록</A>
        <DT><A HREF="https://example.org/story?a=1#other">다른 북마크 이름</A>
        <DT><A HREF="file:///private/notes">로컬 파일</A></DL>''').encode()
        self.store.receive(key,"bookmarks.html",data,allow_ai=False)
        self.store.process_one()
        self.assertEqual(self.store.original(key)["data"],data)
        self.assertTrue(self.links.process_one())
        self.assertFalse(self.links.process_one())
        self.assertEqual(self.calls,[URL])
        self.assertEqual(len(self.store.search("청록조약돌")),1)
        self.assertEqual(bookmark_entries("site.webloc",plistlib.dumps({"URL":URL}))[0],[(URL,"")])
        self.assertEqual(bookmark_entries("site.url",("[InternetShortcut]\nURL="+URL).encode())[0],[(URL,"")])

    def test_new_capture_preserves_older_snapshot_after_publisher_changes(self):
        first,second=str(uuid4()),str(uuid4())
        self.links.submit(first,URL,False)
        self.links.process_one()
        updated=HTML.replace("청록조약돌".encode(),"자작나무껍질".encode())
        worker=WebLinks(self.store,lambda _: {**read_article(updated,"text/html; charset=utf-8"),
                                            "raw":updated,"final_url":URL})
        worker.submit(second,URL,False)
        worker.process_one()
        self.assertEqual(self.store.search("청록조약돌"),[first])
        self.assertEqual(self.store.search("자작나무껍질"),[second])
        self.assertEqual(self.store.original(first)["data"],HTML)

    def test_legacy_bookmark_is_local_until_requested_and_failures_are_independent(self):
        key=str(uuid4())
        bad="https://example.org/unavailable"
        raw=(f'<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF="{bad}">하나</A>'
             f'<DT><A HREF="{URL}">둘</A></DL>').encode()
        self.store.receive(key,"old.html",raw,allow_ai=True)
        # An already archived v5 export had an empty revision and its original bytes.
        with self.store.connection(True) as db:
            db.execute("INSERT INTO versions(job,revision,title,body) VALUES(?,1,'old.html','')",(key,))
            db.execute("UPDATE jobs SET revision=1,status='stored' WHERE id=?",(key,))
            db.execute("DROP TABLE taste_pairs")
            db.execute("DROP TABLE taste_images")
            db.execute("DROP TABLE taste_sessions")
            db.execute("DROP TABLE quiz_attempts")
            db.execute("DROP TABLE quizzes")
            db.execute("DROP TABLE video_cues")
            db.execute("DROP TABLE video_tracks")
            db.execute("DROP TABLE web_links")
            db.execute("DROP TABLE chat_messages")
            db.execute("DROP TABLE chat_pending")
            db.execute("PRAGMA user_version=5")
        upgraded=Archive(self.store.path)
        def fetch(url):
            if url==bad:
                raise ArchiveError("수집 실패",422)
            return self.links.fetch(url)
        worker=WebLinks(upgraded,fetch)
        self.assertFalse(upgraded.process_one())
        self.assertFalse(worker.process_one())
        worker.import_saved(key)
        self.assertTrue(upgraded.process_one())
        while worker.process_one():
            pass
        docs=[d for d in upgraded.snapshot()["items"] if d["webUrl"]]
        self.assertEqual(sorted(d["status"] for d in docs),["failed","ready"])
        self.assertTrue(all(not d["allowed"] for d in docs))
        self.assertEqual(upgraded.original(key)["data"],raw)

    def test_redirect_checked_and_relative_public_destination_retained(self):
        with patch("server.article_worker.open_page",side_effect=[("/next",None,None),(None,HTML,"text/html; charset=utf-8")]) as remote:
            result=capture(URL)
            self.assertEqual(result["final_url"],"https://example.org/next")
            self.assertEqual(remote.call_count,2)
        with patch("server.article_worker.open_page",return_value=("http://127.0.0.1/",None,None)) as remote:
            with self.assertRaises(ArchiveError):
                capture(URL)
            self.assertEqual(remote.call_count,1)

    def test_korean_encoding_and_plain_html_file(self):
        raw=HTML.decode().replace("utf-8","euc-kr").encode("cp949")
        self.assertIn("청록조약돌"," ".join(read_article(raw,"text/html; charset=euc-kr")["lines"]))
        key=str(uuid4())
        self.store.receive(key,"essay.html",b'<article>netscape-bookmark-file</article><a href="https://example.org">ref</a>')
        self.store.process_one()
        self.assertFalse(self.links.process_one())
        self.assertEqual(self.store.original(key)["data"][:9],b"<article>")
        self.assertFalse(self.store.snapshot()["items"][0]["canImportBookmarks"])

    def test_private_destinations_and_non_http_urls_rejected(self):
        for url in ("file:///etc/hosts","http://127.0.0.1/","http://[::1]/","https://name:password@example.org/"):
            with self.subTest(url=url), self.assertRaises(ArchiveError):
                self.links.submit(str(uuid4()),url,False)
        with patch("socket.getaddrinfo",return_value=[(2,1,6,"",("10.0.0.1",443))]), self.assertRaises(ArchiveError):
            checked_addresses("example.org",443)
