const selectNavigation = require('./select-navigation.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
(async () => {
 const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try {
  const page = await browser.newPage({viewport:{width:1360,height:900}});
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.goto(new URL('?demo=1',process.env.ARCHIVE_TEST_URL || 'http://127.0.0.1:8080').href);
  await page.getByRole('button',{name:'브랜드 & 디자인 공간 들어가기',exact:true}).click();
  assert.match(await page.locator('#crumb').innerText(),/브랜드/);
  await page.locator('#back').click();
  await page.locator('#search').fill('지난번 저장한 브랜드 사례 찾아줘');
  await page.locator('#search').press('Enter');
  assert.match(await page.locator('#result-count').innerText(),/^3개/);
  await page.locator('#list-view').click();
  assert.equal(await page.locator('.result-row').count(),3);
  await page.locator('.write-main').click();
  await page.locator('#text-title').fill('학교 메모');
  await page.locator('#text-content').fill('연구 첫 초안');
  await page.locator('#save-text').click();
  const memo=page.locator('.job-record').filter({hasText:'학교 메모'});
  await memo.getByText('검색 가능',{exact:true}).waitFor();
  await memo.getByText('본문 편집').click();
  await page.locator('#text-content').fill('교정된별자리');
  await page.locator('#save-text').click();
  await page.locator('#search').fill('교정된별자리');await page.locator('#search').press('Enter');
  assert.match(await page.locator('#result-count').innerText(),/^1개/);
  // Inject one transient browser read failure; a retry uses the real File on its second attempt.
  await page.evaluate(()=>{
   const read=Blob.prototype.arrayBuffer;
   let fail=true;
   Blob.prototype.arrayBuffer=async function(){
    if(this.name==='retry.md' && fail){fail=false;throw new DOMException('interrupted','NotReadableError');}
    if(this.name==='wait.md') await new Promise(resolve=>window.finishRead=resolve);
    return read.call(this);
   };
   const dt=new DataTransfer();
   for(const [name,body] of [['wait.md','# 마크다운원본'],['retry.md','복원 결과'],['slide.pdf','pdf'],['bad.md',new Uint8Array([0xff,0xfb])]])dt.items.add(new File([body],name));
   document.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
  });
  const row=name=>page.locator('.job-record').filter({hasText:name});
  await row('wait.md').getByText('본문 읽는 중',{exact:true}).waitFor();
  await row('retry.md').getByText('대기 중',{exact:true}).waitFor();
  await page.evaluate(()=>window.finishRead());
  await row('retry.md').getByText('처리 실패',{exact:true}).waitFor();await row('bad.md').getByText('처리 실패',{exact:true}).waitFor();
  await page.locator('[data-job-filter="failed"]').click();
  assert.equal(await page.locator('.job-record').count(),2);
  await row('retry.md').getByText('다시 시도',{exact:true}).click();
  await row('retry.md').getByText('검색 가능',{exact:true}).waitFor();
  assert.equal(await row('retry.md').count(),1);
  const failedId=await row('bad.md').getAttribute('data-job-id');
  const chooser=page.waitForEvent('filechooser');
  await row('bad.md').locator('[data-replace]').click();
  await (await chooser).setFiles({name:'fixed.md',mimeType:'text/markdown',buffer:Buffer.from('수정한 원본')});
  await row('fixed.md').getByText('검색 가능',{exact:true}).waitFor();
  assert.equal(await row('fixed.md').getAttribute('data-job-id'),failedId);
  await row('slide.pdf').getByText('원본 보관',{exact:true}).waitFor();
  await row('wait.md').getByText('본문 편집').click();
  await page.locator('#text-title').fill('새 파일 이름.md');
  await page.locator('#text-content').fill('# 원고교정\n- 문장 1');
  await page.locator('#save-text').click();
  await row('새 파일 이름.md').locator('[data-open-job]').click();
  await page.locator('#detail-panel .primary[data-action="original"]').click();
  assert.match(await page.locator('.reading').innerText(),/원고교정/);
  for (const [action,content] of [['download-original','# 마크다운원본'],['download-edited','# 원고교정\n- 문장 1']]) {
   const next=page.waitForEvent('download');await page.locator('[data-action="'+action+'"]').click();
   const blob=await next;assert.equal(fs.readFileSync(await blob.path(),'utf8'),content);
  }
  await page.locator('[data-action="close-modal"]').click();await page.locator('[data-action="close-detail"]').click();
  await page.setViewportSize({width:390,height:844});
  await selectNavigation(page,'library','[data-view=jobs]');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.locator('.add-main').click();await page.locator('[data-upload-tab="text"]').click();
  await page.locator('#text-content').fill('모바일 메모');await page.locator('#save-text').click();
  await row('새로운 메모').getByText('검색 가능',{exact:true}).waitFor();
  assert.equal(await page.locator('.job-record').count(),6);
  assert.deepEqual(errors,[]);
  console.log('PASS: notes/edit/search, MD drop, queued/reading/complete, failure filter, transient retry, replacement retry, binary stored, original and edited downloads, mobile.');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
