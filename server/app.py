from contextlib import asynccontextmanager
from html import escape
import hashlib
import hmac
import os
import secrets
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .links import WebLinks
from .vision import Vision
from .analysis import Analyses
from .archive import Archive, ArchiveError
from .library_api import Worker, endpoints
from .plan import Plan, PlanError
from .provider import OpenAIPlan
from .quizzes import Quizzes
from .quiz_api import endpoints as quiz_endpoints
from .taste import Experiments
from .taste_api import endpoints as taste_endpoints

ORIGIN = "http://127.0.0.1:" + str(int(os.getenv("ARCHIVE_PORT", "8080")))
WEB = Path(__file__).resolve().parents[1] / "web"


class Memo(BaseModel):
    model: str
    body: str = Field(min_length=1, max_length=20 * 1024 * 1024)


class ModelChoice(BaseModel):
    model: str


def create_app(plan, archive=None):
    store = archive if archive is not None else Archive(plan.path.parent / "library.sqlite3")
    worker = Worker(store)
    analyses = Analyses(store,plan.analyze)
    ai_worker = Worker(analyses,"archive-analysis")
    quizzes = Quizzes(store,plan.analyze)
    quiz_worker = Worker(quizzes,"archive-quiz")

    vision = Vision(store,plan.read_image)
    visual_worker = Worker(vision,"archive-visual")

    links = WebLinks(store)
    link_worker = Worker(links,"archive-links")

    @asynccontextmanager
    async def lifespan(app):
        worker.start()
        ai_worker.start()
        visual_worker.start()
        link_worker.start()
        quiz_worker.start()
        try:
            yield
        finally:
            quiz_worker.stop()
            link_worker.stop()
            visual_worker.stop()
            ai_worker.stop()
            worker.stop()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    signing_key = secrets.token_bytes(32)
    authority = urlsplit(plan.origin).netloc
    last_login_error = None

    def proof(session):
        return hmac.new(signing_key, session.encode(), hashlib.sha256).hexdigest()

    @app.middleware("http")
    async def local_only(req, next_handler):
        if req.headers.get("host") != authority:
            return JSONResponse({"error": "설정된 로컬 주소로 접속하세요."}, 403)
        if req.method in {"POST", "PUT", "PATCH", "DELETE"}:
            session = req.cookies.get("archive_session", "")
            if (req.headers.get("origin") != plan.origin or not session or
                    not secrets.compare_digest(req.headers.get("x-archive-csrf", ""), proof(session))):
                return JSONResponse({"error": "페이지에서 연결 상태를 다시 확인하세요."}, 403)
        response = await next_handler(req)
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-Content-Type-Options"] = "nosniff"
        if req.url.path.startswith(("/api/", "/auth/")):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(ArchiveError)
    @app.exception_handler(PlanError)
    async def plan_error(req, err):
        return JSONResponse({"error": str(err)}, err.status)

    @app.exception_handler(httpx.HTTPError)
    async def network_error(req, err):
        return JSONResponse({"error": "OpenAI 서버에 연결할 수 없습니다. 네트워크를 확인하세요."}, 502)

    def session_response(req, payload):
        session = req.cookies.get("archive_session") or secrets.token_urlsafe(32)
        res = JSONResponse({**payload, "csrf": proof(session)})
        res.set_cookie("archive_session", session, httponly=True, samesite="lax", path="/")
        return res

    @app.get("/api/session")
    def session(req: Request):
        return session_response(req, {})

    @app.get("/api/ai/status")
    def status(req: Request):
        return session_response(req, {**plan.status(), "loginError": last_login_error})

    @app.post("/api/ai/login")
    def login(req: Request):
        nonlocal last_login_error
        last_login_error = None
        return {"url": plan.start(req.cookies["archive_session"])}

    @app.get("/auth/callback")
    def callback(req: Request):
        nonlocal last_login_error
        try:
            plan.finish(dict(req.query_params), req.cookies.get("archive_session"))
        except (PlanError, httpx.HTTPError) as err:
            message = str(err) if isinstance(err, PlanError) else "인증 서버에 연결하지 못했습니다."
            # Provider details and callback query values must never reach markup or logs.
            last_login_error = message
            return HTMLResponse(f"""<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ChatGPT 구독 연결 오류 · 문득</title><link rel="stylesheet" href="/styles.css"></head>
<body class="connect-page"><main><h1>ChatGPT 구독 연결 오류</h1>
<p role="alert">{escape(message)}</p><a href="/connect.html">다시 연결하기</a></main></body></html>""",
                                status_code=400)
        last_login_error = None
        return RedirectResponse("/connect.html#result", status_code=303)

    @app.get("/api/ai/models")
    def models():
        return {"models": plan.catalog()}

    @app.post("/api/ai/model")
    def select_model(data: ModelChoice):
        plan.choose(data.model)
        return {"model": data.model}

    @app.post("/api/ai/disconnect")
    def disconnect():
        return {"revoked": plan.disconnect()}

    @app.post("/api/ai/summary")
    def summarize(data: Memo):
        if len(data.body.encode()) > 20 * 1024 * 1024:
            raise PlanError("메모 본문이 20 MiB를 초과합니다.", 413)
        return plan.summary(data.body, data.model)

    app.include_router(quiz_endpoints(quizzes,quiz_worker))
    app.include_router(taste_endpoints(Experiments(store)))
    app.include_router(endpoints(store,worker,plan,analyses,ai_worker,vision,visual_worker,links,link_worker,quiz_worker))
    app.mount("/", StaticFiles(directory=WEB, html=True), name="web")
    return app


def production():
    provider = OpenAIPlan(httpx.Client(timeout=httpx.Timeout(120, connect=10), follow_redirects=False))
    return create_app(Plan(os.getenv("ARCHIVE_AUTH_DIR", "/auth"), provider, ORIGIN),
                      Archive(Path(os.getenv("ARCHIVE_DATA_DIR", "/data")) / "archive.sqlite3"))
