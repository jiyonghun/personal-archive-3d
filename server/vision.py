"""One consented subscription read per immutable source and physical page."""
import json
import unicodedata
from . import notices, sources
from .errors import ArchiveError
from .plan import PlanError

SCHEMA = """
BEGIN IMMEDIATE;
CREATE TABLE visual_grants(job TEXT PRIMARY KEY REFERENCES jobs(id), generation INTEGER NOT NULL, allowed INTEGER NOT NULL);
CREATE TABLE visual_cache(
    hash TEXT NOT NULL REFERENCES originals(hash), page INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'queued',
    attempts INTEGER NOT NULL DEFAULT 0, transcription TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', PRIMARY KEY(hash,page)
);
CREATE TABLE visual_pages(
    job TEXT NOT NULL, revision INTEGER NOT NULL, seq INTEGER NOT NULL, hash TEXT NOT NULL, page INTEGER NOT NULL,
    visible INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(job,revision,seq),
    FOREIGN KEY(job,revision,seq) REFERENCES source_parts(job,revision,seq),
    FOREIGN KEY(hash,page) REFERENCES visual_cache(hash,page)
);
CREATE INDEX visual_origin ON visual_pages(hash,page);
CREATE VIEW visual_texts AS SELECT p.job,p.revision,p.seq,c.transcription,c.description,c.model
    FROM visual_pages p JOIN visual_cache c USING(hash,page) WHERE p.visible AND c.state='done';
CREATE TRIGGER visual_state AFTER UPDATE OF state ON visual_cache BEGIN UPDATE metadata SET seq=seq+1; END;
CREATE TRIGGER visual_policy AFTER UPDATE ON visual_grants BEGIN UPDATE metadata SET seq=seq+1; END;
CREATE TRIGGER visual_added AFTER INSERT ON visual_grants BEGIN UPDATE metadata SET seq=seq+1; END;
INSERT INTO visual_cache(hash,page) SELECT DISTINCT f.hash,p.row_no FROM source_parts p JOIN source_files f USING(job,revision)
    JOIN jobs j ON j.id=p.job WHERE j.type='PDF' AND p.text='';
INSERT INTO visual_pages SELECT p.job,p.revision,p.seq,f.hash,p.row_no,0 FROM source_parts p JOIN source_files f USING(job,revision)
    JOIN jobs j ON j.id=p.job WHERE j.type='PDF' AND p.text='';
UPDATE jobs SET type='IMAGE',status='queued' WHERE status='stored' AND type IN ('IMAGE','JPG','JPEG','PNG','WEBP');
PRAGMA user_version=4;
COMMIT;
"""

ELIGIBLE = """FROM visual_pages p JOIN jobs j ON j.id=p.job AND j.revision=p.revision
              JOIN visual_grants g ON g.job=p.job AND g.allowed
              JOIN visual_cache c ON c.hash=p.hash AND c.page=p.page"""


def register(db, key, rev, kind, digest, parts):
    if kind not in ("IMAGE", "PDF"):
        return
    pages = [(seq, part[1]) for seq, part in enumerate(parts, 1) if not part[3].strip()]
    db.executemany("INSERT OR IGNORE INTO visual_cache(hash,page) VALUES(?,?)", ((digest, n) for _, n in pages))
    db.executemany("INSERT INTO visual_pages(job,revision,seq,hash,page) VALUES(?,?,?,?,?)",
                   ((key, rev, seq, digest, n) for seq, n in pages))


def attach(db, key):
    count = db.execute("""UPDATE visual_pages AS p SET visible=1 WHERE job=? AND visible=0
        AND EXISTS(SELECT 1 FROM visual_grants g WHERE g.job=p.job AND g.allowed)
        AND EXISTS(SELECT 1 FROM visual_cache c WHERE c.hash=p.hash AND c.page=p.page AND c.state='done')""", (key,)).rowcount
    if count:
        db.execute("UPDATE jobs SET status='ready',error='' WHERE id=?", (key,))
    return count


def index_terms(db, key):
    return [r[0] for r in db.execute("""SELECT transcription||char(10)||description FROM visual_texts v
        JOIN jobs j ON j.id=v.job AND j.revision=v.revision WHERE v.job=? ORDER BY seq""", (key,))]


