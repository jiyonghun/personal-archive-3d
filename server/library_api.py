import logging
import sqlite3
import threading
from urllib.parse import quote
from uuid import UUID
from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from .archive import ArchiveError, LIMIT


class Worker:
    def __init__(self, store,name="archive-import"):
        self.store = store
        self.wake = threading.Event()
        self.stopped = threading.Event()
        self.thread = threading.Thread(target=self.run, name=name, daemon=True)

    def start(self):
        self.store.recover()
        self.thread.start()

    def stop(self):
        self.stopped.set()
        self.wake.set()
        self.thread.join()

    def run(self):
        needs_recovery = False
        while not self.stopped.is_set():
            self.wake.clear()
            try:
                if needs_recovery:
                    self.store.recover()
                    needs_recovery = False
                if self.store.process_one():
                    continue
            except sqlite3.Error:
                logging.exception("자료 DB 처리 중 오류")
                if self.stopped.wait(2):
                    return
                needs_recovery = True
            self.wake.wait(1)


class Edit(BaseModel):
    revision: int = Field(ge=1)
    title: str = Field(max_length=1024)
    body: str = Field(max_length=LIMIT)


class Annotation(BaseModel):
    revision: int = Field(ge=0)
    text: str = Field(max_length=LIMIT)


class Analysis(BaseModel):
    revision: int = Field(ge=1)
    model: str = Field(min_length=1, max_length=256)


class Search(BaseModel):
    query: str = Field(max_length=2048)


class LocationTerms(BaseModel):
    terms: list[Annotated[str, Field(max_length=8192)]] = Field(max_length=1024)


class WebLink(BaseModel):
    key: UUID
    url: str = Field(min_length=1,max_length=4096)
    allow_ai: bool | None = None


class Choice(BaseModel):
    enabled: bool


class Category(BaseModel):
    category: str | None


class Target(BaseModel):
    id: UUID
    revision: int = Field(ge=1)


class Scope(BaseModel):
    key: UUID
    scope: list[Target] = Field(min_length=1, max_length=10000)
    question: str = Field(default="",max_length=1000)


