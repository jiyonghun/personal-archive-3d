const selectNavigation = require('./select-navigation.cjs');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');

async function main() {
  const verify=process.argv[2]==='--verify';
  if ((!verify && process.argv[2]!=='--live') || (verify && !process.argv[3])) throw new Error('--live 또는 --verify <검증용 자료 ID>');
  const url=process.env.ARCHIVE_TEST_URL||'http://127.0.0.1:8080';
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try {
    const p=await browser.newPage({viewport:{width:1440,height:980}});
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(15000);
    const tag='M2 확인 '+randomUUID().slice(0,8);
    const name=tag+' 공병 회수.md';
    const body='브랜드 포장 사례 연구\n\n성수 매장은 유리 공병 네 개를 반납하면 음료 한 잔을 제공합니다.';
    await p.goto(url);
    if(verify){
      const id=process.argv[3], question='음료 한 잔을 받으려면 공병이 몇 개 필요한가요?';
      let posts=0;p.on('request',r=>{if(r.method()==='POST' && r.url().endsWith('/analyses'))posts++;});
      const lib=await (await p.request.get(url+'/api/library')).json();
      const doc=lib.items.find(d=>d.id===id);
      assert.equal(doc.pin,'school');assert.equal(doc.revision,2);
      const history=await (await p.request.get(url+'/api/analyses')).json();
      let requestId;
      for(const item of history.items.filter(h=>h.question===question)){
        const data=await (await p.request.get(url+'/api/analyses/'+item.id)).json();
        if(data.result?.claims.some(c=>c.doc===id && c.revision===1)){requestId=item.id;break;}
      }
      assert.ok(requestId);
      await p.setViewportSize({width:390,height:844});
      await selectNavigation(p,'library','[data-view=library]');
      await p.locator('#scope-summary').click();
      await p.locator('[data-history="'+requestId+'"]').click();
      await p.locator('[data-evidence]').first().click();
      const quote=await p.locator('#evidence-mark').innerText();
      assert.ok(quote.trim() && body.includes(quote));assert.deepEqual(errors,[]);assert.equal(posts,0);
      console.log('재시작 후 주제 고정, 버전 2, 기존 답변의 버전 1 인용 확인. 신규 질문 요청 0회.');
      return;
    }
    await p.locator('.add-main').click();
    await p.locator('#upload-ai').check();
    await p.locator('#file-input').setInputFiles({name,mimeType:'text/markdown',buffer:Buffer.from(body)});
    const row=p.locator('.job-record').filter({hasText:name});
    await row.locator('[data-open-job]').click();
    await p.locator('[data-grounded]').waitFor({timeout:160000});
    const id=await row.getAttribute('data-job-id');
    await p.locator('[data-grounded]').click();
    const close=()=>p.locator('[data-action="close-modal"]').click();
    await p.locator('[data-evidence]').first().click();
    assert.ok(body.includes(await p.locator('#evidence-mark').innerText()));
    await close();
    await p.locator('[data-pin]').selectOption('school');
    await p.waitForFunction(()=>document.querySelector('[data-pin] option:checked')?.defaultSelected);
    await row.locator('[data-open-job]').click();
    await p.locator('#search').fill(tag);
    await p.locator('#search').press('Enter');
    await p.waitForFunction(()=>document.querySelector('#result-count').textContent.startsWith('1개'));
    await p.setViewportSize({width:390,height:844});
    await p.locator('#scope-summary').click();
    await p.locator('#scope-question').fill('음료 한 잔을 받으려면 공병이 몇 개 필요한가요?');
    await p.locator('#send-question').click();
    await p.locator('[data-evidence]').first().waitFor({timeout:160000});
    assert.match(await p.locator('.answer-text').innerText(),/네|4|넷/);
    const question='음료 한 잔을 받으려면';
    await p.locator('[data-evidence]').first().click();
    const quote=await p.locator('#evidence-mark').innerText();
    assert.ok(quote.trim() && body.includes(quote));
    await close();
    await p.setViewportSize({width:1440,height:980});
    await p.locator('#list-view').click();
    await p.locator('#list-panel [data-doc="'+id+'"]').click();
    const off=p.waitForResponse(r=>r.url().endsWith('/ai-policy') && r.ok());
    await p.locator('[data-permission]').click();await off;
    await p.locator('[data-edit-doc="'+id+'"]').last().click();
    await p.locator('#text-content').fill('둘째 버전에서는 다른 자료를 검토합니다.');
    await p.locator('#save-text').click();
    await p.waitForFunction(()=>!document.querySelector('#modal').open);
    await p.reload();
    await selectNavigation(p,'library','[data-view=library]');
    await p.locator('#scope-summary').click();
    await p.locator('[data-history]').filter({hasText:question}).first().click();
    await p.locator('[data-evidence]').first().click();
    assert.equal(await p.locator('#evidence-mark').innerText(),quote);
    assert.match(await p.locator('.modal-head p').innerText(),/버전 1/);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({tag,id,verified:'구독 분류, 요약, 질문, 모바일, 버전 1 인용, 주제 고정'}));
  } finally {await browser.close();}
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
