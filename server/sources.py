"""Versioned source positions and local, read-only document views."""
import json
import socket
import subprocess
import sys
import threading
from .search_text import highlight_spans, match_pattern, normalized, original_spans

from .errors import ArchiveError
from . import youtube
from .slide_renderer import SOCKET, MAX_PDF

FORMATS = {"PDF","DOCX","DOC","XLSX","XLS","IMAGE","PPTX","HWPX"}
RENDER_SLOTS = threading.BoundedSemaphore(2)
SCHEMA = """
BEGIN IMMEDIATE;
CREATE TABLE source_files(
    job TEXT NOT NULL, revision INTEGER NOT NULL, hash TEXT NOT NULL REFERENCES originals(hash),
    PRIMARY KEY(job,revision), FOREIGN KEY(job,revision) REFERENCES versions(job,revision)
);
CREATE TABLE source_parts(
    job TEXT NOT NULL, revision INTEGER NOT NULL, seq INTEGER NOT NULL,
    sheet TEXT NOT NULL, row_no INTEGER NOT NULL, col_no INTEGER NOT NULL,
    start INTEGER NOT NULL, end INTEGER NOT NULL, text TEXT NOT NULL, folded TEXT NOT NULL,
    PRIMARY KEY(job,revision,seq), FOREIGN KEY(job,revision) REFERENCES source_files(job,revision)
);
CREATE INDEX source_grid ON source_parts(job,revision,sheet,row_no,col_no);
CREATE INDEX source_offset ON source_parts(job,revision,start);
UPDATE doc_policy SET allowed=0 WHERE doc IN
    (SELECT id FROM jobs WHERE status='stored' AND type IN ('PDF','DOCX','DOC','XLSX','XLS'));
UPDATE jobs SET status='queued' WHERE status='stored' AND type IN ('PDF','DOCX','DOC','XLSX','XLS');
PRAGMA user_version=3;
COMMIT;
"""


OFFICE_SCHEMA = """
BEGIN IMMEDIATE;
CREATE TABLE slide_previews(hash TEXT PRIMARY KEY REFERENCES originals(hash), pdf BLOB NOT NULL);
UPDATE doc_policy SET allowed=0 WHERE doc IN
    (SELECT id FROM jobs WHERE status='stored' AND type IN ('PPTX','HWPX'));
UPDATE jobs SET status='queued' WHERE status='stored' AND type IN ('PPTX','HWPX');
PRAGMA user_version=5;
COMMIT;
"""


def slide_pdf(raw):
    try:
        with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as sock:
            sock.settimeout(55)
            sock.connect(SOCKET)
            sock.sendall(raw)
            sock.shutdown(socket.SHUT_WR)
            with sock.makefile("rb") as stream:
                pdf=stream.read(MAX_PDF+1)
    except OSError:
        raise ArchiveError("슬라이드 변환기에 연결할 수 없습니다. 잠시 후 다시 열어 주세요.",503) from None
    if not pdf.startswith(b"%PDF-") or len(pdf)>MAX_PDF:
        raise ArchiveError("슬라이드 시각 미리보기를 만들 수 없습니다. 원본 파일을 내려받을 수 있습니다.",422)
    return pdf


def invoke(kind, raw, page=None, expected_pages=None):
    cmd=[sys.executable,"-m","server.extract_worker",kind]
    if page is not None:
        cmd.append(str(page))
    if expected_pages is not None:
        cmd.append(str(expected_pages))
    try:
        proc=subprocess.run(cmd,input=raw,capture_output=True,timeout=30)
    except subprocess.TimeoutExpired:
        raise ArchiveError("문서 처리 시간이 한도를 초과했습니다.",422) from None
    if proc.returncode:
        marker=b"\nARCHIVE: "
        reason=proc.stderr.rsplit(marker,1)[1].decode() if marker in proc.stderr else "문서 처리 한도를 초과했거나 읽기가 중단됐습니다."
        raise ArchiveError(reason,422)
    return proc.stdout


