"""Ground confirmed schedule changes in dated source positions, independent of upload order."""
from collections import deque
from datetime import date, datetime, timedelta
from itertools import groupby
import json
import re
import unicodedata

from . import kakao


SCHEMA = """
BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS notice_facts(
    job TEXT NOT NULL, revision INTEGER NOT NULL, seq INTEGER NOT NULL,
    event TEXT NOT NULL, name TEXT NOT NULL, field TEXT NOT NULL, stamp TEXT NOT NULL, room TEXT NOT NULL,
    value TEXT NOT NULL, prior TEXT NOT NULL, changed INTEGER NOT NULL, quote TEXT NOT NULL,
    FOREIGN KEY(job,revision,seq) REFERENCES source_parts(job,revision,seq)
);
CREATE INDEX IF NOT EXISTS notice_event ON notice_facts(event,field,stamp);
CREATE INDEX IF NOT EXISTS notice_job ON notice_facts(job);
"""

FIELD = re.compile(r"(?:제출\s*)?(?:마감(?:일시|일|시간|기한)?|기한)|(?:시작\s*|집합\s*|모임\s*)?(?:시간|시각)|장소")
TITLE = re.compile(r"^\s*[\[【](.{2,70}?)[\]】]\s*")
EVENT = re.compile(r"^(.{0,55}?(?:회의|모임|리허설|발표\s*연습|워크숍|세미나|면접|설명회|오리엔테이션|수업|특강|시험|행사|발표회|촬영|공연|시사회))(?=\s|[은는이가을를의]|$)")
MAYBE = re.compile(r"[?？]|어때|어떨|어떤가|어떻|할까|을까|볼까|까요|좋겠|좋을|제안|검토|논의|미정|후보|가안|잠정|아마|가정|예정|고려|희망|가능성|수도\s*있|수\s*있|않|없습|없어|아닙|아니|취소|잘못|착오|정정\s*전|기존\s*공지에|변경\s*전\s*공지|들었|다고\s*(?:해|하|했)|라면|한다면|경우|하면|하면\s*좋")
CHANGE_WORD = r"변경|조정|이동|연장|연기|단축|정정|확정"
CONFIRMED = re.compile(rf"(?:{CHANGE_WORD})(?:\s*(?:했|됐|되었|합니다|됩니다|되니|되어|되며)|(?=\s*[.!。]?\s*$))|옮겼|옮깁니다|옮겨졌|바뀌었|바뀝니다|바꿨|앞당겼|미뤘|미루었습니다")
TENTATIVE = re.compile(rf"{CHANGE_WORD}|옮기|옮길|옮겨|옮기자|바꾸|바꿀|바뀔|늘릴|미루|미룰")
INDIRECT = re.compile(r"안\s*(?:바뀌|옮|바꾸|변경)|(?:했|됐|었|겼)으면|하자|같아요|같습니다|전해\s*들|옛날|지난\s*공지|지난번에는|당시에는|어디|언제|추후|알려\s*주|미확정|아닌")
GENERIC_TITLE = {"공지", "안내", "변경", "정정", "공지사항", "변경안내", "일정변경", "필독", "긴급"}
CLOCK = re.compile(r"(?<!\d)(?:(?:오전|오후)\s*)?(?:[01]?\d|2[0-3])(?:\s*시(?:\s*(?:[0-5]?\d\s*분|반))?|:[0-5]\d)(?!\d)")
DAY = r"(?:(?:20\d{2}\s*(?:년\s*|[./-]))?\d{1,2}\s*(?:월\s*|[./-])\d{1,2}(?:\s*일)?|[월화수목금토일]요일)"
DUE = re.compile(rf"(?:{DAY})(?:\s*(?:\([월화수목금토일]\))?\s*(?:{CLOCK.pattern}))?|{CLOCK.pattern}")
ROOM = re.compile(r"(?:[가-힣A-Za-z0-9-]{1,15}(?:센터|캠퍼스|건물|별관|본관|신관|관|동|층)\s+|(?:별관|본관|신관)\s+)?(?:[A-Za-z]?-?\d{1,4}\s*호(?:실)?|[가-힣A-Za-z0-9-]{0,16}(?:강당|회의실|세미나실|강의실|도서관|카페|스튜디오|체육관|광장|홀))")
POSTED = re.compile(rf"^\s*(?:게시|작성|발송|등록|공지)\s*(?:일시|일자|시각|시간|일)?\s*[:：·]?\s*({kakao.DATE})(?:\s*(?:[월화수목금토일]요일|\([월화수목금토일]\)))?(?:[ \t]+({kakao.TIME}))?\s*$")
PARTICLE = re.compile(r"^(?:으로|에서|은|는|가|이|을|를|도|에)?\s*[:：]?\s*")
SWITCH = re.compile(r"에서|대신|→|->|말고|였다가|였는데|였지만")
WEEKDAY = "월화수목금토일"


