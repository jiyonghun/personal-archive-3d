const selectNavigation = require('./select-navigation.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {chromium} = require('playwright');

// Use a fresh isolated Compose project. This suite adds files and tests retry states.
async function main() {
  const base = process.env.ARCHIVE_TEST_URL;
  assert.ok(base && new URL(base).hostname === '127.0.0.1', 'Set ARCHIVE_TEST_URL to an empty local Docker library.');
  const out = process.env.QA_SCREENSHOTS;
  if (out) await fs.mkdir(out, {recursive:true});
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const context = await browser.newContext({locale:'ko-KR', viewport:{width:1440,height:960}, reducedMotion:'reduce'});
  let p;
  const results = [];
  const errors = [];
  const snapshot = async () => (await (await context.request.get(base+'/api/library')).json()).items;
  async function go() {
    if(p) await p.close();
    p=await context.newPage();
    p.setDefaultTimeout(10000);
    p.on('pageerror', error => errors.push(error.message));
    const loaded=p.waitForResponse(r=>r.ok() && new URL(r.url()).pathname==='/api/library');
    await p.goto(base+'/#library');
    const {items}=await (await loaded).json();
    await p.waitForFunction(count=>{
      const heading=document.querySelector('#cards-heading')?.textContent;
      return document.querySelector('#result-count')?.textContent===count+'개 자료' &&
        heading && heading!=='자료함 연결 중' && heading!=='다시 꺼내볼 자료';
    },items.filter(item=>item.revision>0).length);
    await p.locator('#library').evaluate(el=>el.scrollIntoView({behavior:'instant',block:'start'}));
  }
  const shot = async id => { if(out) await p.screenshot({path:path.join(out,id+'.png'),animations:'disabled'}); };
  const close = () => p.locator('[data-action="close-modal"]').click();
  const search = async term => {
    await p.locator('#search').fill(term);
    const response = p.waitForResponse(r => r.url() === base+'/api/search' && r.request().postDataJSON().query === term);
    await p.locator('#search').press('Enter');
    await response;
    await p.locator('#list-view').click();
  };
  async function test(id, check) {
    try { await go(); await check(); results.push({id,pass:true}); }
    catch(error) { results.push({id,pass:false,error:error.message}); }
    finally { await p.unrouteAll({behavior:'wait'}); }
    console.log(id, results.at(-1).pass ? 'PASS' : results.at(-1).error);
  }
  try {
    assert.deepEqual(await snapshot(), [], 'QA requires an empty archive.');
    await test('F08', async () => {
      await p.locator('#detail-panel').waitFor({state:'hidden'});
      assert.equal(await p.locator('#cards-heading').innerText(),'첫 자료를 저장해 보세요');
      await shot('F08-empty');
      assert.match(await p.locator('#map-hint').innerText(),/첫|파일을 넣/);
      await p.locator('#list-view').click();
      await p.locator('#list-panel [data-action="upload"]').click();
      await p.locator('#file-input').waitFor({state:'attached'});
    });
    const session = await (await context.request.get(base+'/api/session')).json();
    const headers = {'Origin':base,'X-Archive-CSRF':session.csrf};
    async function add(name,data,memo=false) {
      const key = randomUUID();
      const params = new URLSearchParams({name,key,allow_ai:'false'});
      const res = await context.request.post(base+'/api/'+(memo?'memos':'imports')+'?'+params,{headers,data});
      assert.equal(res.status(),202);
      return key;
    }
    const body='메모 본문은 종이별자리입니다.';
    const note='별도로 저장한 자료 주석입니다.';
    const memo = await add('내가 작성한 메모',body,true);
    const pdf = await add('현장 자료.pdf',await fs.readFile(path.join(__dirname,'fixtures/m3/field-notes.pdf')));
    const chat = await add('표기 검증 대화.txt','다국어 님과 카카오톡 대화\n--------------- 2026년 11월 27일 금요일 ---------------\n[서윤] [오전 9:10] Straße Cafe\u0301 \u1112\u1161\u11AB\u1100\u1173\u11AF');
    for(let i=1;i<=19;i++) await add('자료 조사 기록 '+i,'자료함 검증을 위한 기록 '+i,true);
    await p.waitForFunction(async()=> (await (await fetch('/api/library')).json()).items.filter(j=>j.status==='ready').length===22,null,{timeout:35000});

    await test('F02', async () => {
      await search('청자빛진열대');
      await p.locator('#list-panel [data-doc="'+pdf+'"]').waitFor();
      const unknown='존재하지않는QA백호';
      await p.route('**/api/search',r=>r.fulfill({status:503,json:{error:'검색 저장소에 연결할 수 없습니다.'}}));
      await search(unknown);
      await shot('F02-search-error');
      assert.equal(await p.locator('#list-panel .result-row').count(),0);
      assert.match(await p.locator('#result-count').innerText(),/실패/);
      assert.equal(await p.locator('#scope-summary').isDisabled(),true);
      await p.locator('#space-view').click();
      assert.equal(await p.locator('#cards [data-doc]').count(),0);
      await p.unroute('**/api/search');
      await p.getByRole('button',{name:'다시 검색',exact:true}).click();
      await p.waitForFunction(()=>document.querySelector('#result-count').textContent.startsWith('0개'));
      await p.locator('#list-view').click();
      await shot('F02-retry-empty');
      assert.equal(await p.locator('#list-panel [data-action="reset"]').isVisible(),true);
      // A late failure for the old query must not replace a newer successful result.
      let release;
      const hold = new Promise(resolve=>{release=resolve;});
      await p.route('**/api/search',async r=>{
        if(r.request().postDataJSON().query==='오래된요청') {
          await hold;
          await r.fulfill({status:503,json:{error:'늦은 응답'}});
        } else await r.continue();
      });
      await p.locator('#search').fill('오래된요청');
      const started=p.waitForRequest(r=>r.url()===base+'/api/search');
      await p.locator('#search').press('Enter'); await started;
      try { await search('청자빛진열대'); } finally { release(); }
      await p.unrouteAll({behavior:'wait'});
      assert.match(await p.locator('#result-count').innerText(),/^1개/);
      assert.equal(await p.locator('#list-panel [data-doc="'+pdf+'"]').isVisible(),true);
    });
    await test('F01', async () => {
      await search('종이별자리'); await p.locator('#list-panel [data-doc="'+memo+'"]').click();
      await p.locator('#note').fill(note);
      const saved=p.waitForResponse(r=>r.url().endsWith('/annotation') && r.ok());
      await p.locator('[data-action="save-note"]').click(); await saved;
      await selectNavigation(p,'settings','[data-action=settings]');
      const button=p.locator('[data-action="export-notes"]'); await button.scrollIntoViewIfNeeded();
      await shot('F01-annotation');
      const pending=p.waitForEvent('download'); await button.click();
      const json=JSON.parse(await fs.readFile(await (await pending).path(),'utf8'));
      assert.deepEqual(json,{[memo]:note});
      assert.match(await button.locator('..').innerText(),/자료 주석 내보내기/);
    });
    await test('F06', async () => {
      await selectNavigation(p,'topics','[data-group]');
      await p.locator('#space-panel').evaluate(el=>el.scrollIntoView({behavior:'instant',block:'center'}));
      const labels=p.locator('.doc-label:visible');
      await labels.first().waitFor();
      async function geometry() {
        return labels.evaluateAll(els=>{
          const boxes=els.map(e=>({e,b:e.getBoundingClientRect()}));
          const overlap=boxes.filter(({e,b})=>boxes.some(o=>o.e!==e && o.b.left<b.right && b.left<o.b.right && o.b.top<b.bottom && b.top<o.b.bottom));
          const blocked=boxes.filter(({e,b})=>document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)?.closest('button')!==e);
          return {visible:boxes.length,overlap:overlap.length,blocked:blocked.length};
        });
      }
      await p.waitForTimeout(250);
      await shot('F06-map');
      for(const size of ['initial','#zoom-in','#zoom-out']){
        if(size!=='initial') { await p.locator(size).click(); await p.waitForTimeout(180); }
        const g=await geometry();console.log('map',size,g);
        assert.ok(g.visible>0);assert.equal(g.overlap,0);assert.equal(g.blocked,0);
      }
      const first=labels.first(),title=await first.textContent();
      await first.click();assert.equal(await p.locator('.doc-title').innerText(),title);
      await p.locator('#map-overflow').click();
      assert.equal(await p.locator('#list-panel .result-row').count(),22);
      const last=p.locator('#list-panel .result-row').last();
      const name=await last.locator('h3').innerText();
      await last.focus(); await p.keyboard.press('Enter');
      assert.equal(await p.locator('.doc-title').innerText(),name);
    });
    await test('F07', async () => {
      await p.setViewportSize({width:390,height:844});
      const settings=()=>selectNavigation(p,'settings','[data-action=settings]');
      await settings();
      await p.getByRole('dialog',{name:'공간 설정'}).waitFor();
      assert.equal(await p.locator('#modal a[href*="demo=1"]').count(),0);
      await p.goto(base+'/?demo=1#library');
      await settings();await shot('F07-mobile-demo');
      const personal=p.getByRole('link',{name:'내 자료함으로'});
      await personal.click();assert.equal(p.url(),base+'/#library');
    });
    await test('F03', async () => {
      const marks=[];
      for(const [term,original,id] of [['STRASSE','Straße','fold'],['Café','Cafe\u0301','accent'],['한글','\u1112\u1161\u11AB\u1100\u1173\u11AF','hangul']]){
        await search(term); await p.locator('#list-panel [data-loc-doc="'+chat+'"]').first().click();
        await p.locator('.chat-context').waitFor();
        const text=await p.locator('[data-current] p').textContent();
        assert.ok(text.includes(original));await shot('F03-'+id);
        marks.push(await p.locator('[data-current] mark').allTextContents());
        await close();
      }
      assert.deepEqual(marks,[['Straße'],['Cafe\u0301'],['\u1112\u1161\u11AB\u1100\u1173\u11AF']]);
    });
    await test('F09', async () => {
      await search('자료');await p.locator('#list-panel [data-doc="'+pdf+'"]').click();
      const summary=p.locator('#detail-panel [data-action="summary"]');
      await summary.click();await shot('F09-one-disabled');
      assert.match(await p.locator('#dialog-title').innerText(),/이 자료/);
      assert.match(await p.locator('#modal').innerText(),/현장 자료.pdf/);
      assert.doesNotMatch(await p.locator('#modal').innerText(),/앞의 6건|검색·필터/);
      assert.equal(await p.locator('#send-question').isDisabled(),true);await close();
      await p.locator('[data-permission="'+pdf+'"]').click();
      await p.locator('[data-permission="'+pdf+'"][aria-pressed="true"]').waitFor();
      await summary.click();await shot('F09-one-allowed');
      const post=p.waitForRequest(r=>r.method()==='POST' && r.url().endsWith('/analyses'));
      await p.locator('#send-question').click();
      assert.deepEqual((await post).postDataJSON().scope,[{id:pdf,revision:1}]);
      await close();await p.locator('#scope-summary').click();
      assert.match(await p.locator('#modal').innerText(),/앞의 6건/);
      await shot('F09-space');
    });
    await test('F04', async () => {
      const outcomes=[];
      const login=await context.request.post(base+'/api/ai/login',{headers});
      const state=new URL((await login.json()).url).searchParams.get('state');
      for(const [suffix,params] of [['expired',''],['denied','?'+new URLSearchParams({state,error:'access_denied'})]]){
        const res=await p.goto(base+'/auth/callback'+params);assert.equal(res.status(),400);
        await shot('F04-'+suffix);
        outcomes.push([await p.title(),await p.locator('html').getAttribute('lang'),await p.locator('h1').count()]);
        const retry=p.getByRole('link',{name:'다시 연결하기'});
        await retry.focus();await p.keyboard.press('Enter');await p.waitForURL(base+'/connect.html');
      }
      assert.ok(outcomes.every(([title,lang,h1])=>title.includes('연결') && lang==='ko' && h1===1),JSON.stringify(outcomes));
    });
    await test('F05', async () => {
      await p.locator('.add-main').click();
      const picker=await p.locator('#dropzone').innerText();await shot('F05-picker');
      const limit=20*1024*1024;
      for(const delta of [-1,0,1]){
        const name='크기 '+(limit+delta)+'.bin';
        if(delta!==-1)await p.locator('.add-main').click();
        await p.locator('#file-input').setInputFiles({name,mimeType:'application/octet-stream',buffer:Buffer.alloc(limit+delta)});
        const row=p.locator('.job-record').filter({has:p.getByText(name,{exact:true})});
        await row.getByText(delta>0?'처리 실패':'원본 보관',{exact:true}).waitFor({timeout:30000});
      }
      await p.locator('[data-job-filter="failed"]').click();
      await shot('F05-limit');
      const rows=(await snapshot()).filter(j=>j.title.startsWith('크기 ')).sort((a,b)=>a.title.localeCompare(b.title));
      assert.deepEqual(rows.map(j=>j.status),['stored','stored','failed']);
      assert.match(picker,/20 MiB/);assert.match(rows[2].error,/20 MiB/);
    });
    assert.deepEqual(errors,[]);
    assert.deepEqual(results.filter(x=>!x.pass).map(x=>x.id),[]);
  } finally {await browser.close();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
