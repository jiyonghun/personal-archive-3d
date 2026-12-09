"""Copy a consistent archive (including WAL changes) into a new SQLite file."""
import argparse
from contextlib import closing
from hashlib import sha256
import os
from pathlib import Path
import sqlite3
import tempfile


def copy_archive(source, destination):
    source, destination = Path(source).resolve(), Path(destination).resolve()
    if destination.exists():
        raise FileExistsError("대상 파일이 이미 있습니다.")
    with tempfile.TemporaryDirectory(dir=destination.parent) as directory:
        candidate = Path(directory) / "snapshot.sqlite3"
        with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as src, \
             closing(sqlite3.connect(candidate)) as target:
            if src.execute("PRAGMA user_version").fetchone()[0] not in range(1,14):
                raise ValueError("지원하지 않는 자료 DB입니다.")
            src.backup(target)
            target.execute("PRAGMA journal_mode=DELETE")
            if target.execute("PRAGMA integrity_check").fetchone()[0] != "ok" or target.execute("PRAGMA foreign_key_check").fetchone():
                raise ValueError("자료 DB 무결성 검사 실패")
            for digest, raw in target.execute("SELECT hash,data FROM originals"):
                if sha256(raw).hexdigest() != digest:
                    raise ValueError("원본 해시가 일치하지 않습니다.")
        candidate.chmod(0o600)
        os.link(candidate, destination)  # Publish only after verification; never replace an existing DB.


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="검증된 자료 백업 또는 빈 위치에 복원")
    parser.add_argument("source")
    parser.add_argument("destination")
    args = parser.parse_args()
    copy_archive(args.source, args.destination)