def fold(value):
    return re.sub(r"\s+", "", unicodedata.normalize("NFC", value)).casefold()


def key_for(name, stamp):
    # Resolve weekday-labelled recurrent events to a concrete week.
    key = fold(name)
    weekday = re.search(r"(?:(이번주|다음주|지난주))?([월화수목금토일])요일", key)
    if weekday:
        day = date.fromisoformat(stamp[:10])
        offset = {"다음주": 7, "지난주": -7}.get(weekday[1], 0)
        target = day + timedelta(days=WEEKDAY.index(weekday[2]) - day.weekday() + offset)
        key = key[:weekday.start()] + target.isoformat() + key[weekday.end():]
    return key


def comparable(field, value):
    def clock_number(m):
        nums = list(map(int, re.findall(r"\d+", m[0])))
        hour = nums[0]
        if "오전" in m[0] or "오후" in m[0]:
            if not 1 <= hour <= 12:
                return m[0]
            hour = hour % 12 + (12 if "오후" in m[0] else 0)
        minute = 30 if "반" in m[0] else nums[1] if len(nums) > 1 else 0
        return f"{hour:02}:{minute:02}"

    if field == "장소":
        return fold(value)
    value = CLOCK.sub(clock_number, value)
    if field == "마감일":
        value = re.sub(r"(?:(20\d\d)\s*[년./-]\s*)?(\d{1,2})\s*[월./-]\s*(\d{1,2})\s*일?",
                       lambda m: f"{m[1] or ''}/{int(m[2]):02}/{int(m[3]):02}", value)
    return fold(value)


def dated_blocks(text):
    """Only an actual publication label or a full Kakao export supplies chronology."""
    if len(text) > 120_000:
        return
    if kakao.is_export(text):
        for msg in kakao.iter_messages(text):
            if msg.clock and msg.sender:
                yield msg.day + " " + msg.clock, text[msg.start:msg.end]
        return
    lines = text.splitlines()
    marked = [(i, POSTED.fullmatch(line)) for i, line in enumerate(lines) if len(line) < 120]
    posts = [(i, m) for i, m in marked if m]
    # A lone timestamp can appear below the title. No guessing across multiple posts.
    if len(posts) != 1:
        return
    i, match = posts[0]
    day = kakao.iso_day(match[1])
    clock = kakao.clock_time(match[2]) if match[2] else None
    if day and (clock or not match[2]):
        yield day + (" " + clock if clock else ""), "\n".join(lines[:i] + lines[i+1:])


def field_name(label):
    if label == "장소":
        return label
    return "마감일" if "마감" in label or "기한" in label else "시간"


def values(field, body, labeled):
    pattern = {"장소": ROOM, "시간": CLOCK, "마감일": DUE}[field]
    hits = list(pattern.finditer(body))
    if field == "장소" and not hits and labeled:
        # Explicitly labelled free-form venues such as '아트박스 앞' or 'Zoom'.
        match = re.match(r"(.{1,35}?)(?:입니다|이에요|예요|[으]?로\s*(?:변경|옮|이동|바|확정)|에서\s*모|[.!。]?\s*$)", body)
        if match:
            venue = match[1].strip()
            if venue and not (SWITCH.search(venue) or TENTATIVE.search(venue) or CONFIRMED.search(venue)
                              or re.search(r"^(?:공지|안내|미배정|그대로|동일|미공개|아직)|(?:습니다|해요|세요)$", venue)):
                return [venue], ""
    if len(hits) == 1:
        return [hits[0][0]], ""
    if len(hits) == 2 and SWITCH.search(body[hits[0].end():hits[1].start()]):
        return [hits[1][0]], hits[0][0]
    # "302호 공사라 501호로 옮겼어" explicitly names the affected room.
    if field == "장소" and len(hits) == 2 and re.search(r"공사|폐쇄|사용\s*불가", body[hits[0].end():hits[1].start()]):
        return [hits[1][0]], hits[0][0]
    return [], ""


