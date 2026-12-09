// A live run explicitly opts into one request against the connected ChatGPT plan.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function main() {
  const live = process.argv.includes('--live');
  const url = process.env.ARCHIVE_TEST_URL || 'http://127.0.0.1:8080';
  const body = '학교 발표 초안을 금요일 오후 3시에 검토하기로 했다. 검토하기 전에 참고 자료 세 개를 모아 팀원에게 공유한다.';
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH, args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try {
    const page = await browser.newPage();
    let calls = 0;
    if (!live) {
      await page.route('**/api/ai/**', async route => {
        const path = new URL(route.request().url()).pathname;
        const json = {
          '/api/ai/status': {connected:true, permitted:true, model:null, csrf:'test'},
          '/api/ai/models': {models:[{slug:'test-model',name:'테스트 모델'}]},
        };
        if (path.endsWith('/summary')) {
          calls++;
          assert.deepEqual(route.request().postDataJSON(),{body, model:'test-model'});
          await route.fulfill({json:{summary:'금요일 발표 초안을 검토하고 참고 자료를 공유한다.',model:'test-model'}});
          return;
        }
        assert.ok(json[path],path);
        await route.fulfill({json:json[path]});
      });
    }
    await page.goto(live?url:new URL('?demo=1',url).href);
    await page.locator('.write-main').click();
    await page.locator('#text-title').fill('발표 준비 일정');
    await page.locator('#text-content').fill(body);
    await page.locator('#save-text').click();
    const row = page.locator('.job-record').filter({hasText:'발표 준비 일정'});
    await row.locator('[data-open-job]').click();
    await page.locator('#detail-panel [data-action="summary"]').click();
    const run = page.getByRole('button',{name:'이 메모 보내고 요약'});
    await run.waitFor({timeout:30000});
    const model = await page.locator('[data-model]').inputValue();
    const response = page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/summary'),{timeout:150000});
    await run.click();
    const res=await response;
    if (!res.ok()) throw new Error('요약 실패 HTTP '+res.status()+' · '+(await res.json()).error);
    const summary=await page.locator('#plan-summary .reading').innerText();
    assert.ok(summary.trim().length>0);
    assert.match(summary,/발표|초안/);
    assert.match(summary,/금요일|금요|금\s*오후/);
    await page.getByRole('button',{name:/메모 원문 보기/}).click();
    assert.equal(await page.locator('#modal .reading').innerText(),body);
    await page.locator('[data-action="close-modal"]').click();
    await page.locator('#detail-panel [data-action="summary"]').click();
    assert.equal(await page.locator('#plan-summary .reading').innerText(),summary);
    if (!live) assert.equal(calls,1);
    console.log(JSON.stringify({mode:live?'live':'mock',model,summary,originalVerified:true}));
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
