"""Verify the live synthetic fixtures in an isolated, credential-free container.

Pipe a consistent SQLite backup into stdin. No database or image content is printed.
"""
from hashlib import sha256
from pathlib import Path
import shutil
import sys
import tempfile

from server.archive import Archive


def verify(path):
    archive = Archive(path)
    cases = [("BLUEGLASS-27", "screen.png", 1), ("LUNAR-84", "scan.pdf", 2)]
    for term, name, page in cases:
        raw = (Path(__file__).parent / "fixtures" / "vision" / name).read_bytes()
        result = archive.search_results(term)
        digest = sha256(raw).hexdigest()
        ids = [key for key in result["ids"] if archive.original(key)["hash"] == digest]
        assert ids, term
        for key in ids:
            hit = result["locations"][key][0]
            assert hit["seq"] == page
            view = archive.location(key, hit["revision"], page)
            assert term in view["visual"]["transcription"]
            assert archive.original(key)["data"] == raw
            if page == 2:
                assert archive.page_image(key, hit["revision"], page).startswith(b'\x89PNG')
            print(term, hit["label"], "오프라인 검색·원본 열람 통과")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp) / "offline.sqlite3"
        with path.open("wb") as target:
            shutil.copyfileobj(sys.stdin.buffer, target)
        verify(path)