def extract(kind, raw):
    try:
        result=json.loads(invoke(kind,raw))
        return result["parts"],result["note"]
    except ArchiveError as err:
        return [],str(err)
    except (ValueError,KeyError):
        return [],"문서 변환 결과를 읽을 수 없습니다."


def save(db,job,revision,digest,parts):
    db.execute("INSERT INTO source_files VALUES(?,?,?)",(job,revision,digest))
    offset=0
    def rows():
        nonlocal offset
        for seq,(sheet,row,col,text) in enumerate(parts,1):
            end=offset+len(text)
            yield job,revision,seq,sheet,row,col,offset,end,text,normalized(text)
            offset=end+1
    db.executemany("INSERT INTO source_parts VALUES(?,?,?,?,?,?,?,?,?,?)",rows())


def column_name(col):
    letters=""
    while col:
        col,letter=divmod(col-1,26)
        letters=chr(65+letter)+letters
    return letters


def label(kind,row):
    if "start_ms" in row.keys() and row["start_ms"] is not None:
        return youtube.time_label(row["start_ms"])
    if "day" in row.keys() and row["day"]:
        return f'{row["day"]} {row["clock"] or "시간 미표기"} · {row["sender"] or "시스템 알림"}'
    if kind=="URL":
        return f'기사 문단 {row["row_no"]}'
    if kind=="PPTX":
        return f'슬라이드 {row["row_no"]}'
    if kind=="IMAGE":
        return "원본 이미지"
    if row["col_no"]:
        return f'{row["sheet"]}!{column_name(row["col_no"])}{row["row_no"]}'
    return f'{row["row_no"]}쪽' if kind=="PDF" else f'문단 {row["row_no"]}'


def matches(db, ids, words, limit=3, offset=0):
    if not ids or not words:
        return {}
    # Only evaluate location text for documents that already matched the archive index.
    db.create_function("fold",1,normalized,deterministic=True)
    rows=db.execute("""WITH texts AS MATERIALIZED (
        SELECT p.job,p.revision,p.seq,p.text || coalesce(v.transcription||char(10)||v.description,'') passage,
               p.folded || fold(coalesce(v.transcription||char(10)||v.description,'')) folded
        FROM source_parts p JOIN jobs j ON j.id=p.job AND j.revision=p.revision
        LEFT JOIN visual_texts v USING(job,revision,seq) WHERE p.job IN (SELECT value FROM json_each(?))
    ), scored AS MATERIALIZED (
        SELECT p.job,p.revision,p.seq,
          (SELECT count(*) FROM json_each(?) WHERE instr(p.folded,value)>0) score
        FROM texts p
    ), ranked AS (
        SELECT *,row_number() OVER(PARTITION BY job ORDER BY score DESC,seq) rank,
               count(*) OVER(PARTITION BY job) total FROM scored WHERE score>0
    )
    SELECT p.*,j.type,c.day,c.clock,c.sender,y.start_ms,r.total,t.passage,t.folded searched FROM ranked r JOIN source_parts p USING(job,revision,seq)
    JOIN texts t USING(job,revision,seq) LEFT JOIN chat_messages c USING(job,revision,seq)
    LEFT JOIN video_cues y USING(job,revision,seq) JOIN jobs j ON j.id=p.job WHERE r.rank>? AND r.rank<=? ORDER BY p.job,r.rank""",
    (json.dumps(ids),json.dumps(words),offset,offset+limit))
    hits={}
    for row in rows:
        pos=min(row["searched"].find(w) for w in words if w in row["searched"])
        raw_pos, _ = next(original_spans(row['passage'], row['searched'], iter([(pos,pos+1)])))
        start=max(0,raw_pos-35)
        hits.setdefault(row["job"],[]).append({"revision":row["revision"],"seq":row["seq"],
            "label":label(row["type"],row),"excerpt":("…" if start else "")+row["passage"][start:start+120],
            "total":row["total"]})
    return hits


