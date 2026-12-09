"""Local, blind image comparisons and project-specific reference sets."""
from collections import Counter
from io import BytesIO
import json
import random
from statistics import fmean, pstdev

from PIL import Image, ImageOps
from . import sources
from .errors import ArchiveError

IMAGE_TABLES = """
CREATE TABLE taste_images(
 session TEXT NOT NULL REFERENCES taste_sessions(id), slot INTEGER NOT NULL, doc TEXT,
 revision INTEGER NOT NULL, preview BLOB NOT NULL, metrics TEXT NOT NULL,
 PRIMARY KEY(session,slot), FOREIGN KEY(doc,revision) REFERENCES source_files(job,revision)
);
CREATE TABLE taste_pairs(
 session TEXT NOT NULL, number INTEGER NOT NULL, lhs INTEGER NOT NULL, rhs INTEGER NOT NULL,
 winner INTEGER CHECK(winner IS NULL OR winner IN (lhs,rhs)), PRIMARY KEY(session,number),
 FOREIGN KEY(session,lhs) REFERENCES taste_images(session,slot), FOREIGN KEY(session,rhs) REFERENCES taste_images(session,slot)
);
"""
SCHEMA = """
BEGIN IMMEDIATE;
CREATE TABLE taste_sessions(
 id TEXT PRIMARY KEY, project TEXT NOT NULL, selection TEXT NOT NULL, basis TEXT,
 created TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
""" + IMAGE_TABLES + """
PRAGMA user_version=10;
COMMIT;
"""
FEATURES=(("brightness",24),("saturation",30),("contrast",14))


def schedule(size,rng):
    """Cover every image; modest sets get two distinct comparisons per image."""
    slots=list(range(size))
    rng.shuffle(slots)
    pairs=[]
    for i in range(0,size,1 if size<=12 else 2):
        a,b=slots[i],slots[(i+1)%size]
        pairs.append((a,b) if rng.randrange(2) else (b,a))
    rng.shuffle(pairs)
    return pairs


def metrics(preview,masks):
    # Sample unmasked pixels in the same orientation and on the same background as the comparison.
    with Image.open(BytesIO(preview)) as image:
        image.thumbnail((64,64),Image.Resampling.BOX)
        width,height=image.size
        light=ImageOps.grayscale(image)
        saturation=image.convert("HSV").getchannel("S")
        values=[]
        colors=[]
        for y in range(height):
            for x in range(width):
                # Exclude any sampling cell that intersects a redaction.
                if any(x/width<r and (x+1)/width>l and y/height<b and (y+1)/height>t for l,t,r,b in masks):
                    continue
                values.append(light.getpixel((x,y)))
                colors.append(saturation.getpixel((x,y)))
        if not values:
            raise ArchiveError("가림 영역이 이미지를 모두 덮습니다. 보이는 영역을 남겨 주세요.",422)
        return [round(fmean(values),2),round(fmean(colors),2),round(pstdev(values),2)]


def tendencies(measures,pairs):
    counts={name:{"higher":0,"lower":0} for name,_ in FEATURES}
    for left,right,winner in pairs:
        other=right if winner==left else left
        for i,(name,threshold) in enumerate(FEATURES):
            delta=measures[winner][i]-measures[other][i]
            if abs(delta)>=threshold:
                counts[name]["higher" if delta>0 else "lower"]+=1
    return counts


def check_selection(items):
    if not 3<=len(items)<=100 or len({i["doc"] for i in items})!=len(items):
        raise ArchiveError("서로 다른 이미지 3~100장을 선택하세요.",422)
    for item in items:
        masks=item["masks"]
        if len(masks)>16 or any(not (0<=l<r<=1 and 0<=t<b<=1) for l,t,r,b in masks):
            raise ArchiveError("가림 영역의 위치와 크기를 확인하세요.",422)


def session(db,key):
    row=db.execute("SELECT * FROM taste_sessions WHERE id=?",(key,)).fetchone()
    if not row:
        raise ArchiveError("취향 실험을 찾을 수 없습니다.",404)
    return row


