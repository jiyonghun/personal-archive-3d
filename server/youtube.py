"""Public YouTube captions, stored with the exact text revision they describe."""
import math
import re
from urllib.parse import parse_qs, urlsplit

from requests.adapters import BaseAdapter
from requests.models import Response

from .errors import ArchiveError

SCHEMA = """
BEGIN IMMEDIATE;
CREATE TABLE video_tracks(job TEXT NOT NULL, revision INTEGER NOT NULL, video_id TEXT NOT NULL,
    language TEXT NOT NULL, generated INTEGER NOT NULL, PRIMARY KEY(job,revision),
    FOREIGN KEY(job,revision) REFERENCES versions(job,revision));
CREATE TABLE video_cues(job TEXT NOT NULL, revision INTEGER NOT NULL, seq INTEGER NOT NULL,
    start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL, PRIMARY KEY(job,revision,seq),
    FOREIGN KEY(job,revision,seq) REFERENCES source_parts(job,revision,seq),
    FOREIGN KEY(job,revision) REFERENCES video_tracks(job,revision));
PRAGMA user_version=8;
COMMIT;
"""

def video_id(url):
    uri = urlsplit(url)
    host = (uri.hostname or "").lower().rstrip(".")
    parts = uri.path.strip("/").split("/")
    if host == "youtu.be" and len(parts) == 1:
        value = parts[0]
    elif host in {"youtube.com","www.youtube.com","m.youtube.com","www.youtube-nocookie.com"}:
        if parts == ["watch"]:
            value = parse_qs(uri.query).get("v", [""])[0]
        elif len(parts) == 2 and parts[0] in {"shorts","embed","live"}:
            value = parts[1]
        else:
            return None
    else:
        return None
    return value if re.fullmatch(r"[A-Za-z0-9_-]{11}", value) else None


def watch_url(identifier):
    return "https://www.youtube.com/watch?v=" + identifier


def time_label(milliseconds):
    seconds, fraction = divmod(milliseconds, 1000)
    minutes, second = divmod(seconds, 60)
    hour, minute = divmod(minutes, 60)
    stamp = f"{hour}:{minute:02}:{second:02}" if hour else f"{minute}:{second:02}"
    return stamp + (f".{fraction:03}" if fraction else "")


def cue_rows(transcript):
    cues = []
    size = 0
    for entry in transcript:
        text = entry.text.strip()
        if not text:
            continue
        if not all(math.isfinite(n) and n >= 0 for n in (entry.start, entry.duration)) or entry.start + entry.duration >= 2**63 / 1000:
            raise ArchiveError("자막에서 올바른 재생 시점을 읽지 못했습니다.",422)
        size += len(text) + 1
        if size > 2_000_000 or len(cues) >= 20_000:
            raise ArchiveError("영상 자막이 저장 한도를 초과합니다.",422)
        cues.append((round(entry.start*1000),round((entry.start+entry.duration)*1000),text))
    if not cues:
        raise ArchiveError("영상에서 읽을 수 있는 공개 자막이 없습니다.",422)
    return cues


def language_rank(track):
    language = track.language_code.split("-")[0].lower()
    return ({"ko":0,"en":1}.get(language,2), track.is_generated)


class PublicCaptionTransport(BaseAdapter):
    """Use the archive's vetted socket and size limits for all library requests."""
    def send(self, request, **kwargs):
        from .article_worker import normalize_url, open_page
        url = normalize_url(request.url)
        uri = urlsplit(url)
        if uri.scheme != "https" or uri.netloc != "www.youtube.com":
            raise ArchiveError("공식 YouTube 주소에서만 자막을 읽을 수 있습니다.",422)
        location, raw, mime = open_page(url, method=request.method, body=request.body,
                                       content_type=request.headers.get("Content-Type"), captions=True)
        response = Response()
        response.request, response.url = request, url
        response.status_code = 302 if location else 200
        response._content = raw or b""
        response.encoding = "utf-8"
        response.headers["Content-Type"] = mime or "text/plain"
        if location:
            response.headers["Location"] = location
        return response

    def close(self):
        pass

def read_captions(identifier):
    from requests import Session
    from youtube_transcript_api import (AgeRestricted, PoTokenRequired, TranscriptsDisabled,
                                        VideoUnavailable, YouTubeTranscriptApi, YouTubeTranscriptApiException)

    try:
        with Session() as session:
            session.trust_env = False
            transport = PublicCaptionTransport()
            session.mount("https://",transport)
            session.mount("http://",transport)
            tracks = sorted(YouTubeTranscriptApi(http_client=session).list(identifier),key=language_rank)
            for track in tracks:
                try:
                    cues = cue_rows(track.fetch())
                except PoTokenRequired:
                    continue
                return track.language_code, track.is_generated, cues
    except TranscriptsDisabled:
        raise ArchiveError("이 영상에서 제공하는 공개 자막이 없습니다.",422) from None
    except (AgeRestricted,VideoUnavailable):
        raise ArchiveError("공개 상태로 열 수 없는 YouTube 영상입니다.",422) from None
    except YouTubeTranscriptApiException:
        raise ArchiveError("지금 YouTube에서 공개 자막을 읽을 수 없습니다. 나중에 다시 수집하세요.",422) from None
    raise ArchiveError("가져올 수 있는 공개 자막 트랙이 없습니다.",422)


def save(db, key, revision, page):
    db.execute("INSERT INTO video_tracks VALUES(?,?,?,?,?)",
               (key,revision,page["video_id"],page["lang"],int(page["generated"])))
    db.executemany("INSERT INTO video_cues VALUES(?,?,?,?,?)", (
        (key,revision,seq,start,end) for seq,(start,end,_) in enumerate(page["cues"],1)
    ))
