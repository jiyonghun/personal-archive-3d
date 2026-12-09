const selectNavigation = require('./select-navigation.cjs');
// Run against a fresh Docker container using tests/qa_quiz_app.py.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');

async function main(){
  const base=process.env.ARCHIVE_TEST_URL, out=process.env.QA_SCREENSHOTS;
  assert.equal(new URL(base).hostname,'127.0.0.1');
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const context=await browser.newContext({locale:'ko-KR',viewport:{width:1440,height:960},reducedMotion:'reduce'});
  const p=await context.newPage(), errors=[];
  p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));
  const el=selector=>p.locator(selector);
  const modal=el('#modal');
  const shot=async name=>{if(out)await modal.screenshot({path:path.join(out,name+'.png'),animations:'disabled'});};
  const close=()=>el('[data-action=close-modal]').click();
  const home=async()=>{await selectNavigation(p,'library','[data-action=quizzes]');await el('#quiz-setup').waitFor();};
  const get=async route=>{const res=await context.request.get(base+'/api/'+route);assert.ok(res.ok());return res.json();};
  const next=(route,method='POST')=>p.waitForResponse(r=>r.url()===base+'/api/'+route && r.request().method()===method);
  const mixed=['choice','short','essay'];
  try{
    if(out)await fs.mkdir(out,{recursive:true});
    assert.deepEqual((await get('library')).items,[],'Use a fresh QA archive');
    await p.goto(base);await el('body.personal-library').waitFor();
    await el('.add-main').click();
    await el('#upload-ai').uncheck();await el('#upload-visual').uncheck();
    const files=[['quiz/field-study.pdf','자료 마스터 실습 - 현장조사.pdf','application/pdf'],
      ['quiz/field-chat.txt','자료 마스터 실습 - 현장조사 대화.txt','text/plain'],
      ['taste/01-sand.png','01-sand.png','image/png'],['taste/02-nocturne.jpg','02-nocturne.jpg','image/jpeg'],
      ['taste/03-coral.webp','03-coral.webp','image/webp']];
    const inputs=await Promise.all(files.map(async ([file,name,mimeType])=>({name,mimeType,
      buffer:await fs.readFile(path.join(__dirname,'fixtures',file))})));
    await el('#file-input').setInputFiles(inputs);
    const deadline=Date.now()+30000;
    while((await get('library')).items.filter(d=>d.revision).length<5){
      assert.ok(Date.now()<deadline,'Five test imports must finish');
      await p.waitForTimeout(150);
    }
    const docs=(await get('library')).items.filter(d=>d.filename.startsWith('자료 마스터'));
    assert.equal(docs.length,2);await home();
    for(const doc of docs)await el('[name=doc][value="'+doc.id+'"]').check();
    for(const kind of mixed)await el('[name=kind][value="'+kind+'"]').check();
    await el('[name=consent]').check();assert.match(await el('#quiz-counts').innerText(),/4개.*3개.*3개/);
    const accepted=next('quizzes');await el('#quiz-create').click();const created=await accepted;
    const {id}=await created.json();const scope=created.request().postDataJSON().scope;
    await el('#quiz-regenerate').waitFor();assert.ok(await el('#quiz-regenerate').isDisabled());
    assert.match(await el('#quiz-status').innerText(),/7번.*인용 줄 번호/);
    await shot('01-failed');
    const before=await get('quizzes/'+id);
    assert.deepEqual(before.scope.map(x=>({id:x.id,revision:x.revision})),scope);
    assert.deepEqual(before.counts,{choice:4,short:3,essay:3});
    await close();await p.reload();await home();await el('[data-quiz="'+id+'"]').click();
    await el('#quiz-retry-consent').check();await shot('01-consent');
    const retried=next('quizzes/'+id+'/regenerate');await el('#quiz-regenerate').click();
    assert.equal((await retried).status(),202);await el('#quiz-take').waitFor();
    for(const [kind,n] of Object.entries(before.counts))assert.equal(await el('[data-kind="'+kind+'"]').count(),n);
    assert.equal((await get('quizzes')).items.length,1);await shot('01-recovered');
    console.log('QA-01 PASS · same ID, revisions and 4/3/3 after reload and explicit regeneration');

    const answer=el('[data-kind=short] input').first(), essay=el('[data-kind=essay] textarea').first();
    await answer.fill('제출 전 답안');await essay.fill('현장 보고서는 원문의 사실과 근거를 함께 기록합니다.');
    const submitPath='quizzes/'+id+'/attempts/1/submit';let posts=0;
    p.on('request',r=>{if(r.url()===base+'/api/'+submitPath && r.method()==='POST')posts++;});
    await el('#quiz-submit').click();
    const consent=el('[name=grade-consent]');
    assert.equal(posts,0);assert.ok(await consent.evaluate(e=>document.activeElement===e));
    assert.ok(await el('#quiz-consent-error').isVisible());await shot('05-inline-consent');
    console.log('QA-05 PASS · no POST, visible dialog alert and checkbox focus');
    await consent.check();
    const endpoint=base+'/api/'+submitPath;
    await p.route(endpoint,r=>r.fulfill({status:503,json:{error:'시험용 응답 지연 오류'}}),{times:1});
    await el('#quiz-submit').click();await el('#quiz-message').filter({hasText:'시험용'}).waitFor();
    assert.equal(await answer.inputValue(),'제출 전 답안');assert.ok(await answer.isEditable());
    let release,arrived;const hold=new Promise(ok=>release=ok),seen=new Promise(ok=>arrived=ok);
    await p.route(endpoint,async r=>{arrived();await hold;await r.continue();},{times:1});
    await el('#quiz-submit').click();await seen;assert.equal(await answer.isEditable(),false);
    assert.equal(await essay.isEditable(),false);assert.ok(await consent.isDisabled());assert.ok(await el('#quiz-submit').isDisabled());
    await shot('04-pending');release();await el('[data-result]').first().waitFor();
    const graded=await get('quizzes/'+id);
    const short=graded.questions.find(q=>q.type==='short');
    assert.equal(short.given,'제출 전 답안');assert.equal(graded.score,1);
    await el('[data-result="'+short.id+'"]').scrollIntoViewIfNeeded();await shot('04-stored');
    for(const doc of docs){
      const q=graded.questions.find(q=>q.source.doc===doc.id);await el('[data-proof="'+q.id+'"]').click();
      assert.equal(await el('#source-label').innerText(),q.source.label);
      assert.equal(await el('[data-current] mark').first().textContent(),q.source.quote);
      await el('#source-back').click();
    }
    console.log('QA-04 PASS · failed submit preserves draft; pending controls locked; saved short answer and two sources verified');
    await close();

    const tab=await context.newPage();await tab.goto(base);await tab.locator('.write-main').click();
    await tab.locator('#text-title').fill('버전 검증');await tab.locator('#text-content').fill('보라색 바다');await tab.locator('#save-text').click();
    const job=tab.locator('.job-record').filter({hasText:'버전 검증'});await job.locator('[data-edit-doc]').waitFor();
    const memo=await job.getAttribute('data-job-id');await home();
    await el('[name=doc][value="'+memo+'"]').check();await el('[name=doc][value="'+docs[0].id+'"]').check();
    await el('[name=kind][value=short]').check();await el('[name=total][value="20"]').check();await el('[name=consent]').check();
    await job.locator('[data-edit-doc]').click();await tab.locator('#text-content').fill('초록색 바다');await tab.locator('#save-text').click();
    await tab.locator('#modal').waitFor({state:'hidden'});
    const stale=next('quizzes');await el('#quiz-create').click();assert.equal((await stale).status(),409);
    await el('#quiz-setup [role=alert]').waitFor();assert.match(await el('#quiz-setup').innerText(),/버전 1 → 2/);
    assert.equal(await el('[name=doc]:checked').count(),2);assert.equal(await el('[name=consent]').isChecked(),false);
    assert.ok(await el('#quiz-create').isDisabled());await shot('02-updated');
    const box=el('[name=doc][value="'+memo+'"]');await box.uncheck();await box.check();
    await el('[name=consent]').check();const fresh=next('quizzes');await el('#quiz-create').click();const sent=await fresh;
    assert.equal(sent.status(),202);const request=sent.request().postDataJSON();
    assert.equal(request.scope.find(x=>x.id===memo).revision,2);assert.equal(request.total,20);
    assert.deepEqual(request.types,['choice','short']);await el('#quiz-take').waitFor();await close();await tab.close();
    console.log('QA-02 PASS · first 409; selection retained, then 202 on v2 after renewed consent');

    const headers={'Origin':base,'X-Archive-CSRF':(await get('session')).csrf};
    for(let i=0;i<100;i++){
      const res=await context.request.post(base+'/api/quizzes',{headers,data:{key:require('node:crypto').randomUUID(),
        scope:[{id:memo,revision:2}],types:['short'],total:10,consent:true}});
      assert.equal(res.status(),202);
    }
    await home();assert.equal(await el('[data-quiz]').count(),100);assert.equal(await el('[data-quiz="'+id+'"]').count(),0);
    await el('#quiz-older').scrollIntoViewIfNeeded();await shot('03-older');
    await el('#quiz-older').click();await el('[data-quiz="'+id+'"]').waitFor();
    assert.equal(await el('[data-quiz]').count(),102);assert.ok(await el('#quiz-older').isHidden());
    await el('[data-quiz="'+id+'"]').click();await el('[data-result]').first().waitFor();await shot('03-restored');
    assert.match(await modal.innerText(),/10문제 중 1개 정답/);await close();
    console.log('QA-03 PASS · 102 quizzes; oldest opens from page 2 with prior score');

    await selectNavigation(p,'library','[data-action=taste]');
    await el('#taste-project').fill('가운데 출처 가리기');
    await el('[name=photo]').first().waitFor();
    const photos=await el('[name=photo]').evaluateAll(boxes=>boxes.map(b=>b.value));assert.equal(photos.length,3);
    for(const [i,photo] of photos.entries()){
      await el('[name=photo][value="'+photo+'"]').check();
      await el('[data-mask="'+photo+'"]').click();
      const summary=el('.mask-coordinates summary');
      await p.keyboard.press('Tab');
      for(let n=0;n<12 && !await summary.evaluate(s=>s===document.activeElement);n++)await p.keyboard.press('Tab');
      assert.ok(await summary.evaluate(s=>s===document.activeElement));await p.keyboard.press('Enter');
      for(const value of ['25','30','75','70']){
        await p.keyboard.press('Tab');await p.keyboard.press('ControlOrMeta+a');await p.keyboard.type(value);
      }
      await p.keyboard.press('Tab');await p.keyboard.press('Enter');
      assert.match(await el('#mask-count').innerText(),/1곳/);
      if(!i)await shot('06-coordinates');
      await el('#mask-apply').press('Enter');
    }
    await el('#taste-start').click();await el('.taste-card:enabled').first().waitFor();
    for(const img of await el('.taste-card img').all()){
      const rgb=await img.evaluate(im=>{const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;
        const ctx=c.getContext('2d');ctx.drawImage(im,0,0);return Array.from(ctx.getImageData(c.width/2,c.height/2,1,1).data).slice(0,3);});
      assert.ok(rgb.every((x,i)=>Math.abs(x-[48,45,54][i])<=5),JSON.stringify(rgb));
    }
    await shot('06-blind');await close();console.log('QA-06 PASS · keyboard-only rectangle; both blind JPEGs have masked centre pixels');
    for(const demo of [false,true]){
      await p.goto(base+(demo?'/?demo=1':''));await selectNavigation(p,'settings','[data-action=settings]');
      assert.match(await modal.innerText(),demo?/새로고침 전까지 이 탭/:/내 PC의 자료 저장 방식/);
      await shot(demo?'07-demo':'07-personal');await close();
    }
    console.log('QA-07 PASS · separate PC and demo explanations');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
main().catch(err=>{console.error(err);process.exitCode=1;});
