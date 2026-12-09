"""Durable link submissions, bookmark expansion and immutable local article snapshots."""
import base64
import configparser
from datetime import datetime, timezone
from hashlib import sha256
from html.parser import HTMLParser
import json
import plistlib
import re
import subprocess
import sys
from uuid import NAMESPACE_URL, uuid5

from . import notices, sources, youtube
from .article_worker import normalize_url
from .errors import ArchiveError

SCHEMA = """
BEGIN IMMEDIATE;
CREATE TABLE web_links(job TEXT PRIMARY KEY REFERENCES jobs(id), url TEXT NOT NULL, bookmark_title TEXT NOT NULL,
    parent TEXT REFERENCES jobs(id), final_url TEXT, captured TEXT, revision INTEGER,
    FOREIGN KEY(job,revision) REFERENCES versions(job,revision));
PRAGMA user_version=6;
COMMIT;
"""


def fetch_article(url):
    try:
        child=subprocess.run([sys.executable,"-m","server.article_worker"],input=url.encode(),
                             capture_output=True,timeout=32,check=True)
        result=json.loads(child.stdout)
        if "error" in result:
            raise ArchiveError(result["error"],422)
        result["raw"]=base64.b64decode(result["raw"],validate=True)
        return result
    except subprocess.TimeoutExpired:
        raise ArchiveError("사이트 응답 시간이 초과되었습니다. 잠시 후 다시 시도하세요.",422) from None
    except (OSError, subprocess.CalledProcessError, KeyError, ValueError):
        raise ArchiveError("웹페이지 처리 한도를 초과했거나 응답을 읽지 못했습니다.",422) from None


def is_bookmark(name,raw):
    ext=name.rsplit(".",1)[-1].lower()
    if ext in ("webloc","url"):
        return True
    if ext not in ("html","htm") or not raw:
        return False
    header=raw[:2048].removeprefix(b"\xef\xbb\xbf").lstrip()
    return re.match(br"<!doctype\s+netscape-bookmark-file-1\s*>",header,re.I) is not None


class BookmarkHTML(HTMLParser):
    def __init__(self):
        super().__init__()
        self.entries=[]
        self.href=None
        self.title=[]

    def handle_starttag(self,tag,attrs):
        if tag=="a":
            self.handle_endtag("a")
            self.href=dict(attrs).get("href")

    def handle_data(self,data):
        if self.href is not None:
            self.title.append(data)

    def handle_endtag(self,tag):
        if tag=="a" and self.href is not None:
            self.entries.append((self.href," ".join("".join(self.title).split())[:1024]))
            self.href=None
            self.title=[]
            if len(self.entries)>5000:
                raise ArchiveError("북마크를 파일당 5,000개 이하로 나누어 주세요.",422)


def bookmark_entries(name,raw):
    extension=name.rsplit(".",1)[-1].lower()
    try:
        if extension=="webloc":
            entries=[(plistlib.loads(raw)["URL"],"")]
        else:
            if raw.startswith((b'\xff\xfe',b'\xfe\xff')):
                text=raw.decode("utf-16")
            else:
                try:
                    text=raw.decode("utf-8-sig")
                except UnicodeDecodeError:
                    text=raw.decode("cp949",errors="replace")
            if extension=="url":
                ini=configparser.ConfigParser(interpolation=None,strict=False)
                ini.read_string(text.strip())
                entries=[(ini["InternetShortcut"]["URL"],"")]
            else:
                parser=BookmarkHTML()
                parser.feed(text)
                parser.close()
                parser.handle_endtag("a")
                entries=parser.entries
    except ArchiveError:
        raise
    except Exception:
        raise ArchiveError("북마크 파일에서 주소를 읽을 수 없습니다.",422) from None
    unique={}
    for address,title in entries:
        if not isinstance(address,str):
            continue
        url=address.strip()
        try:
            target=normalize_url(url)
        except ArchiveError:
            continue
        unique.setdefault(target,(url,title))
    return list(unique.values()),len(entries)-len(unique)


def parse_bookmarks(name,raw):
    ext=name.rsplit(".",1)[-1].upper()
    return json.loads(sources.invoke("BOOKMARK_"+ext,raw))


