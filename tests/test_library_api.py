import tempfile
import time
import unittest
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient

from server.app import create_app
from server.archive import Archive
from server.plan import Plan
from test_plan import Provider


class LibraryApiTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.origin = 'http://127.0.0.1:8080'
        self.store = Archive(Path(tmp.name) / 'data' / 'library.sqlite3')
        plan = Plan(Path(tmp.name) / 'auth', Provider(), self.origin)
        self.client = self.enterContext(TestClient(create_app(plan,self.store),base_url=self.origin))
        self.headers = {'Origin':self.origin, 'X-Archive-CSRF':self.client.get('/api/session').json()['csrf']}

    def wait_job(self,key,status):
        for _ in range(100):
            items=self.client.get('/api/library').json()['items']
            row=next((r for r in items if r['id']==key and r['status']==status),None)
            if row:
                return row
            time.sleep(.02)
        self.fail(f'{key}: {status}')

    def test_chat_download_uses_latest_edit_and_preserves_original_bytes(self):
        key = str(uuid4())
        raw = (Path(__file__).parent/"fixtures/kakaotalk/desktop.txt").read_text().encode("utf-16")
        self.store.receive(key,"대화.txt",raw,allow_ai=False)
        self.wait_job(key,"ready")
        base = "/api/documents/"+key
        self.assertEqual(self.client.get(base+"/latest-edit").status_code,404)
        for rev in (1,2):
            body = raw.decode("utf-16").replace("붉은등대지도","버전"+str(rev+1))
            self.store.edit(key,rev,"편집 "+str(rev+1),body)
        view = self.client.get(base+"/versions/1/locations/1").json()
        self.assertTrue(view["hasEditedText"])
        latest = self.client.get(base+"/latest-edit")
        self.assertEqual(latest.content,body.encode("utf-8"))
        self.assertIn("3.txt",latest.headers["Content-Disposition"])
        self.assertEqual(self.client.get(base+"/original").content,raw)

    def test_real_worker_failure_replacement_and_download(self):
        key=str(uuid4())
        params={'key':key,'name':'잘못.md'}
        res=self.client.post('/api/imports',params=params,content=b'\xff\xfa',headers=self.headers)
        self.assertEqual(res.status_code,202)
        self.wait_job(key,'failed')
        self.assertEqual(self.client.get(f'/api/documents/{key}/original').content,b'\xff\xfa')
        res=self.client.post(f'/api/jobs/{key}/retry',params={'attempt':1,'name':'한글.md'},
                             content='복원됨'.encode(),headers=self.headers)
        self.assertEqual(res.status_code,202)
        self.assertEqual(self.wait_job(key,'ready')['attempts'],2)
        original=self.client.get(f'/api/documents/{key}/original')
        self.assertEqual(original.content,'복원됨'.encode())
        self.assertTrue(original.headers['content-disposition'].startswith('attachment;'))
        self.assertEqual(self.client.post('/api/search',json={'query':'복원'},headers=self.headers).json()['ids'],[key])

    def test_failed_input_without_payload_and_mutation_guards(self):
        key=str(uuid4())
        res=self.client.post('/api/imports/oversize',params={'key':key,'name':'큰.pdf','size':21000000},headers=self.headers)
        self.assertEqual(res.status_code,202)
        self.assertEqual(self.wait_job(key,'failed')['reason'],'size')
        self.assertEqual(self.client.get(f'/api/documents/{key}/original').status_code,404)
        bad={'Origin':'https://other.invalid','X-Archive-CSRF':self.headers['X-Archive-CSRF']}
        self.assertEqual(self.client.patch(f'/api/documents/{key}',json={},headers=bad).status_code,403)
        self.assertEqual(self.client.put(f'/api/documents/{key}/annotation',json={},headers=bad).status_code,403)

    def test_delete_one_document_with_shared_original_and_confirmed_revision(self):
        raw = '서로 공유하는 원본'.encode()
        first, second = str(uuid4()), str(uuid4())
        for key in (first, second):
            response = self.client.post('/api/imports', params={'key': key, 'name': '회의.md'},
                                        content=raw, headers=self.headers)
            self.assertEqual(response.status_code, 202)
            self.wait_job(key, 'ready')
        self.store.edit(first, 1, '최종 회의.md', '고유편집문')
        self.store.annotate(first, 0, '고유주석')
        self.assertEqual(self.store.search('고유주석'), [first])
        seq = self.store.snapshot()['seq']
        url = '/api/documents/' + first
        self.assertEqual(self.client.delete(url, params={'revision': 2}).status_code, 403)
        self.assertEqual(self.client.delete(url, params={'revision': 1}, headers=self.headers).status_code, 409)
        self.assertEqual(self.client.get(url + '/versions/2/content').json()['body'], '고유편집문')

        response = self.client.delete(url, params={'revision': 2}, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.text)
        for path in ('', '/original', '/versions/1/content', '/versions/2/content'):
            self.assertEqual(self.client.get(url + path).status_code, 404)
        self.assertEqual(self.client.delete(url, headers=self.headers).status_code, 404)
        replay = self.client.post('/api/imports', params={'key': first, 'name': '회의.md'},
                                  content=raw, headers=self.headers)
        self.assertEqual(replay.status_code, 410)
        snapshot = self.client.get('/api/library', params={'since': seq}).json()
        self.assertEqual([item['id'] for item in snapshot['items']], [second])
        self.assertEqual(self.store.search('고유편집문'), [])
        self.assertEqual(self.store.search('고유주석'), [])
        self.assertEqual(self.client.get(f'/api/documents/{second}/original').content, raw)
        self.assertEqual(self.client.delete(f'/api/documents/{second}', headers=self.headers).status_code, 200)
        with self.store.connection() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM originals').fetchone()[0], 0)
            self.assertEqual(db.execute('SELECT count(*) FROM search_index').fetchone()[0], 0)
            self.assertEqual(db.execute('PRAGMA foreign_key_check').fetchall(), [])