def location(db,key,rev,seq,terms=()):
    row=db.execute("""SELECT p.*,j.type,j.revision AS latest,v.title FROM source_parts p JOIN jobs j ON j.id=p.job
        JOIN versions v ON v.job=p.job AND v.revision=p.revision
        WHERE p.job=? AND p.revision=? AND p.seq=?""",(key,rev,seq)).fetchone()
    if row is None:
        raise ArchiveError("이 문서 버전에서 원문 위치를 찾을 수 없습니다.",404)
    track = None
    details = {}
    if row["type"] == "YOUTUBE":
        track = db.execute("SELECT video_id,language,generated FROM video_tracks WHERE job=? AND revision=?",(key,rev)).fetchone()
        details = {c["seq"]:dict(c) for c in db.execute("""SELECT seq,start_ms,end_ms FROM video_cues
            WHERE job=? AND revision=? AND seq BETWEEN ? AND ?""",(key,rev,seq-2,seq+2))}
    elif row["type"] == "TXT":
        details = {c["seq"]:dict(c) for c in db.execute("""SELECT seq,day,clock,sender FROM chat_messages
            WHERE job=? AND revision=? AND seq BETWEEN ? AND ?""",(key,rev,seq-2,seq+2))}
    def part(r):
        extra = details.get(r["seq"], {})
        return {**extra,**{k:r[k] for k in ("seq","row_no","col_no","sheet","start","end","text")},
                "label":label(row["type"],extra or r)}
    bounds=db.execute("SELECT max(seq) FROM source_parts WHERE job=? AND revision=?",(key,rev)).fetchone()[0]
    web=db.execute("SELECT url,final_url,captured FROM web_links WHERE job=? AND revision=?",(key,rev)).fetchone()
    if web and not track:
        context=db.execute("SELECT * FROM source_parts WHERE job=? AND revision=? ORDER BY seq",(key,rev))
    elif row["col_no"]:
        context=db.execute("""SELECT * FROM source_parts WHERE job=? AND revision=? AND sheet=?
            AND row_no BETWEEN ? AND ? AND col_no BETWEEN ? AND ? ORDER BY row_no,col_no""",
            (key,rev,row["sheet"],row["row_no"]-2,row["row_no"]+2,row["col_no"]-2,row["col_no"]+2))
    elif row["type"] not in {"PDF","PPTX","IMAGE"}:
        context=db.execute("""SELECT * FROM source_parts WHERE job=? AND revision=? AND seq BETWEEN ? AND ?
                              ORDER BY seq""",(key,rev,seq-2,seq+2))
    else:
        context=[]
    visual=db.execute("SELECT transcription,description,model FROM visual_texts WHERE job=? AND revision=? AND seq=?",(key,rev,seq)).fetchone()
    video = None
    if track:
        stamp = details[seq]["start_ms"] // 1000
        video = {**dict(track),"playUrl":youtube.watch_url(track["video_id"])+f"&t={stamp}s"}
    chat = row["type"] == "TXT" and seq in details
    pattern = match_pattern(terms)
    highlights = {"text": highlight_spans(row["text"], pattern)}
    if visual:
        for field in ("transcription", "description"):
            highlights[field] = highlight_spans(visual[field], pattern)
    return {"highlights":highlights,"video":video,"hasEditedText":chat and row["latest"]>1,"web":dict(web) if web else None,"visual":dict(visual) if visual else None,"title":row["title"],"type":"KAKAO" if chat else row["type"],"revision":rev,"target":part(row),
            "context":[part(r) for r in context],"previous":seq-1 if seq>1 else None,
            "next":seq+1 if seq<bounds else None}


def page_source(db,key,rev,seq):
    row=db.execute("""SELECT j.type,f.hash,p.row_no FROM source_parts p JOIN source_files f USING(job,revision)
        JOIN jobs j ON j.id=p.job WHERE p.job=? AND p.revision=? AND p.seq=? AND j.type IN ('PDF','PPTX')""",
        (key,rev,seq)).fetchone()
    if not row:
        raise ArchiveError("이 버전에 해당 페이지나 슬라이드가 없습니다.",404)
    return row