def endpoints(store, worker, plan, analyses, ai_worker, vision, visual_worker, links, link_worker, quiz_worker):
    router = APIRouter(prefix="/api")

    @router.get("/library")
    @router.get("/jobs")
    def library(since: int | None = None):
        return store.snapshot(since)

    @router.get("/health")
    def health():
        with store.connection() as db:
            db.execute("SELECT seq FROM metadata").fetchone()
        workers=(worker,ai_worker,visual_worker,link_worker,quiz_worker)
        return Response(status_code=200 if all(w.thread.is_alive() for w in workers) else 503)

    async def receive(req, key, name, memo=False, expected=0, allow_ai=None, allow_visual=False):
        raw = bytearray()
        async for chunk in req.stream():
            if len(raw) + len(chunk) > LIMIT:
                await run_in_threadpool(store.reject_size,str(key),name,len(raw)+len(chunk),expected)
                raise ArchiveError("파일당 최대 크기는 20 MiB입니다.", 413)
            raw.extend(chunk)
        await run_in_threadpool(store.receive, str(key), name, bytes(raw), memo,
                                req.headers.get("content-type",""), expected, allow_ai, allow_visual)
        worker.wake.set()
        return {"id": str(key)}

    @router.post("/imports/oversize", status_code=202)
    def record_oversize(key: UUID, name: str = Query(max_length=1024), size: int = Query(gt=LIMIT),
                        attempt: int = Query(default=0,ge=0)):
        store.reject_size(str(key),name,size,attempt)
        return {"id":str(key)}

    @router.post("/imports", status_code=202)
    async def upload(req: Request, key: UUID, name: str = Query(max_length=1024), allow_ai: bool | None = None, allow_visual: bool = False):
        return await receive(req,key,name,allow_ai=allow_ai,allow_visual=allow_visual)

    @router.post("/memos", status_code=202)
    async def memo(req: Request, key: UUID, name: str = Query(max_length=1024), allow_ai: bool | None = None):
        return await receive(req,key,name,memo=True,allow_ai=allow_ai)

    @router.post("/jobs/{key}/retry", status_code=202)
    async def retry(req: Request, key: UUID, attempt: int = Query(ge=1), name: str = Query(max_length=1024)):
        return await receive(req,key,name,expected=attempt)

    @router.post("/web-links",status_code=202)
    def submit_link(data: WebLink):
        links.submit(str(data.key),data.url,data.allow_ai)
        link_worker.wake.set()
        return {"id":str(data.key)}

    @router.post("/documents/{key}/import-bookmarks",status_code=202)
    def existing_bookmarks(key: UUID):
        links.import_saved(str(key))
        worker.wake.set()
        return {"id":str(key)}

    @router.post("/web-links/{key}/retry",status_code=202)
    def retry_link(key: UUID, attempt: int = Query(ge=1)):
        links.retry(str(key),attempt)
        link_worker.wake.set()
        return {"id":str(key)}

    @router.post("/search")
    def search(data: Search):
        return store.search_results(data.query)

    @router.get("/documents/{key}")
    def current(key: UUID):
        return store.current(str(key))

    @router.delete("/documents/{key}")
    def delete_document(key: UUID, revision: int | None = Query(default=None,ge=1)):
        store.delete(str(key),revision)
        return {"deleted":True}

    @router.post("/documents/{key}/matches")
    def matches(key: UUID, data: Search, offset: int = Query(0,ge=0)):
        return {"items":store.matching_locations(str(key),data.query,offset)}

    @router.get("/documents/{key}/versions/{revision}/locations/{seq}")
    def location(key: UUID, revision: int, seq: int):
        return store.location(str(key),revision,seq)

    @router.post("/documents/{key}/versions/{revision}/locations/{seq}")
    def highlighted_location(key: UUID, revision: int, seq: int, data: LocationTerms):
        return store.location(str(key),revision,seq,data.terms)

    @router.get("/documents/{key}/versions/{revision}/locations/{seq}/page.png")
    def page(key: UUID, revision: int, seq: int):
        return Response(store.page_image(str(key),revision,seq),media_type="image/png")

    @router.get("/documents/{key}/original")
    def original(key: UUID):
        row = store.original(str(key))
        return Response(row["data"], media_type="application/octet-stream", headers={
            "Content-Disposition":"attachment; filename*=UTF-8''" + quote(row["filename"], safe=""),
            "ETag": '"'+row["hash"]+'"',
        })

    @router.get("/documents/{key}/versions/{revision}/content")
    def version(key: UUID, revision: int, download: bool = False):
        row = store.version(str(key),revision)
        if not download:
            return row
        with store.connection() as db:
            suffix = "." + store.job(db,str(key))["type"].lower()
        name = row["title"]
        if not name.lower().endswith(suffix):
            name += suffix
        return Response(row["body"].encode(), media_type="application/octet-stream", headers={
            "Content-Disposition":"attachment; filename*=UTF-8''" + quote(name,safe=""),
        })

    @router.get("/documents/{key}/latest-edit")
    def latest_edit(key: UUID):
        current = store.current(str(key))
        if current["type"] not in {"TXT","MD"} or current["revision"] < 2:
            raise ArchiveError("내려받을 편집본이 없습니다.",404)
        return version(key,current["revision"],download=True)

    @router.patch("/documents/{key}")
    def edit(key: UUID, data: Edit):
        return {"revision":store.edit(str(key),data.revision,data.title,data.body)}

    @router.put("/documents/{key}/annotation")
    def annotate(key: UUID, data: Annotation):
        return {"revision":store.annotate(str(key),data.revision,data.text)}

    @router.post("/documents/{key}/summary")
    def summarize(key: UUID, data: Analysis):
        return store.summarize(str(key),data.revision,data.model,plan.summary)

    @router.get("/documents/{key}/versions/{revision}/locations/{seq}/image")
    def image(key: UUID, revision: int, seq: int):
        with store.connection() as db:
            row = db.execute("""SELECT o.data FROM source_files f JOIN originals o ON o.hash=f.hash
                JOIN jobs j ON j.id=f.job JOIN source_parts p USING(job,revision)
                WHERE f.job=? AND f.revision=? AND p.seq=? AND j.type='IMAGE'""",(str(key),revision,seq)).fetchone()
        if not row:
            raise ArchiveError("검증된 원본 이미지가 없습니다.",404)
        raw = row["data"]
        mime = "image/png" if raw.startswith(b'\x89PNG') else "image/jpeg" if raw.startswith(b'\xff\xd8') else "image/webp"
        return Response(raw,media_type=mime)

    @router.put("/documents/{key}/visual-policy")
    def visual_policy(key: UUID, data: Choice):
        vision.policy(str(key),data.enabled)
        visual_worker.wake.set()
        return {"enabled":data.enabled}

    @router.post("/documents/{key}/visual-retry", status_code=202)
    def visual_retry(key: UUID):
        vision.retry(str(key))
        visual_worker.wake.set()
        return {"id":str(key)}

    @router.put("/analysis-settings")
    def default_policy(data: Choice):
        analyses.default(data.enabled)
        return {"enabled":data.enabled}

    @router.put("/documents/{key}/ai-policy")
    def permission(key: UUID, data: Choice):
        analyses.policy(str(key),data.enabled)
        ai_worker.wake.set()
        return {"enabled":data.enabled}

    @router.put("/documents/{key}/category")
    def category(key: UUID, data: Category):
        analyses.pin(str(key),data.category)
        return {"category":data.category}

    @router.post("/documents/{key}/versions/{revision}/reanalyze",status_code=202)
    def reanalyze(key: UUID, revision: int):
        analyses.retry_doc(str(key),revision)
        ai_worker.wake.set()
        return {"revision":revision}

    @router.post("/analyses",status_code=202)
    def ask(data: Scope):
        refs = {str(t.id):t.revision for t in data.scope}
        if len(refs)!=len(data.scope):
            raise ArchiveError("중복된 자료가 있습니다.",422)
        analyses.ask(str(data.key),[{"id":key,"revision":rev} for key,rev in refs.items()],data.question.strip())
        ai_worker.wake.set()
        return {"id":str(data.key)}

    @router.get("/analyses")
    def history():
        return {"items":analyses.history()}

    @router.post("/analyses/{key}/retry",status_code=202)
    def retry_answer(key: UUID):
        analyses.retry_answer(str(key))
        ai_worker.wake.set()
        return {"id":str(key)}

    @router.get("/analyses/{key}")
    def answer(key: UUID):
        return analyses.get(str(key))

    return router
