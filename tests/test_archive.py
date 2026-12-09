from pathlib import Path
import sqlite3
import tempfile
import unittest
from uuid import uuid4

from server.archive import Archive, ArchiveError


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "archive.sqlite3"
        self.store = Archive(self.path)

    def put(self, name, raw, memo=False):
        key = str(uuid4())
        self.store.receive(key, name, raw, memo=memo)
        self.store.process_one()
        return key

    def test_restore_exact_bytes_versions_annotations_and_search(self):
        raw = '첫 번째 원문\r\n둘째 줄'.encode('utf-16')
        key = self.put('노트.md', raw)
        self.store.edit(key, 1, '교정본.md', '고친 문장')
        self.store.annotate(key, 0, '기말발표')
        db = Archive(self.path)
        self.assertEqual(db.original(key)['data'], raw)
        self.assertEqual(db.version(key, 1)['body'], raw.decode('utf-16'))
        self.assertEqual(db.version(key, 2)['body'], '고친 문장')
        self.assertEqual(db.search('지난번 저장한 기말발표 찾아줘'), [key])
        self.assertEqual(db.search('첫 번째'), [])
        with self.assertRaises(ArchiveError):
            db.edit(key, 1, '다른 탭', '낡은 버전')

    def test_empty_file_and_same_filename_keep_distinct_originals(self):
        blank = self.put('학교.txt', b'')
        full = self.put('학교.txt', '강의 노트'.encode())
        self.assertEqual(self.store.version(blank, 1)['body'], '')
        self.assertEqual(self.store.original(blank)['data'], b'')
        self.assertEqual(self.store.search('강의'), [full])
        self.assertEqual(set(self.store.search('학교')), {blank, full})
        with self.assertRaises(ArchiveError):
            self.store.receive(str(uuid4()), '새 메모', b'  ', memo=True)
        self.assertEqual(len(self.store.snapshot()['items']), 2)

    def test_failed_accept_and_interrupted_completion_are_atomic(self):
        key = str(uuid4())
        with self.store.connection(True) as db:
            db.execute("""CREATE TRIGGER reject_job BEFORE INSERT ON jobs
                          BEGIN SELECT RAISE(ABORT,'write failed'); END""")
        with self.assertRaises(sqlite3.IntegrityError):
            self.store.receive(key, '발표.md', b'body')
        with self.store.connection(True) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM originals').fetchone()[0], 0)
            db.execute('DROP TRIGGER reject_job')
            db.execute("""CREATE TRIGGER reject_version BEFORE INSERT ON versions
                          BEGIN SELECT RAISE(ABORT,'write interrupted'); END""")
        self.store.receive(key, '발표.md', b'body')
        with self.assertRaises(sqlite3.IntegrityError):
            self.store.process_one()
        self.assertEqual(self.store.search('body'), [])
        self.assertEqual(self.store.current(key)['revision'], 0)
        with self.store.connection(True) as db:
            db.execute('DROP TRIGGER reject_version')
        restored = Archive(self.path)
        restored.recover()
        self.assertTrue(restored.process_one())
        self.assertFalse(restored.process_one())
        self.assertEqual(restored.search('body'), [key])
        self.assertEqual(restored.current(key)['revision'], 1)

    def test_retry_replay_and_stale_attempt(self):
        key = self.put('잘못.md', b'\xff')
        self.assertEqual(self.store.snapshot()['items'][0]['status'], 'failed')
        self.store.receive(key, '교체.md', b'fixed', expected=1)
        self.store.receive(key, '교체.md', b'fixed', expected=1)
        self.store.process_one()
        self.assertEqual(self.store.snapshot()['items'][0]['attempts'], 2)
        with self.assertRaises(ArchiveError):
            self.store.receive(key, '다른.md', b'other', expected=1)

    def test_replay_initial_upload_and_restart_processing(self):
        key = str(uuid4())
        self.store.receive(key, 'raw.pdf', b'\x00raw')
        self.store.receive(key, 'raw.pdf', b'\x00raw')
        with self.store.connection(True) as db:
            db.execute("UPDATE jobs SET status='reading' WHERE id=?", (key,))
        self.store.recover()
        self.assertTrue(Archive(self.path).process_one())
        self.assertEqual(self.store.snapshot()['items'][0]['status'], 'stored')
        self.assertEqual(self.store.original(key)['data'], b'\x00raw')

    def test_summary_version_cache_and_search_after_restart(self):
        key = self.put('메모', '일정 정리'.encode(), memo=True)
        calls = []
        def summarize(body, model):
            calls.append(body)
            return dict(summary='다음 발표 준비', model=model)
        result = self.store.summarize(key, 1, 'test', summarize)
        db = Archive(self.path)
        self.assertEqual(db.summarize(key, 1, 'test', summarize), result)
        self.assertEqual(db.search('발표'), [key])
        self.assertEqual(len(calls), 1)
        db.edit(key, 1, '수정', '다른 일정')
        self.assertEqual(db.search('발표'), [])
        self.assertIsNone(db.version(key, 2)['planSummary'])
        self.assertEqual(db.version(key, 1)['planSummary']['summary'], result['summary'])

    def test_verified_backup_restore_without_auth_or_overwrite(self):
        from server.backup import copy_archive
        from server.archive import LIMIT
        key = self.put('경계.bin', b'\xff' * LIMIT)
        with self.assertRaises(ArchiveError):
            self.store.receive(str(uuid4()), '초과.bin', b'\x00'*(LIMIT+1))
        note = self.put('메모', '원문'.encode(), memo=True)
        self.store.edit(note,1,'이름','편집')
        self.store.annotate(note,0,'고정 주석')
        self.store.summarize(note,2,'test',lambda *_: dict(summary='저장된 요약',model='test'))
        snap = self.path.with_name('backup.sqlite3')
        restored = self.path.with_name('restored.sqlite3')
        copy_archive(self.path,snap)
        copy_archive(snap,restored)
        recovered = Archive(restored)
        self.assertEqual(recovered.snapshot(), self.store.snapshot())
        self.assertEqual(recovered.original(key), self.store.original(key))
        self.assertEqual(recovered.search('저장된 요약'),[note])
        with self.assertRaises(FileExistsError):
            copy_archive(snap,restored)

    def test_late_summary_belongs_to_previous_revision(self):
        key = self.put('메모', b'v1', memo=True)
        def edit_during_request(body,model):
            self.store.edit(key,1,'메모','v2')
            return dict(summary='옛 요약',model=model)
        with self.assertRaises(ArchiveError):
            self.store.summarize(key,1,'model',edit_during_request)
        self.assertIsNone(self.store.version(key,2)['planSummary'])
        self.assertEqual(self.store.version(key,1)['planSummary']['summary'],'옛 요약')
        self.assertEqual(self.store.search('옛 요약'),[])

    def test_same_bytes_different_inputs_and_korean_search(self):
        first = self.put('표본.md','각주가 있는 원본'.encode())
        second = self.put('다른 자료.md','각주가 있는 원본'.encode())
        self.assertEqual(set(self.store.search('각')), {first,second})
        self.assertEqual(self.store.search('결과없음'),[])
        with self.store.connection(True) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM originals').fetchone()[0],1)

    def test_oversize_history_persists_without_original_then_accepts_replacement(self):
        key = str(uuid4())
        self.store.reject_size(key, '큰 파일.pdf', 21*1024*1024)
        db = Archive(self.path)
        self.assertEqual(db.snapshot()['items'][0]['reason'],'size')
        with self.assertRaises(ArchiveError):
            db.original(key)
        db.receive(key,'작은 파일.md',b'valid',expected=1)
        db.process_one()
        row = db.snapshot()['items'][0]
        self.assertEqual((row['id'],row['attempts'],row['status']),(key,2,'ready'))
