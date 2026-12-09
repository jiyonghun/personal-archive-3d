"""SQLite is the source of truth for accepted inputs, processing and revisions."""
from contextlib import contextmanager
from hashlib import sha256
from pathlib import Path
from . import analysis, kakao, links, notices, quizzes, sources, taste, vision, youtube
from .errors import ArchiveError
import json
import re
import sqlite3
import threading
from .search_text import normalized

LIMIT = 20 * 1024 * 1024
TEXT = {"TXT", "MD", "CSV"}
SCHEMA_VERSION = 13


def decode_text(raw, chat_candidate):
    encoding = "utf-16" if raw.startswith((b'\xff\xfe', b'\xfe\xff')) else "utf-8-sig"
    try:
        body = raw.decode(encoding)
    except UnicodeDecodeError:
        if chat_candidate and encoding == "utf-8-sig":
            legacy = raw.decode("cp949")
            if kakao.is_export(legacy):
                return legacy, True
        raise
    return body, chat_candidate and kakao.is_export(body)


def checked_body(body):
    if not body.strip():
        raise ArchiveError("본문을 입력해 주세요.", 422)
    if len(body.encode()) > LIMIT:
        raise ArchiveError("본문을 20 MiB 이하로 줄여 주세요.", 413)


SCHEMA = """
BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS originals(hash TEXT PRIMARY KEY, data BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS jobs(
    id TEXT PRIMARY KEY, title TEXT NOT NULL, filename TEXT NOT NULL, type TEXT NOT NULL,
    hash TEXT NOT NULL REFERENCES originals(hash), authoredMemo INTEGER NOT NULL,
    created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    status TEXT NOT NULL DEFAULT 'queued', error TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '',
    attempts INTEGER NOT NULL DEFAULT 1, revision INTEGER NOT NULL DEFAULT 0,
    annotation TEXT NOT NULL DEFAULT '', noteRevision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS inputs(
    job TEXT NOT NULL REFERENCES jobs(id), attempt INTEGER NOT NULL, hash TEXT NOT NULL REFERENCES originals(hash),
    filename TEXT NOT NULL, type TEXT NOT NULL, memo INTEGER NOT NULL, PRIMARY KEY(job,attempt)
);
CREATE TABLE IF NOT EXISTS oversized(
    id TEXT PRIMARY KEY, title TEXT NOT NULL, size INTEGER NOT NULL, attempts INTEGER NOT NULL,
    created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS input_details(
    job TEXT NOT NULL, attempt INTEGER NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL,
    PRIMARY KEY(job,attempt), FOREIGN KEY(job,attempt) REFERENCES inputs(job,attempt)
);
CREATE TABLE IF NOT EXISTS versions(
    job TEXT NOT NULL REFERENCES jobs(id), revision INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
    summary TEXT, model TEXT, PRIMARY KEY(job,revision)
);
CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(corpus, tokenize='trigram');
CREATE TABLE IF NOT EXISTS metadata(seq INTEGER NOT NULL);
INSERT INTO metadata SELECT 0 WHERE NOT EXISTS(SELECT 1 FROM metadata);
CREATE TRIGGER IF NOT EXISTS jobs_added AFTER INSERT ON jobs BEGIN UPDATE metadata SET seq=seq+1; END;
CREATE TRIGGER IF NOT EXISTS jobs_changed AFTER UPDATE ON jobs BEGIN UPDATE metadata SET seq=seq+1; END;
CREATE TRIGGER IF NOT EXISTS summary_changed AFTER UPDATE OF summary ON versions BEGIN UPDATE metadata SET seq=seq+1; END;
PRAGMA user_version=1;
COMMIT;
"""