class Experiments:
    def __init__(self,store):
        self.store=store

    def images(self):
        with self.store.connection() as db:
            return [dict(r) for r in db.execute("""SELECT j.id AS doc,j.revision,v.title FROM jobs j
                JOIN source_files f ON f.job=j.id AND f.revision=j.revision JOIN versions v USING(job,revision)
                WHERE j.type='IMAGE' ORDER BY j.rowid DESC""")]

    def history(self):
        with self.store.connection() as db:
            return [dict(r) for r in db.execute("""SELECT s.id,s.project,s.created,
                count(p.number) AS total,count(p.winner) AS done,s.basis IS NOT NULL AS saved
                FROM taste_sessions s JOIN taste_pairs p ON p.session=s.id GROUP BY s.id ORDER BY s.rowid DESC""")]

    def create(self,key,project,items):
        project=project.strip()
        if not 1<=len(project)<=100:
            raise ArchiveError("작업 이름을 1~100자로 입력하세요.",422)
        check_selection(items)
        selection=json.dumps(items,sort_keys=True)
        def exists(db):
            row=db.execute("SELECT project,selection FROM taste_sessions WHERE id=?",(key,)).fetchone()
            if row and tuple(row)!=(project,selection):
                raise ArchiveError("같은 요청 번호로 다른 실험을 만들 수 없습니다.")
            return bool(row)
        prepared=[]
        seen=set()
        with self.store.connection() as db:
            if exists(db):
                return
            for item in items:
                row=db.execute("""SELECT f.hash,o.data FROM source_files f JOIN jobs j ON j.id=f.job
                    JOIN originals o ON o.hash=f.hash WHERE f.job=? AND f.revision=? AND j.type='IMAGE'
                    AND j.revision=f.revision""",(item["doc"],item["revision"])).fetchone()
                if not row:
                    raise ArchiveError("목록을 다시 열고 읽을 수 있는 이미지를 선택하세요.",422)
                if row["hash"] in seen:
                    raise ArchiveError("내용이 같은 이미지가 있습니다. 한 장만 선택하세요.",422)
                seen.add(row["hash"])
                masks=item["masks"]
                preview=sources.invoke("TASTE",row["data"],json.dumps(masks))
                prepared.append((item["doc"],item["revision"],preview,json.dumps(metrics(preview,masks))))
        with self.store.connection(True) as db:
            if exists(db):
                return
            for doc,revision,_,_ in prepared:
                if not db.execute("SELECT 1 FROM source_files WHERE job=? AND revision=?",(doc,revision)).fetchone():
                    raise ArchiveError("자료가 삭제되었습니다. 비교할 이미지를 다시 선택하세요.")
            db.execute("INSERT INTO taste_sessions(id,project,selection) VALUES(?,?,?)",(key,project,selection))
            db.executemany("INSERT INTO taste_images VALUES(?,?,?,?,?,?)",
                           [(key,slot,*values) for slot,values in enumerate(prepared)])
            db.executemany("INSERT INTO taste_pairs(session,number,lhs,rhs) VALUES(?,?,?,?)",
                           [(key,n,l,r) for n,(l,r) in enumerate(schedule(len(items),random.SystemRandom()),1)])

    def get(self,key):
        with self.store.connection() as db:
            db.execute("BEGIN")
            row=session(db,key)
            pairs=db.execute("SELECT number,lhs,rhs,winner FROM taste_pairs WHERE session=? ORDER BY number",(key,)).fetchall()
            pending=next((p for p in pairs if p["winner"] is None),None)
            info={"id":key,"total":len(pairs)}
            if pending:
                return {**info,"state":"voting","round":pending["number"]}
            photos=db.execute("""SELECT i.slot,i.doc,i.revision,i.metrics,coalesce(v.title,'삭제된 자료') AS title
                FROM taste_images i LEFT JOIN versions v ON v.job=i.doc AND v.revision=i.revision
                WHERE session=? ORDER BY slot""",(key,)).fetchall()
            votes=[(p["lhs"],p["rhs"],p["winner"]) for p in pairs]
            wins=Counter(w for _,_,w in votes)
            shown=Counter(slot for l,r,_ in votes for slot in (l,r))
            items=[{k:p[k] for k in ("slot","doc","revision","title")} |
                   {"wins":wins[p["slot"]],"shown":shown[p["slot"]]} for p in photos]
            for item in items:
                if item["doc"] is None:
                    pair=next(p for p in pairs if item["slot"] in (p["lhs"],p["rhs"]))
                    side="left" if item["slot"]==pair["lhs"] else "right"
                    item["previewUrl"]=f"/api/taste/{key}/rounds/{pair['number']}/{side}.jpg"
            return {**info,"state":"saved" if row["basis"] else "result","project":row["project"],"items":items,
                    "basis":json.loads(row["basis"] or "[]"),"features":tendencies([json.loads(p["metrics"]) for p in photos],votes)}

    def picture(self,key,number,side):
        with self.store.connection() as db:
            row=db.execute("""SELECT i.preview FROM taste_pairs p JOIN taste_images i ON i.session=p.session
                AND i.slot=CASE WHEN ?='left' THEN p.lhs ELSE p.rhs END WHERE p.session=? AND p.number=?
                AND NOT EXISTS (SELECT 1 FROM taste_pairs earlier WHERE earlier.session=p.session
                                AND earlier.number<p.number AND earlier.winner IS NULL)""",(side,key,number)).fetchone()
            if not row or side not in ("left","right"):
                raise ArchiveError("비교할 이미지를 찾을 수 없습니다.",404)
            return row["preview"]

    def vote(self,key,number,side):
        with self.store.connection(True) as db:
            pair=db.execute("SELECT * FROM taste_pairs WHERE session=? AND number=?",(key,number)).fetchone()
            if not pair or side not in ("left","right"):
                raise ArchiveError("현재 비교를 다시 열어 주세요.",422)
            winner=pair["lhs" if side=="left" else "rhs"]
            if pair["winner"]==winner:
                return
            pending=db.execute("SELECT min(number) FROM taste_pairs WHERE session=? AND winner IS NULL",(key,)).fetchone()[0]
            if pending!=number:
                raise ArchiveError("이미 선택했거나 현재 차례가 아닌 비교입니다.")
            db.execute("UPDATE taste_pairs SET winner=? WHERE session=? AND number=?",(winner,key,number))

    def save(self,key,slots):
        with self.store.connection(True) as db:
            row=session(db,key)
            if row["basis"]:
                if json.loads(row["basis"])==slots:
                    return
                raise ArchiveError("이 작업의 기준은 이미 저장했습니다.")
            if db.execute("SELECT 1 FROM taste_pairs WHERE session=? AND winner IS NULL",(key,)).fetchone():
                raise ArchiveError("비교를 마친 후 작업 기준을 선택하세요.")
            available={r[0] for r in db.execute("SELECT slot FROM taste_images WHERE session=?",(key,))}
            if len(slots)!=3 or len(set(slots))!=3 or not set(slots)<=available:
                raise ArchiveError("이번 실험에서 서로 다른 이미지 세 장을 고르세요.",422)
            db.execute("UPDATE taste_sessions SET basis=? WHERE id=?",(json.dumps(slots),key))