def enqueue(db,key,url,title="",parent=None,allow_ai=None):
    target=normalize_url(url)
    old=db.execute("SELECT url FROM web_links WHERE job=?",(key,)).fetchone()
    if old:
        if old[0]!=url:
            raise ArchiveError("이미 다른 주소로 접수된 요청입니다.")
        return
    if db.execute("SELECT 1 FROM jobs WHERE id=? UNION ALL SELECT 1 FROM oversized WHERE id=?",(key,key)).fetchone():
        raise ArchiveError("이미 사용한 작업 번호입니다.")
    raw=url.encode()
    digest=sha256(raw).hexdigest()
    filename="webpage.html"
    db.execute("INSERT OR IGNORE INTO originals VALUES(?,?)",(digest,raw))
    db.execute("INSERT INTO jobs(id,title,filename,type,hash,authoredMemo) VALUES(?,?,?,'URL',?,0)",
               (key,title or target,filename,digest))
    db.execute("INSERT INTO inputs VALUES(?,1,?,'link.uri','URL',0)",(key,digest))
    db.execute("INSERT INTO input_details VALUES(?,1,'text/uri-list',?)",(key,len(raw)))
    db.execute("INSERT INTO web_links(job,url,bookmark_title,parent) VALUES(?,?,?,?)",(key,url,title,parent))
    if allow_ai is not None:
        db.execute("UPDATE doc_policy SET allowed=? WHERE doc=?",(bool(allow_ai),key))


def enqueue_bookmarks(db,parent,entries,allowed):
    for url,title in entries:
        key=str(uuid5(NAMESPACE_URL,parent+"\n"+normalize_url(url)))
        enqueue(db,key,url,title,parent,allowed)


class WebLinks:
    def __init__(self,store,fetch=fetch_article):
        self.store=store
        self.fetch=fetch

    def submit(self,key,url,allow_ai=None):
        with self.store.connection(True) as db:
            self.store.check_deleted(db,key)
            enqueue(db,key,url.strip(),allow_ai=allow_ai)

    def import_saved(self,key):
        with self.store.connection(True) as db:
            job=self.store.job(db,key)
            if job["status"]!="stored" or job["reason"]:
                raise ArchiveError("이미 처리했거나 가져올 수 없는 북마크 파일입니다.")
            head=db.execute("SELECT substr(data,1,2048) FROM originals WHERE hash=?",(job["hash"],)).fetchone()[0]
            if not is_bookmark(job["filename"],head):
                raise ArchiveError("북마크 파일이 아닙니다.",422)
            db.execute("UPDATE jobs SET status='queued',reason='collect_bookmarks' WHERE id=?",(key,))

    def retry(self,key,attempt):
        with self.store.connection(True) as db:
            changed=db.execute("""UPDATE jobs SET status='queued',attempts=attempts+1,error='',reason=''
                WHERE id=? AND status='failed' AND reason='web' AND attempts=?
                AND EXISTS(SELECT 1 FROM web_links WHERE job=jobs.id AND captured IS NULL)""",(key,attempt)).rowcount
            if not changed:
                raise ArchiveError("다시 수집할 작업 상태가 변경되었습니다.")
            db.execute("""INSERT INTO inputs SELECT job,?,hash,filename,type,memo FROM inputs WHERE job=? AND attempt=1""",
                       (attempt+1,key))
            db.execute("""INSERT INTO input_details SELECT job,?,mime,bytes FROM input_details WHERE job=? AND attempt=1""",
                       (attempt+1,key))

    def recover(self):
        with self.store.connection(True) as db:
            db.execute("UPDATE jobs SET status='queued' WHERE status='reading' AND id IN (SELECT job FROM web_links WHERE captured IS NULL)")

    def process_one(self):
        with self.store.connection(True) as db:
            link=db.execute("""SELECT w.* FROM web_links w JOIN jobs j ON j.id=w.job
                WHERE j.status='queued' AND w.captured IS NULL ORDER BY j.rowid LIMIT 1""").fetchone()
            if not link:
                return False
            key=link["job"]
            db.execute("UPDATE jobs SET status='reading' WHERE id=?",(key,))
        try:
            page=self.fetch(link["url"])
        except ArchiveError as err:
            with self.store.connection(True) as db:
                db.execute("UPDATE jobs SET status='failed',reason='web',error=? WHERE id=?",(str(err),key))
            return True
        captured=datetime.now(timezone.utc).isoformat(timespec="seconds")
        digest=sha256(page["raw"]).hexdigest()
        title=page["title"] or link["bookmark_title"] or link["url"]
        with self.store.connection(True) as db:
            db.execute("INSERT OR IGNORE INTO originals VALUES(?,?)",(digest,page["raw"]))
            db.execute("INSERT INTO versions(job,revision,title,body) VALUES(?,1,?,?)",(key,title,"\n".join(page["lines"])))
            sources.save(db,key,1,digest,[("",i,0,line) for i,line in enumerate(page["lines"],1)])
            db.execute("UPDATE web_links SET final_url=?,captured=?,revision=1 WHERE job=?",(page["final_url"],captured,key))
            kind = "URL"
            if "video_id" in page:
                youtube.save(db,key,1,page)
                kind = "YOUTUBE"
            db.execute("UPDATE jobs SET title=?,hash=?,type=?,revision=1,status='ready',reason='',error='' WHERE id=?",
                       (title,digest,kind,key))
            notices.index_document(db,key)
            self.store.reindex(db,key)
        return True