# Experiments own their masked comparison images. Detach their original pointers
# on deletion while keeping votes, comparison order, and saved reference sets.
DELETION_SCHEMA = """
BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS deleted_documents(id TEXT PRIMARY KEY);
ALTER TABLE taste_pairs RENAME TO previous_taste_pairs;
ALTER TABLE taste_images RENAME TO previous_taste_images;
""" + taste.IMAGE_TABLES + """
INSERT INTO taste_images SELECT * FROM previous_taste_images;
INSERT INTO taste_pairs SELECT * FROM previous_taste_pairs;
DROP TABLE previous_taste_pairs;
DROP TABLE previous_taste_images;
PRAGMA user_version=13;
COMMIT;
"""


class Archive:
    def __init__(self, path, convert_slides=sources.slide_pdf):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.convert_slides = convert_slides
        self.slide_lock = threading.Lock()
        self.summary_lock = threading.Lock()
        with self.connection() as db:
            schema_version = db.execute("PRAGMA user_version").fetchone()[0]
            if not 0 <= schema_version <= SCHEMA_VERSION:
                raise RuntimeError("지원하지 않는 자료 DB 버전입니다.")
            db.execute("PRAGMA journal_mode=WAL")
            if schema_version < 2:
                db.executescript(SCHEMA)
                db.executescript(analysis.SCHEMA)
            if schema_version < 3:
                db.executescript(sources.SCHEMA)
            if schema_version < 4:
                db.executescript(vision.SCHEMA)
            if schema_version < 5:
                db.executescript(sources.OFFICE_SCHEMA)
            if schema_version < 6:
                db.executescript(links.SCHEMA)
            if schema_version < 7:
                db.executescript(kakao.SCHEMA)
            if schema_version < 8:
                db.executescript(youtube.SCHEMA)
            if schema_version < 9:
                db.executescript(quizzes.SCHEMA)
            if schema_version < 10:
                db.executescript(taste.SCHEMA)
            if schema_version < 11:
                db.executescript("""BEGIN IMMEDIATE;
                    ALTER TABLE quizzes ADD COLUMN generation INTEGER NOT NULL DEFAULT 1;
                    PRAGMA user_version=11;
                    COMMIT;""")
            if schema_version < 12:
                notices.migrate(db)
            if schema_version < 13:
                db.executescript(DELETION_SCHEMA)

    @contextmanager
    def connection(self, write=False):
        db = sqlite3.connect(self.path, timeout=15, isolation_level=None)
        db.row_factory = sqlite3.Row
        try:
            db.execute("PRAGMA foreign_keys=ON")
            if write:
                db.execute("BEGIN IMMEDIATE")
            yield db
            db.commit()
        finally:
            db.close()  # An unfinished transaction rolls back.

    @staticmethod
    def job(db, key):
        row = db.execute("SELECT * FROM jobs WHERE id=?", (key,)).fetchone()
        if not row:
            raise ArchiveError("자료를 찾을 수 없습니다.", 404)
        return row

    @staticmethod
    def check_deleted(db, key):
        if db.execute("SELECT 1 FROM deleted_documents WHERE id=?", (key,)).fetchone():
            raise ArchiveError("이미 삭제한 자료입니다.", 410)

    def reject_size(self, key, name, size, expected=0):
        if size <= LIMIT or not name.strip() or len(name)>1024:
            raise ArchiveError("파일 이름 또는 크기를 확인하세요.", 422)
        with self.connection(True) as db:
            self.check_deleted(db,key)
            if db.execute("SELECT 1 FROM jobs WHERE id=?", (key,)).fetchone():
                raise ArchiveError("교체 파일이 한도를 초과합니다. 기존 입력을 보존했습니다.", 413)
            old = db.execute("SELECT * FROM oversized WHERE id=?", (key,)).fetchone()
            if old and (old["attempts"],old["title"],old["size"]) == (expected+1,name,size):
                return
            if (old["attempts"] if old else 0) != expected:
                raise ArchiveError("이 작업의 입력이 이미 변경됐습니다.")
            db.execute("""INSERT INTO oversized(id,title,size,attempts) VALUES(?,?,?,?)
                          ON CONFLICT(id) DO UPDATE SET title=excluded.title,size=excluded.size,
                          attempts=excluded.attempts""", (key,name,size,expected+1))
            db.execute("UPDATE metadata SET seq=seq+1")

    def receive(self, key, name, raw, memo=False, mime="", expected=0, allow_ai=None, allow_visual=False):
        if len(raw) > LIMIT:
            self.reject_size(key,name,len(raw),expected)
            raise ArchiveError("파일이 20 MiB를 초과합니다.", 413)
        if not name.strip() or len(name) > 1024:
            raise ArchiveError("자료 이름을 1~1024자로 입력하세요.", 422)
        if memo:
            try:
                checked_body(raw.decode("utf-8"))
            except UnicodeDecodeError:
                raise ArchiveError("메모는 UTF-8이어야 합니다.", 422) from None
        filename = name + ".txt" if memo else name
        kind = "IMAGE" if mime.startswith("image/") else filename.rsplit(".", 1)[-1].upper()
        kind = "IMAGE" if kind in {"JPG", "JPEG", "PNG", "WEBP"} else kind
        kind = "MD" if kind == "MARKDOWN" else kind
        digest = sha256(raw).hexdigest()
        with self.connection(True) as db:
            self.check_deleted(db,key)
            if db.execute('SELECT 1 FROM web_links WHERE job=?',(key,)).fetchone():
                raise ArchiveError('웹 자료는 원래 주소로 다시 수집하세요.')
            attempt = expected + 1
            previous = db.execute("SELECT hash,filename,type,memo FROM inputs WHERE job=? AND attempt=?",
                                  (key, attempt)).fetchone()
            if previous:
                prior = tuple(previous)
                if prior[2] in {"JPG", "JPEG", "PNG", "WEBP"}:
                    prior = (prior[0],prior[1],"IMAGE",prior[3])
                if prior != (digest, filename, kind, memo):
                    raise ArchiveError("같은 작업에 다른 입력이 접수되었습니다. 현황을 새로 확인하세요.")
                return
            rejected = db.execute("SELECT * FROM oversized WHERE id=?",(key,)).fetchone()
            if rejected and rejected["attempts"] != expected:
                raise ArchiveError("교체 전 시도 횟수가 일치하지 않습니다.")
            if expected and not rejected:
                row = self.job(db, key)
                if row["attempts"] != expected or row["status"] != "failed":
                    raise ArchiveError("작업 상태가 바뀌었습니다. 현황을 새로 확인하세요.")
            db.execute("INSERT OR IGNORE INTO originals VALUES(?,?)", (digest, raw))
            if expected and not rejected:
                db.execute("""UPDATE jobs SET title=?,filename=?,type=?,hash=?,authoredMemo=?,attempts=?,
                              status='queued',error='',reason='' WHERE id=?""",
                           (name, filename, kind, digest, memo, attempt, key))
            else:
                db.execute("INSERT INTO jobs(id,title,filename,type,hash,authoredMemo) VALUES(?,?,?,?,?,?)",
                           (key, name, filename, kind, digest, memo))
            if (allow_ai is not None and not expected) or rejected:
                db.execute("UPDATE doc_policy SET allowed=? WHERE doc=?", (bool(allow_ai),key))
            if kind in {"IMAGE","PDF"}:
                db.execute("""INSERT INTO visual_grants VALUES(?,1,?) ON CONFLICT(job) DO UPDATE
                              SET generation=generation+1,allowed=excluded.allowed""",(key,allow_visual))
            if rejected:
                db.execute("UPDATE jobs SET created=?,attempts=? WHERE id=?", (rejected["created"],attempt,key))
                db.execute("DELETE FROM oversized WHERE id=?", (key,))
            db.execute("INSERT INTO inputs VALUES(?,?,?,?,?,?)", (key, attempt, digest, filename, kind, memo))
            db.execute("INSERT INTO input_details VALUES(?,?,?,?)", (key,attempt,mime,len(raw)))

    def recover(self):
        # The app runs one worker in one container. Its predecessor's reads are safe to replay.
        with self.connection(True) as db:
            db.execute("UPDATE jobs SET status='queued' WHERE status='reading' AND id NOT IN (SELECT job FROM web_links)")

    def process_one(self):
        with self.connection(True) as db:
            row = db.execute("SELECT * FROM jobs WHERE status='queued' AND id NOT IN (SELECT job FROM web_links) ORDER BY rowid LIMIT 1").fetchone()
            if not row:
                return kakao.backfill_one(db, notices.index_document)
            key = row["id"]
            db.execute("UPDATE jobs SET status='reading' WHERE id=?", (key,))
        body, status, note = "", "stored", ""
        parts = []
        bookmarks = None
        is_chat = False
        if row["type"] in TEXT:
            raw = self.original(key)["data"]
            try:
                body, is_chat = decode_text(raw, row["type"] == "TXT" and not row["authoredMemo"])
            except UnicodeDecodeError:
                with self.connection(True) as db:
                    db.execute("""UPDATE jobs SET status='failed',reason='encoding',
                                  error='본문 인코딩을 읽지 못했습니다. UTF-8로 저장한 파일을 선택하세요.' WHERE id=?""",(key,))
                return True
            status = "ready"
        elif row["type"] in sources.FORMATS:
            parts,note=sources.extract(row["type"],self.original(key)["data"])
            body="\n".join(part[3] for part in parts)
            if body.strip():
                status="ready"
        elif row["type"] in ("HTML","HTM","URL","WEBLOC"):
            raw=self.original(key)["data"]
            if links.is_bookmark(row["filename"],raw):
                try:
                    bookmarks,skipped=links.parse_bookmarks(row["filename"],raw)
                except ArchiveError as err:
                    with self.connection(True) as db:
                        db.execute("UPDATE jobs SET status='failed',reason='bookmark',error=? WHERE id=?",(str(err),key))
                    return True
                note=f"북마크 링크 {len(bookmarks)}건 접수 · 중복 또는 지원하지 않는 주소 {skipped}건 제외"
        with self.connection(True) as db:
            if bookmarks is not None:
                allow_articles=row["reason"]!="collect_bookmarks" and db.execute(
                    "SELECT allowed FROM doc_policy WHERE doc=?",(key,)).fetchone()[0]
                links.enqueue_bookmarks(db,key,bookmarks,allow_articles)
                db.execute("UPDATE jobs SET reason='bookmarks' WHERE id=?",(key,))
            revision=row["revision"]
            if not revision or parts:
                revision+=1
                db.execute("INSERT INTO versions(job,revision,title,body) VALUES(?,?,?,?)",
                           (key,revision,row["title"],body))
                if is_chat:
                    kakao.save(db,key,revision,row["hash"],body)
                if parts:
                    sources.save(db,key,revision,row["hash"],parts)
                    vision.register(db,key,revision,row["type"],row["hash"],parts)
                db.execute("UPDATE jobs SET revision=?,status=?,error=? WHERE id=?",(revision,status,note,key))
            else:
                db.execute("UPDATE jobs SET status=?,error=? WHERE id=?",(status,note,key))
            vision.attach(db,key)
            notices.index_document(db,key)
            self.reindex(db,key)
        return True

    @staticmethod
    def reindex(db, key):
        row = db.execute("""SELECT j.rowid,j.title,j.filename,j.annotation,v.body,v.summary FROM jobs j
                            JOIN versions v ON v.job=j.id AND v.revision=j.revision WHERE j.id=?""",(key,)).fetchone()
        fields = [row[k] or "" for k in ("title", "filename", "annotation", "body", "summary")]
        web=db.execute("SELECT url,final_url,bookmark_title FROM web_links WHERE job=?",(key,)).fetchone()
        if web:
            fields.extend(value or "" for value in web)
        corpus = normalized("\n".join([*fields, *analysis.index_terms(db,key), *vision.index_terms(db,key)]))
        db.execute("DELETE FROM search_index WHERE rowid=?", (row[0],))
        db.execute("INSERT INTO search_index(rowid,corpus) VALUES(?,?)",(row[0],corpus))

    @staticmethod
    def query_terms(query):
        words=re.sub(r"찾아줘|보여줘|알려줘|검색해줘|저장한|지난번", "", normalized(query)).split()
        return list(dict.fromkeys(words))

    def search(self,query):
        with self.connection() as db:
            return self.search_ids(db,self.query_terms(query))

    def search_results(self,query):
        words=self.query_terms(query)
        with self.connection() as db:
            db.execute("BEGIN")
            ids=self.search_ids(db,words)
            return {"ids":ids,"locations":sources.matches(db,ids,words),"changes":notices.search(db,ids,words)}

    def matching_locations(self,key,query,offset):
        with self.connection() as db:
            return sources.matches(db,[key],self.query_terms(query),20,offset).get(key,[])

    def location(self,key,revision,seq,terms=()):
        with self.connection() as db:
            db.execute("BEGIN")
            return sources.location(db,key,revision,seq,terms)

    def page_image(self,key,revision,seq):
        with sources.RENDER_SLOTS:
            with self.connection() as db:
                db.execute("BEGIN")
                source=sources.page_source(db,key,revision,seq)
                digest,number=source["hash"],source["row_no"]
                if source["type"]=="PDF":
                    raw=db.execute("SELECT data FROM originals WHERE hash=?",(digest,)).fetchone()[0]
                else:
                    count=db.execute("SELECT count(*) FROM source_parts WHERE job=? AND revision=?",(key,revision)).fetchone()[0]
            if source["type"]=="PDF":
                return sources.invoke("PDF",raw,number)
            # Serialize first conversion. No SQLite transaction spans the converter request.
            with self.slide_lock:
                with self.connection() as db:
                    db.execute("BEGIN")
                    sources.page_source(db,key,revision,seq)
                    cached=db.execute("SELECT pdf FROM slide_previews WHERE hash=?",(digest,)).fetchone()
                    if not cached:
                        raw=db.execute("SELECT data FROM originals WHERE hash=?",(digest,)).fetchone()[0]
                if not cached:
                    pdf=self.convert_slides(raw)
                    image=sources.invoke("SLIDE",pdf,number,count)
                    with self.connection(True) as db:
                        sources.page_source(db,key,revision,seq)
                        db.execute("INSERT OR IGNORE INTO slide_previews VALUES(?,?)",(digest,pdf))
                    return image
            return sources.invoke("SLIDE",cached[0],number,count)

    @staticmethod
    def search_ids(db,words):
        clauses, params = [], []
        long = [word for word in words if len(word) >= 3 and "\x00" not in word]
        if long:
            clauses.append("search_index MATCH ?")
            params.append(" AND ".join('"'+word.replace('"','""')+'"' for word in long))
        order = ["j.rowid DESC"]
        if words:
            encoded = json.dumps(words,ensure_ascii=False)
            clauses.append("NOT EXISTS(SELECT 1 FROM json_each(?) WHERE instr(corpus,value)=0)")
            params.append(encoded)
            if long:
                order.insert(0,"bm25(search_index)")
            order.insert(0,"(SELECT count(*) FROM json_each(?) WHERE instr(norm(j.title),value)>0) DESC")
            params.append(encoded)
        where = " WHERE "+" AND ".join(clauses) if clauses else ""
        db.create_function("norm",1,normalized,deterministic=True)
        sql = "SELECT j.id FROM search_index JOIN jobs j ON j.rowid=search_index.rowid"
        return [r[0] for r in db.execute(sql+where+" ORDER BY "+", ".join(order),params)]

    def snapshot(self, since=None):
        with self.connection() as db:
            db.execute("BEGIN")
            seq = db.execute("SELECT seq FROM metadata").fetchone()[0]
            if seq == since:
                return {"seq":seq}
            db.create_function("bookmark_file",2,links.is_bookmark,deterministic=True)
            rows = db.execute("""SELECT j.*,substr(v.body,1,140) preview, (j.status='ready' AND length(CAST(trim(v.body,char(10)||char(13)||' ') AS BLOB))>0) hasText,
                                 EXISTS(SELECT 1 FROM source_files f WHERE f.job=j.id AND f.revision=j.revision) hasLocations,
                                 EXISTS(SELECT 1 FROM chat_messages c WHERE c.job=j.id AND c.revision=j.revision) isChat,
                                 w.url webUrl,w.captured webCaptured,
                                 (j.status='stored' AND j.reason='' AND (j.type IN ('URL','WEBLOC') OR
                                  (j.type IN ('HTML','HTM') AND EXISTS(SELECT 1 FROM originals o WHERE o.hash=j.hash AND
                                     bookmark_file(j.filename,substr(o.data,1,2048)))))) canImportBookmarks,
                                 v.summary aiSummary,v.model FROM jobs j LEFT JOIN web_links w ON w.job=j.id LEFT JOIN versions v
                                 ON v.job=j.id AND v.revision=j.revision ORDER BY j.rowid DESC""")
            items = [dict(r) for r in rows]
            analysis.analysis_fields(db,items)
            vision.fields(db,items)
            for r in db.execute("SELECT * FROM oversized"):
                items.append({**dict(r),"type":r["title"].rsplit(".",1)[-1].upper(),"revision":0,
                              "status":"failed","reason":"size","error":"파일이 20 MiB를 초과합니다. 작은 파일을 선택하세요."})
            items.sort(key=lambda r:r["created"], reverse=True)
            auto = db.execute("SELECT auto FROM analysis_settings WHERE id=1").fetchone()[0]
            return {"seq":seq, "items":items, "autoNew":bool(auto)}

    def current(self, key):
        with self.connection() as db:
            row = self.job(db,key)
            return {k:row[k] for k in ("id","title","type","status","revision","annotation","noteRevision")}

    def original(self, key):
        with self.connection() as db:
            db.execute("BEGIN")
            row = self.job(db,key)
            raw = db.execute("SELECT data FROM originals WHERE hash=?", (row["hash"],)).fetchone()[0]
            return dict(filename=row["filename"], data=raw, hash=row["hash"])

    def delete(self, key, revision=None):
        with self.connection(True) as db:
            row = self.job(db,key)
            if row["status"] not in ("ready","stored"):
                raise ArchiveError("처리가 끝난 자료에서 삭제할 수 있습니다.")
            if revision is not None and row["revision"] != revision:
                raise ArchiveError("자료가 변경되었습니다. 최신 자료를 확인한 뒤 다시 삭제하세요.")

            digests = db.execute("""SELECT hash FROM jobs WHERE id=?
                UNION SELECT hash FROM inputs WHERE job=?
                UNION SELECT hash FROM source_files WHERE job=?""",(key,key,key)).fetchall()
            db.execute("DELETE FROM search_index WHERE rowid=(SELECT rowid FROM jobs WHERE id=?)",(key,))
            db.execute("UPDATE taste_images SET doc=NULL WHERE doc=?",(key,))
            db.execute("UPDATE web_links SET parent=NULL WHERE parent=?",(key,))
            db.execute("DELETE FROM analyses WHERE doc=?",(key,))
            db.execute("DELETE FROM doc_policy WHERE doc=?",(key,))
            for table in ("notice_facts","video_cues","video_tracks","chat_messages","chat_pending",
                          "visual_pages","visual_grants","source_parts","source_files","web_links",
                          "versions","input_details","inputs"):
                db.execute(f"DELETE FROM {table} WHERE job=?",(key,))
            db.execute("DELETE FROM jobs WHERE id=?",(key,))
            # A late retry of an accepted upload must not recreate the deleted UUID.
            db.execute("INSERT INTO deleted_documents(id) VALUES(?)",(key,))
            for digest, in digests:
                db.execute("""DELETE FROM visual_cache WHERE hash=? AND NOT EXISTS(
                    SELECT 1 FROM visual_pages p WHERE p.hash=visual_cache.hash AND p.page=visual_cache.page)""",(digest,))
                db.execute("""DELETE FROM slide_previews WHERE hash=?
                    AND NOT EXISTS(SELECT 1 FROM source_files WHERE hash=?)""",(digest,digest))
                db.execute("""DELETE FROM originals WHERE hash=?
                    AND NOT EXISTS(SELECT 1 FROM jobs WHERE hash=?)
                    AND NOT EXISTS(SELECT 1 FROM inputs WHERE hash=?)
                    AND NOT EXISTS(SELECT 1 FROM source_files WHERE hash=?)""",(digest,)*4)
            db.execute("UPDATE metadata SET seq=seq+1")

    def version(self, key, revision):
        with self.connection() as db:
            row = db.execute("SELECT * FROM versions WHERE job=? AND revision=?", (key,revision)).fetchone()
            if not row:
                raise ArchiveError("해당 본문 버전을 찾을 수 없습니다.",404)
            result = {k:row[k] for k in ("title","revision","body")}
            result["planSummary"] = {"summary":row["summary"], "model":row["model"]} if row["summary"] else None
            return result

    def edit(self, key, base, title, body):
        checked_body(body)
        title = title.strip() or "새로운 메모"
        with self.connection(True) as db:
            row = self.job(db,key)
            if row["status"] != "ready" or row["type"] not in {"MD","TXT"}:
                raise ArchiveError("편집할 수 없는 자료입니다.")
            if row["revision"] != base:
                raise ArchiveError("다른 탭이 먼저 저장했습니다. 초안을 복사한 뒤 최신 버전을 확인하세요.")
            db.execute("INSERT INTO versions(job,revision,title,body) VALUES(?,?,?,?)",(key,base+1,title,body))
            if row["type"] == "TXT" and not row["authoredMemo"] and kakao.is_export(body):
                kakao.save(db,key,base+1,row["hash"],body)
            db.execute("UPDATE jobs SET title=?,revision=? WHERE id=?",(title,base+1,key))
            notices.index_document(db,key)
            self.reindex(db,key)
            return base+1

    def annotate(self, key, base, text):
        with self.connection(True) as db:
            row = self.job(db,key)
            if row["noteRevision"] != base or not row["revision"]:
                raise ArchiveError("자료 주석이 변경됐습니다. 입력을 복사한 뒤 새로 확인하세요.")
            db.execute("UPDATE jobs SET annotation=?,noteRevision=? WHERE id=?", (text,base+1,key))
            self.reindex(db,key)
            return base+1

    def summarize(self, key, revision, model, generate):
        with self.summary_lock:
            with self.connection() as db:
                row = self.job(db,key)
                if not row["authoredMemo"] or not revision or row["revision"] != revision:
                    raise ArchiveError("최신 버전의 직접 작성한 메모를 열어 주세요.")
            version = self.version(key,revision)
            if version["planSummary"]:
                return version["planSummary"]
            answer = generate(version["body"],model)
            with self.connection(True) as db:
                db.execute("UPDATE versions SET summary=?, model=? WHERE job=? AND revision=?",
                           (answer["summary"],answer["model"],key,revision))
                current = self.job(db,key)["revision"]
                if current == revision:
                    self.reindex(db,key)
            if current != revision:
                raise ArchiveError("요약 도중 메모가 변경됐습니다. 요약은 이전 버전에 보관했습니다.")
            return answer