def statements(text, recent=()):
    header = ""
    if re.search(r"(?m)^\s*(?:\[|【)?(?:변경\s*)?(?:제안(?:서|사항)?|검토안|가안|논의용)(?:\]|】|\s*[:：])?\s*$", text):
        return
    for line in unicodedata.normalize("NFC", text).splitlines():
        line = line.strip()
        if not line or len(line) > 700 or MAYBE.search(line) or INDIRECT.search(line):
            continue
        label = TITLE.match(line)
        if label:
            candidate = label[1].strip()
            header = candidate if fold(candidate) not in GENERIC_TITLE else ""
            line = line[label.end():].strip()
        if not line:
            continue
        labels = list(FIELD.finditer(line))
        named = EVENT.match(line)
        if named and named.end() == len(line):
            header = named[1].strip()
            continue
        name = header
        if not name and labels:
            name = re.sub(r"(?:에서|의|은|는|을|를|이|가)$", "", line[:labels[0].start()].strip()).strip()
        if not name and named:
            name = named[1].strip()
        if len(name) > 70:
            continue
        if labels:
            clauses = [(field_name(m[0]), PARTICLE.sub("", line[m.end():end], count=1))
                       for m, end in zip(labels, [n.start() for n in labels[1:]] + [len(line)])]
        else:
            body = line[named.end():] if named and not header else line
            clauses = [("장소", body), ("시간", body)]
        for field, body in clauses:
            found, prior = values(field, body, bool(labels))
            if not found:
                continue
            changed = bool(CONFIRMED.search(body) or prior and re.search(r"→|->", body))
            if not changed and TENTATIVE.search(body):
                continue
            owner = name
            if not owner and prior and changed:
                candidates = {n for _, n, f, v in recent if f == field and comparable(f, v) == comparable(field, prior)}
                if len(candidates) == 1:
                    owner = candidates.pop()
            if len(owner) >= 2:
                yield owner, field, found[0], prior, changed, line


def index_document(db, job):
    db.execute("DELETE FROM notice_facts WHERE job=?", (job,))
    header = db.execute("""SELECT substr(v.body,1,300) FROM jobs j JOIN versions v
        ON v.job=j.id AND v.revision=j.revision WHERE j.id=? AND j.type='TXT'""", (job,)).fetchone()
    room = ""
    if header and header[0]:
        match = re.fullmatch(r"(.+?)(?:\s*님과의?|\s*님과|\s*단체)?\s+카카오톡\s*대화(?:\s.*)?", header[0].splitlines()[0])
        if match:
            room = fold(match[1])
    rows = db.execute("""SELECT p.revision,p.seq,p.text,c.day,c.clock,c.sender,v.transcription
        FROM jobs j JOIN source_parts p ON p.job=j.id AND p.revision=j.revision
        LEFT JOIN chat_messages c USING(job,revision,seq) LEFT JOIN visual_texts v USING(job,revision,seq)
        WHERE j.id=? AND (c.sender IS NOT NULL OR v.transcription IS NOT NULL
            OR j.type IN ('PDF','PPTX','DOCX','HWPX','URL')) ORDER BY p.seq""", (job,))
    recent = deque()
    for row in rows:
        if row["day"]:
            blocks = [(row["day"] + " " + row["clock"], row["text"])] if row["sender"] and row["clock"] else []
        else:
            blocks = dated_blocks(row["transcription"] or row["text"])
        for stamp, text in blocks:
            if row["day"]:
                posted = datetime.fromisoformat(stamp)
                if recent and recent[-1][0] > posted:
                    recent.clear()
                while recent and (posted - recent[0][0]).total_seconds() > 1800:
                    recent.popleft()
            facts = list(statements(text, recent if row["day"] else ()))
            for name, field, value, prior, changed, quote in facts:
                db.execute("INSERT INTO notice_facts VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                           (job, row["revision"], row["seq"], key_for(name, stamp), name, field, stamp,
                            room if row["day"] else "", value, prior, changed, quote))
                if row["day"]:
                    recent.append((posted, name, field, value))