def fields(db, items):
    by_id = {row["id"]: row for row in items}
    candidates = db.execute("""SELECT p.job, count(*) total, sum(p.visible) done, coalesce(g.allowed,0) allowed,
        sum(CASE WHEN g.allowed OR p.visible THEN c.attempts ELSE 0 END) attempts,
        max(CASE WHEN g.allowed THEN c.error ELSE '' END) error,
        max(CASE WHEN g.allowed AND c.state='blocked' THEN 1 ELSE 0 END) blocked,
        max(CASE WHEN g.allowed AND c.state IN ('preparing','sent') THEN 1 ELSE 0 END) running
        FROM visual_pages p JOIN jobs j ON j.id=p.job AND j.revision=p.revision
        JOIN visual_cache c ON c.hash=p.hash AND c.page=p.page LEFT JOIN visual_grants g ON g.job=p.job GROUP BY p.job""")
    for r in candidates:
        state = ('done' if r['done']==r['total'] else 'local' if not r['allowed'] else
                 'blocked' if r['blocked'] else 'reading' if r['running'] else 'queued')
        item = by_id[r["job"]]
        item["visual"] = {k:r[k] for k in ("allowed","total","done","attempts","error")}
        item["visual"]["state"] = state
        if item["type"] == "PDF":
            item["error"] = "텍스트 없는 쪽은 이미지 판독을 허용하면 검색할 수 있습니다." if state=="local" else ""


class Withdrawn(Exception):
    pass


class Vision:
    def __init__(self, store, read):
        self.store = store
        self.read = read

    def policy(self, key, enabled):
        with self.store.connection(True) as db:
            self.store.job(db, key)
            db.execute("""INSERT INTO visual_grants VALUES(?,1,?) ON CONFLICT(job) DO UPDATE
                SET generation=generation+1,allowed=excluded.allowed WHERE allowed<>excluded.allowed""", (key,enabled))
            if attach(db,key):
                notices.index_document(db,key)
                self.store.reindex(db,key)

    def retry(self, key):
        with self.store.connection(True) as db:
            changed = db.execute("""UPDATE visual_cache SET state='queued',error='' WHERE state='blocked'
                AND (hash,page) IN (SELECT p.hash,p.page """ + ELIGIBLE + " WHERE p.job=?)", (key,)).rowcount
            if not changed:
                raise ArchiveError("허용한 자료 중 다시 읽을 페이지가 없습니다.",409)

    def recover(self):
        with self.store.connection(True) as db:
            db.execute("UPDATE visual_cache SET state='queued' WHERE state='preparing'")
            db.execute("""UPDATE visual_cache SET state='blocked',error='전송 후 종료되어 결과를 확인할 수 없습니다.'
                          WHERE state='sent'""")

    def process_one(self):
        with self.store.connection(True) as db:
            row = db.execute("SELECT p.*,j.type,g.generation " + ELIGIBLE + """ WHERE c.state='queued'
                AND NOT EXISTS(SELECT 1 FROM visual_cache b WHERE b.hash=p.hash AND b.state='blocked')
                ORDER BY c.rowid,p.rowid LIMIT 1""").fetchone()
            if not row:
                return False
            origin = (row["hash"],row["page"])
            db.execute("UPDATE visual_cache SET state='preparing' WHERE hash=? AND page=?", origin)

        def before_send():
            with self.store.connection(True) as db:
                valid = db.execute("SELECT 1 " + ELIGIBLE + """ WHERE p.job=? AND p.revision=? AND p.seq=?
                    AND g.generation=? AND c.state='preparing'""", (row["job"],row["revision"],row["seq"],row["generation"])).fetchone()
                if not valid:
                    raise Withdrawn()
                db.execute("UPDATE visual_cache SET state='sent',attempts=attempts+1 WHERE hash=? AND page=?", origin)

        try:
            with self.store.connection() as db:
                raw = db.execute("SELECT data FROM originals WHERE hash=?", (origin[0],)).fetchone()[0]
            with sources.RENDER_SLOTS:
                pixels = sources.invoke(row["type"], raw, row["page"])
            reply = self.read(pixels, before_send)
            output = json.loads(reply["text"].strip().removeprefix("```json").removesuffix("```").strip())
            texts = [output[k] for k in ("transcription","description")]
            if any(not isinstance(t,str) or len(t)>100000 for t in texts):
                raise ValueError()
            texts = [unicodedata.normalize("NFC", t.replace("\x00","").strip()) for t in texts]
        except Withdrawn:
            with self.store.connection(True) as db:
                db.execute("UPDATE visual_cache SET state='queued' WHERE hash=? AND page=? AND state='preparing'", origin)
            return True
        except Exception as err:
            reason = str(err) if isinstance(err,(PlanError,ArchiveError)) else "판독 결과를 확인하지 못했습니다. 다시 시도하면 사용량이 추가될 수 있습니다."
            with self.store.connection(True) as db:
                db.execute("""UPDATE visual_cache SET state='blocked',error=?
                    WHERE hash=? AND page=? AND state IN ('preparing','sent')""", (reason,*origin))
            return True

        with self.store.connection(True) as db:
            db.execute("""UPDATE visual_cache SET state='done',transcription=?,description=?,model=?,error=''
                          WHERE hash=? AND page=? AND state='sent'""", (*texts,reply["model"],*origin))
            keys = db.execute("SELECT DISTINCT p.job " + ELIGIBLE + " WHERE p.hash=? AND p.page=?", origin).fetchall()
            for item in keys:
                if attach(db,item[0]):
                    notices.index_document(db,item[0])
                    self.store.reindex(db,item[0])
        return True
