const selectNavigation = require('./select-navigation.cjs');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');

async function main() {
  const base = process.env.ARCHIVE_TEST_URL;
  assert.equal(new URL(base).hostname, '127.0.0.1');
  const out = process.env.QA_SCREENSHOTS;
  if (out) await fs.mkdir(out, {recursive:true});
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const context = await browser.newContext({viewport:{width:1440,height:900},locale:'ko-KR',reducedMotion:'reduce'});
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [], failures = [];
  page.on('pageerror', e => errors.push(e.message));
  const snapshot = async () => (await (await context.request.get(base+'/api/library')).json()).items;
  const shot = async id => { if (out) await page.screenshot({path:path.join(out,id+'.png'),animations:'disabled'}); };
  const sleepUntilIdle = () => page.waitForFunction(() => document.querySelector('#result-count').textContent.startsWith('1개'));
  async function openLibrary() {
    // A fresh document resets the previous dialog, map and active search.
    await page.goto('about:blank');
    await page.goto(base+'/#library');
    await page.locator('body.personal-library').waitFor({state:'attached'});
    await page.locator('#library').evaluate(el=>el.scrollIntoView({behavior:'instant',block:'start'}));
  }
  async function check(name, run) {
    try { await run(); console.log(name,'PASS'); }
    catch (e) { console.error(name,e.message); failures.push(name); }
    finally { await page.unrouteAll({behavior:'wait'}); }
  }

  try {
    assert.deepEqual(await snapshot(), [], 'Use an empty QA library.');
    await openLibrary();
    await page.locator('#list-view').click();
    await page.locator('#list-panel').getByRole('heading',{name:'첫 자료를 저장해 보세요'}).waitFor();
    await page.locator('#list-panel [data-action="upload"]').click();
    await page.locator('#file-input').setInputFiles({name:'첫 파일-용량초과.bin',mimeType:'application/octet-stream',
      buffer:Buffer.alloc(20*1024*1024+1)});
    await page.locator('.job-record').getByText('처리 실패',{exact:true}).waitFor();
    await openLibrary();
    await page.locator('#list-view').click();
    await page.waitForFunction(() => document.querySelector('#jobs-count').textContent==='1');
    await check('R3 실패한 첫 파일', async () => {
      assert.deepEqual((await snapshot()).map(d=>d.status),['failed']);
      await shot('R3-failed-list');
      assert.match(await page.locator('#list-panel h3').innerText(),/처리 실패.*1건/);
      await page.locator('#list-panel').getByRole('button',{name:'실패한 작업 보기'}).click();
      assert.equal(await page.locator('[data-job-filter="failed"]').getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('.job-record').count(),1);
      await page.getByRole('button',{name:'파일 선택 후 재시도'}).waitFor();
      await shot('R3-failed-jobs');
      await selectNavigation(page,'library','[data-view=space]');
      assert.match(await page.locator('#map-hint').innerText(),/실패/);
      await page.locator('#cards').getByRole('button',{name:'실패한 작업 보기'}).click();
      assert.equal(await page.locator('[data-job-filter="failed"]').getAttribute('aria-pressed'),'true');
    });
    await check('R3 대기·진행·실패 혼합', async () => {
      const failed = (await snapshot())[0];
      for (const statuses of [['queued'],['reading','failed']]) {
        await page.route('**/api/library?since=*', route => route.fulfill({json:{seq:4,items:statuses.map((status,i)=>({
          ...failed,id:'pending-'+i,status,revision:0,title:'상태 확인 '+i
        }))}}));
        await openLibrary();
        await page.locator('#list-view').click();
        await page.locator('#list-panel').getByRole('heading',{name:'검색 준비 중인 자료함'}).waitFor();
        await page.locator('#list-panel').getByRole('button',{name:'처리 현황',exact:true}).click();
        assert.equal(await page.locator('.job-record').count(),statuses.length);
        await page.unrouteAll({behavior:'wait'});
      }
    });

    const csrf=(await (await context.request.get(base+'/api/session')).json()).csrf;
    const headers={Origin:base,'X-Archive-CSRF':csrf};
    async function memo(name,body) {
      const key=randomUUID();
      const response=await context.request.post(base+'/api/memos?'+new URLSearchParams({name,key,allow_ai:'false'}),{headers,data:body});
      assert.equal(response.status(),202);
      return key;
    }
    const term='백록진주', id=await memo('자료 검토 기록',term);
    const row=page.locator('#list-panel [data-doc="'+id+'"]');
    const note=page.locator('#note');
    for (const controlled of [false,true]) {
      await check('R1 주석 '+(controlled?'지연 응답':'일반 응답'), async () => {
        await openLibrary();
        await page.locator('#list-view').click();
        await row.waitFor();
        await page.locator('#search').fill(term);
        await page.locator('#search').press('Enter');
        await sleepUntilIdle();
        await row.click();
        await note.fill(controlled?'자료 수정 중':'자료 검토 중');
        await note.evaluate((el,range)=>el.setSelectionRange(...range),controlled?[3,5,'backward']:[7,7,'none']);
        const original = await note.elementHandle();
        const isSameEditor = () => original.evaluate(el=>el.isConnected && el===document.activeElement);
        let release;
        const hold=new Promise(resolve=>{release=resolve;});
        if (controlled) await page.route('**/api/search',async route=>{await hold;await route.continue();});
        const matches=req=>req.url()===base+'/api/search' && req.postDataJSON().query===term;
        const started=page.waitForRequest(matches);
        const finished=page.waitForResponse(res=>matches(res.request()) && res.ok());
        let selection, activeDuring;
        try {
          await memo('별도 자료 '+(controlled?'둘':'하나'),'같은 자료함에 저장한 다른 기록');
          await started;
          if (controlled) {
            activeDuring=await isSameEditor();
            selection=await note.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]);
            await shot('R1-refresh');
            await page.keyboard.insertText('검토');
          }
        } finally { release(); }
        await finished;
        await sleepUntilIdle();
        const activeAfter=await isSameEditor();
        await page.keyboard.type('123');
        const expected=controlled?'자료 검토123 중':'자료 검토 중123';
        const value=await note.inputValue();
        await shot(controlled?'R1-selected-text':'R1-typing');
        const saved=page.waitForResponse(res=>res.url().endsWith('/annotation') && res.ok());
        await page.locator('[data-action="save-note"]').click();
        await saved;
        const stored=(await snapshot()).find(d=>d.id===id).annotation;
        console.log('annotation',{controlled,activeDuring,selection,activeAfter,value,stored});
        assert.equal(value,expected);
        assert.equal(stored,expected);
        assert.equal(activeAfter,true);
        if (controlled) { assert.equal(activeDuring,true); assert.deepEqual(selection,[3,5,'backward']); }
      });
    }
    assert.equal((await snapshot()).filter(d=>d.revision).length,3);
    for (const width of [320,390,768,1024,1440]) {
      await check('R2 주제 진입 '+width, async () => {
        await page.setViewportSize({width,height:900});
        await openLibrary();
        await page.waitForFunction(()=>document.querySelector('#nav-count').textContent==='3');
        const label=page.locator('#labels .cluster-label:not(.doc-label)');
        await label.waitFor({state:'attached'});
        await page.waitForFunction(()=>!!document.querySelector('#labels .cluster-label')?.style.visibility);
        await page.locator('#space-panel').evaluate(el=>el.scrollIntoView({behavior:'instant',block:'center'}));
        const accessible=await label.evaluate(el=>{
          const r=el.getBoundingClientRect();
          return el.checkVisibility({visibilityProperty:true}) && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        });
        await shot('R2-map-'+width);
        assert.equal(accessible,true,'주제 이름표의 중앙을 지도에서 클릭할 수 있어야 합니다.');
        await label.click();
        await page.locator('#crumb').filter({hasText:'새 자료'}).waitFor();
      });
    }
    await check('R1 같은 검색의 갱신 실패 후 복구', async () => {
      await openLibrary();
      await page.locator('#list-view').click();
      await page.locator('#search').fill(term);
      await page.locator('#search').press('Enter');
      await row.click();
      await note.focus();
      await note.press('End');
      const saved=await note.inputValue();
      await page.route('**/api/search',route=>route.fulfill({status:503,json:{error:'시험용 일시 오류'}}));
      const failed=page.waitForResponse(res=>res.url()===base+'/api/search' && res.status()===503);
      await memo('새로 일치하는 메모',term);
      await failed;
      await page.getByRole('button',{name:'다시 검색'}).waitFor();
      assert.equal(await page.locator('#scope-summary').isDisabled(),true);
      assert.equal(await row.count(),0);
      assert.equal(await note.evaluate(el=>document.activeElement===el),true);
      await page.keyboard.type('456');
      assert.equal(await note.inputValue(),saved+'456');
      await page.unrouteAll({behavior:'wait'});
      await page.getByRole('button',{name:'다시 검색'}).click();
      await page.waitForFunction(()=>document.querySelector('#result-count').textContent.startsWith('2개'));
      assert.equal(await note.inputValue(),saved+'456');
    });
    await check('R3 실패한 작업 교체와 본문 검색', async () => {
      const failed=(await snapshot()).find(d=>d.status==='failed');
      await selectNavigation(page,'library','[data-view=jobs]');
      await page.locator('[data-job-filter="failed"]').click();
      const picker=page.waitForEvent('filechooser');
      await page.locator('[data-replace="'+failed.id+'"]').click();
      await (await picker).setFiles({name:'교체한 자료.txt',mimeType:'text/plain',buffer:Buffer.from('교체한 파일의 백운자갈')});
      await page.locator('[data-job-id="'+failed.id+'"]').getByText('검색 가능',{exact:true}).waitFor();
      await page.locator('#search').fill('백운자갈');
      await page.locator('#search').press('Enter');
      await page.locator('#list-view').click();
      await page.locator('#list-panel [data-doc="'+failed.id+'"]').click();
      assert.equal(await page.locator('.doc-title').innerText(),'교체한 자료.txt');
      await shot('R3-recovered');
    });
    assert.deepEqual(errors,[]);
    assert.deepEqual(failures,[]);
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