def migrate(db):
    db.executescript(SCHEMA)
    for row in db.execute("SELECT DISTINCT job FROM source_parts"):
        index_document(db, row[0])
    db.execute("PRAGMA user_version=12")
    db.commit()


def chronological_batches(rows):
    for _, per_day in groupby(rows, lambda r: r["stamp"][:10]):
        day = list(per_day)
        timed = [r for r in day if len(r["stamp"]) > 10]
        if not timed:
            yield day
            continue
        # A date without a clock cannot supersede timed evidence on the same day.
        for _, group in groupby(timed, lambda r: r["stamp"][:16]):
            minute = list(group)
            if all(len(r["stamp"]) == 19 for r in minute):
                batches = (list(batch) for _, batch in groupby(minute, lambda r: r["stamp"]))
            else:
                batches = [minute]
            for batch in batches:
                if len(batch) > 1 and batch[0]["room"] and len({r["job"] for r in batch}) == 1:
                    # One export preserves the order of posts stamped with the same minute.
                    for _, message in groupby(sorted(batch, key=lambda r: r["seq"]), lambda r: r["seq"]):
                        yield list(message)
                else:
                    yield batch


def chains(rows):
    """Never use ingestion order to break ties. Inconsistent baselines start a new chain."""
    chain = []
    current = None
    for batch in chronological_batches(rows):
        new = batch[0]
        field = new["field"]
        keys = {(comparable(field, r["value"]), comparable(field, r["prior"]), r["changed"]) for r in batch}
        if len(keys) != 1:
            if chain:
                yield chain
            current, chain = None, []
            continue
        if current:
            before = comparable(field, current["value"])
            days = (date.fromisoformat(new["stamp"][:10]) - date.fromisoformat(current["stamp"][:10])).days
            dated_event = re.search(r"\d+(?:월|회차|회|학기|차)|\d{4}-\d{2}-\d{2}", new["event"])
            linked = days <= 21 or dated_event or bool(new["prior"])
            if linked and before == comparable(field, new["value"]):
                current = new
                continue
            if linked and new["changed"] and (not new["prior"] or comparable(field, new["prior"]) == before):
                chain.append((current, new))
            else:
                if chain:
                    yield chain
                chain = []
        current = new
    if chain:
        yield chain


def scoped_chains(rows):
    facts = list(rows)
    rooms = {r["room"] for r in facts if r["room"]}
    if len(rooms) < 2:
        yield from chains(facts)
    else:
        # A screenshot without an identified chat cannot settle which team's event moved.
        for _, group in groupby(sorted(facts, key=lambda r: r["room"]), lambda r: r["room"]):
            yield from chains(group)


def search(db, ids, terms):
    if not ids or not terms:
        return []
    rows = db.execute("""SELECT n.*,j.title FROM notice_facts n JOIN jobs j ON j.id=n.job
        WHERE (n.event,n.field) IN (SELECT event,field FROM notice_facts
        WHERE job IN (SELECT value FROM json_each(?)))
        ORDER BY n.event,n.field,n.stamp,n.job,n.seq""", (json.dumps(ids),))
    terms = [fold(t) for t in terms]
    matches = set(ids)
    results = []
    def evidence(r):
        return {k:r[k] for k in ("job", "revision", "seq", "stamp", "title", "value", "quote")}
    for _, facts in groupby(rows, lambda r: (r["event"], r["field"])):
        for chain in scoped_chains(facts):
            anchors = {r["job"] for edge in chain for r in edge if r["job"] in matches and
                       all(t in fold(r["name"] + " " + r["quote"] + " " + r["value"]) for t in terms)}
            if anchors:
                for before, after in chain:
                    results.append({"event": after["name"], "field": after["field"], "matches": sorted(anchors),
                                    "before": evidence(before), "after": evidence(after)})
    return sorted(results, key=lambda c: c["after"]["stamp"], reverse=True)
