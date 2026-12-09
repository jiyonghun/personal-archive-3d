"""Local KakaoTalk TXT message positions, keyed to an immutable text revision."""
from dataclasses import dataclass
from datetime import date
from io import StringIO
from itertools import batched
import re
import unicodedata


SCHEMA = """
BEGIN IMMEDIATE;
CREATE TABLE chat_messages(
    job TEXT NOT NULL, revision INTEGER NOT NULL, seq INTEGER NOT NULL,
    day TEXT NOT NULL, clock TEXT, sender TEXT, PRIMARY KEY(job,revision,seq),
    FOREIGN KEY(job,revision,seq) REFERENCES source_parts(job,revision,seq)
);
CREATE TABLE chat_pending(
    job TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY(job,revision),
    FOREIGN KEY(job,revision) REFERENCES versions(job,revision)
);
INSERT INTO chat_pending SELECT v.job,v.revision FROM versions v JOIN jobs j ON j.id=v.job
    WHERE j.type='TXT' AND j.authoredMemo=0;
PRAGMA user_version=7;
COMMIT;
"""

DATE = r"\d{4}\s*(?:년|[./-])\s*\d{1,2}\s*(?:월|[./-])\s*\d{1,2}(?:일|\.)?"
TIME = r"(?:(?:오전|오후)\s*)?\d{1,2}:\d{2}(?::\d{2})?"
DAY_LINE = re.compile(rf"(?:-+\s*)?(?P<day>{DATE})(?:\s*\(?[월화수목금토일]요일\)?)?(?:\s+{TIME})?(?:\s*-+)?")
DESKTOP = re.compile(rf"\[(?P<sender>.{{1,256}}?)\]\s+\[(?P<clock>{TIME})\][ \t]?")
MOBILE = re.compile(rf"(?:(?P<day>{DATE})\s+)?(?P<clock>{TIME}),\s*(?:(?P<old_day>{DATE}),\s*)?")
SENDER = re.compile(r"(?P<sender>.{1,256}?)(?:\s+:[ \t]?|:[ \t])")
EVENT = re.compile(r".{1,512}(?:님이 (?:들어왔습니다|나갔습니다|퇴장했습니다|참여했습니다)|님을 초대했습니다)\.?")
HEADER = re.compile(r"카카오톡\s*대화|KakaoTalk\s+Chat|^(?:Talk_|KakaoTalk_).{0,128}\.txt", re.I)


@dataclass(slots=True)
class Message:
    day: str
    clock: str | None
    sender: str | None
    start: int
    end: int


def iso_day(value):
    try:
        return date(*map(int, re.findall(r"\d+", value))).isoformat()
    except ValueError:
        return None


def clock_time(value):
    hour, minute, *second = map(int, re.findall(r"\d+", value))
    if minute > 59 or (second and second[0] > 59):
        return None
    if value.startswith(("오전", "오후")):
        if not 1 <= hour <= 12:
            return None
        hour = hour % 12 + (12 if value.startswith("오후") else 0)
    elif hour > 23:
        return None
    return f"{hour:02}:{minute:02}" + (f":{second[0]:02}" if second else "")


def message_header(line, day):
    """Return metadata and the body start within the line, or None for a continuation."""
    match = DESKTOP.match(line)
    if match:
        clock = clock_time(match["clock"])
        if day and clock:
            return day, clock, match["sender"], match.end()
        return None
    match = MOBILE.match(line)
    if match:
        explicit = match["day"] or match["old_day"]
        day = iso_day(explicit) if explicit else day
        clock = clock_time(match["clock"])
        if day and clock:
            author = SENDER.match(line, match.end())
            if author:
                return day, clock, author["sender"], author.end()
            if EVENT.fullmatch(line, match.end()):
                return day, clock, None, match.end()
    if day and EVENT.fullmatch(line):
        return day, None, None, 0
    return None


def iter_messages(body):
    day = current = None
    pos = 0
    for raw in StringIO(body, newline=""):
        line = raw.rstrip("\r\n")
        start, end = pos, pos + len(line)
        pos += len(raw)
        # Interior blank lines are kept when the next continuation extends the slice.
        if not line.strip():
            continue
        heading = DAY_LINE.fullmatch(line.strip()) if len(line) <= 120 else None
        if heading:
            if current:
                yield current
            day = iso_day(heading["day"])
            current = None
            continue
        entry = message_header(line, day)
        if entry:
            if current:
                yield current
            day, clock, sender, offset = entry
            current = Message(day, clock, sender, start + offset, end)
        elif current:
            current.end = end
    if current:
        yield current


def is_export(body):
    prefix = body[:8192]
    header = HEADER.search(prefix.splitlines()[0][:512]) if prefix.strip() else None
    if not header and not re.search(DATE, prefix):
        return False
    desktop_heading = re.search(rf"(?m)^---+\s*{DATE}", prefix)
    sent = 0
    for msg in iter_messages(body):
        if msg.sender:
            sent += 1
            if header or desktop_heading or sent >= 2:
                return True
    return False


def save(db, job, revision, digest, body):
    db.execute("INSERT INTO source_files VALUES(?,?,?)", (job, revision, digest))
    # Insert both sides of the foreign key in bounded batches for long exports.
    for batch in batched(enumerate(iter_messages(body), 1), 512):
        parts = []
        for seq, msg in batch:
            text = body[msg.start:msg.end]
            parts.append((job, revision, seq, "", seq, 0, msg.start, msg.end, text,
                          unicodedata.normalize("NFC", text).casefold()))
        db.executemany("INSERT INTO source_parts VALUES(?,?,?,?,?,?,?,?,?,?)", parts)
        db.executemany("INSERT INTO chat_messages VALUES(?,?,?,?,?,?)", (
            (job, revision, seq, msg.day, msg.clock, msg.sender) for seq, msg in batch
        ))


def backfill_one(db, index_notices):
    row = db.execute("""SELECT q.job,q.revision,v.body,j.hash,j.revision AS latest
        FROM chat_pending q JOIN versions v USING(job,revision)
        JOIN jobs j ON j.id=q.job LIMIT 1""").fetchone()
    if not row:
        return False
    recognized = is_export(row["body"])
    if recognized:
        save(db, row["job"], row["revision"], row["hash"], row["body"])
    db.execute("DELETE FROM chat_pending WHERE job=? AND revision=?", (row["job"], row["revision"]))
    if recognized and row["revision"] == row["latest"]:
        index_notices(db, row["job"])
        db.execute("UPDATE metadata SET seq=seq+1")
    return True
