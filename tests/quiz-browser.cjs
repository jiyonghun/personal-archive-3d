const selectNavigation = require('./select-navigation.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {chromium} = require('playwright');

async function main() {
  const base = process.env.ARCHIVE_TEST_URL;
  assert.equal(new URL(base).hostname, '127.0.0.1');
  const verifyOnly=process.argv.includes('--verify');
  assert.ok(verifyOnly || process.argv.includes('--live'), 'Use --live for generation or --verify for a saved quiz.');
  const out = process.env.QA_SCREENSHOTS;
  if (out) await fs.mkdir(out,{recursive:true});
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const context = await browser.newContext({viewport:{width:1440,height:960},locale:'ko-KR',reducedMotion:'reduce'});
  const p = await context.newPage();
  p.setDefaultTimeout(12000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const get=async route=>{
    const response=await context.request.get(base+'/api/'+route);
    assert.ok(response.ok(),route+' '+response.status());return response.json();
  };
  const fixtures=await Promise.all([
    ['field-study.pdf','자료 마스터 실습 - 현장조사.pdf','application/pdf'],
    ['field-chat.txt','자료 마스터 실습 - 현장조사 대화.txt','text/plain']
  ].map(async ([file,name,mimeType])=>{
    const buffer=await fs.readFile(path.join(__dirname,'fixtures','quiz',file));
    return {name,mimeType,buffer,hash:createHash('sha256').update(buffer).digest('hex')};
  }));
  async function findDocs(){
    const items=(await get('library')).items;
    return fixtures.map(f=>items.find(d=>d.filename===f.name && d.hash===f.hash));
  }
  const shot=async name=>{if(out)await p.locator('#modal').screenshot({path:path.join(out,name+'.png'),animations:'disabled'});};
  const entry=()=>selectNavigation(p,'library','[data-action=quizzes]');
  async function start(){
    await entry();
    await p.locator('#quiz-setup').waitFor();
  }
  try{
    await p.goto(base);
    await p.locator('body.personal-library').waitFor();
    const initial=await findDocs();
    if(verifyOnly){
      const key=process.env.QUIZ_RESUME_ID;
      assert.ok(key && initial.every(d=>d?.status==='ready'));
      const rounds=await Promise.all([1,2,3].map(n=>get('quizzes/'+key+'?round='+n)));
      assert.ok(rounds.every(q=>q.status==='done'));
      assert.equal(rounds[0].questions.length,10);
      assert.deepEqual(rounds[1].questions.map(q=>q.id),rounds[0].questions.filter(q=>!q.correct).map(q=>q.id));
      assert.deepEqual(rounds[2].questions.map(q=>q.id),rounds[1].questions.filter(q=>!q.correct).map(q=>q.id));
      assert.equal(rounds[2].score,rounds[2].questions.length);
      assert.deepEqual([...new Set(rounds[0].questions.map(q=>q.source.doc))].sort(),initial.map(d=>d.id).sort());
      await start();
      await p.locator('[data-quiz="'+key+'"]').click();
      for(let n=3;n>1;n--){
        await p.locator('#quiz-prior').click();
        await p.locator('[data-result]').first().waitFor();
      }
      for(const q of rounds[0].questions){
        const target=q.source;
        assert.ok((await p.locator('[data-result="'+q.id+'"]').innerText()).includes(q.explanation));
        await p.locator('[data-proof="'+q.id+'"]').click();
        assert.equal(await p.locator('#source-label').innerText(),target.label);
        assert.equal((await p.locator('[data-current] mark').first().textContent()).replace(/\s+/g,' '),target.quote.replace(/\s+/g,' '));
        if(target.doc===initial[0].id)await p.waitForFunction(()=>document.querySelector('.source-page')?.naturalWidth>0);
        else assert.ok(await p.locator('.chat-message[data-current] time').getAttribute('datetime'));
        await p.locator('#source-back').click();
      }
      assert.deepEqual(errors,[]);
      console.log('Saved rounds',rounds.map(q=>q.score+'/'+q.questions.length).join(', '),'| verified 10 explanations and original locations');
      return;
    }
    const absent=fixtures.filter((_,i)=>!initial[i]);
    if(absent.length){
      await p.locator('.add-main').click();
      await p.locator('#upload-ai').uncheck();
      await p.locator('#upload-visual').uncheck();
      await p.locator('#file-input').setInputFiles(absent.map(({name,mimeType,buffer})=>({name,mimeType,buffer})));
      await p.locator('#modal').waitFor({state:'hidden'});
    }
    let docs=await findDocs();
    for(let i=0;i<80 && !docs.every(d=>d?.status==='ready');i++){
      await new Promise(resolve=>setTimeout(resolve,250));docs=await findDocs();
    }
    assert.ok(docs.every(d=>d?.status==='ready' && d.revision===1));
    assert.ok(docs[1].isChat);
    await start();
    let key=process.env.QUIZ_RESUME_ID;
    if(!key){
      for(const doc of docs)await p.locator('input[name="doc"][value="'+doc.id+'"]').check();
      await p.locator('[name="kind"][value="short"]').check();
      await p.locator('[name="kind"][value="essay"]').check();
      await p.locator('[name="total"][value="20"]').check();
      assert.match(await p.locator('#quiz-counts').innerText(),/객관식 7개 \/ 단답식 7개 \/ 서술형 6개/);
      await p.locator('[name="total"][value="30"]').check();
      assert.match(await p.locator('#quiz-counts').innerText(),/객관식 10개 \/ 단답식 10개 \/ 서술형 10개/);
      await p.locator('[name="kind"][value="essay"]').uncheck();
      await p.locator('[name="total"][value="10"]').check();
      assert.match(await p.locator('#quiz-counts').innerText(),/자료 2건 · 객관식 5개 \/ 단답식 5개/);
      assert.ok(await p.locator('#quiz-create').isDisabled());
      await p.locator('[name="consent"]').check();
      const submitted=p.waitForResponse(r=>r.url()===base+'/api/quizzes' && r.request().method()==='POST');
      await p.locator('#quiz-create').click();
      const response=await submitted;
      const sent=response.request().postDataJSON();
      assert.deepEqual(sent.scope.map(s=>s.id).sort(),docs.map(d=>d.id).sort());
      assert.equal(response.status(),202);
      key=(await response.json()).id;console.log('Generation submitted',key);
    }else{
      await p.locator('[data-quiz="'+key+'"]').click();
    }
    const quiz=(round)=>get('quizzes/'+key+(round?'?round='+round:''));
    let first=await quiz(1);
    for(let i=0;i<220 && ['queued','generating'].includes(first.status);i++){
      await new Promise(resolve=>setTimeout(resolve,1000));first=await quiz(1);
    }
    assert.ok(['open','done'].includes(first.status),first.status+' '+first.error);
    assert.equal(first.questions.filter(q=>q.type==='choice').length,5);
    assert.equal(first.questions.filter(q=>q.type==='short').length,5);
    if(first.status==='open'){
      await p.locator('#quiz-take').waitFor();
      assert.ok(first.questions.every(q=>!('answer' in q || 'source' in q || 'explanation' in q)));
      await shot('01-questions');
      // Select actual options and deliberately miss each short answer to exercise the retry flow.
      for(const q of first.questions){
        const field=p.locator('[data-qid="'+q.id+'"]');
        if(q.type==='choice')await field.locator('input').first().check();
        else await field.locator('input').fill('확인용 오답');
      }
      await p.locator('#quiz-submit').click();
      await p.locator('[data-result]').first().waitFor();
      first=await quiz(1);
    }
    assert.equal(first.status,'done');
    assert.ok(first.questions.every(q=>q.explanation && q.source.quote));
    assert.equal(first.score,first.questions.filter(q=>q.type==='choice' && q.given===q.answer).length);
    assert.deepEqual([...new Set(first.questions.map(q=>q.source.doc))].sort(),docs.map(d=>d.id).sort());
    if(!await p.locator('[data-result]').count() || (await quiz()).round>1){
      await p.locator('[data-action="close-modal"]').click();await start();
      await p.locator('[data-quiz="'+key+'"]').click();
      for(let n=(await quiz()).round;n>1;n--){
        await p.locator('#quiz-prior').click();
      }
    }
    await p.locator('[data-result]').first().waitFor();
    await shot('02-results');
    const proofs=[];
    for(const [i,doc] of docs.entries()){
      const q=first.questions.find(q=>q.source.doc===doc.id);
      await p.locator('[data-proof="'+q.id+'"]').click();
      assert.equal(await p.locator('#source-label').innerText(),q.source.label);
      const highlight=p.locator('[data-current] mark').first();
      assert.equal((await highlight.textContent()).replace(/\s+/g,' '),q.source.quote.replace(/\s+/g,' '));
      if(!i)await p.waitForFunction(()=>document.querySelector('.source-page')?.naturalWidth>0);
      else{
        assert.ok(await p.locator('.chat-message').count()>1);
        assert.ok(await p.locator('.chat-message[data-current] time').getAttribute('datetime'));
        assert.ok(await p.locator('.chat-message[data-current] strong').innerText());
      }
      proofs.push(q.source.label);await shot(i?'04-chat':'03-pdf');
      await p.locator('#source-back').click();await p.locator('#quiz-retry').waitFor();
    }
    const wrong=first.questions.filter(q=>!q.correct);
    const retried=p.waitForResponse(r=>r.url()===base+'/api/quizzes/'+key+'/attempts/1/retry');
    await p.locator('#quiz-retry').click();
    assert.equal((await retried).status(),200);
    let second=await quiz(2);
    if(second.status==='open'){
      await p.locator('#quiz-take').waitFor();
      assert.deepEqual(second.questions.map(q=>q.id),wrong.map(q=>q.id));
      assert.equal(await p.locator('[data-qid]').count(),wrong.length);
      const hold=new Set(['short','choice'].map(kind=>wrong.find(q=>q.type===kind)?.id).filter(Boolean));
      for(const q of wrong){
        const field=p.locator('[data-qid="'+q.id+'"]');
        if(hold.has(q.id))continue;
        if(q.type==='choice')await field.getByRole('radio',{name:q.answer,exact:true}).check();
        else await field.locator('input').fill(q.answer);
      }
      await p.locator('#quiz-submit').click();await p.locator('[data-result]').first().waitFor();second=await quiz(2);
    }
    const remaining=second.questions.filter(q=>!q.correct);
    assert.equal(second.status,'done');assert.ok(second.score>0 && remaining.length>0 && remaining.length<=2);
    assert.equal(second.score,wrong.length-remaining.length);
    await shot('05-retry');
    const next=p.waitForResponse(r=>r.url()===base+'/api/quizzes/'+key+'/attempts/2/retry');
    await p.locator('#quiz-retry').click();assert.equal((await next).status(),200);
    let third=await quiz(3);
    assert.deepEqual(third.questions.map(q=>q.id),remaining.map(q=>q.id));
    if(third.status==='open'){
      await p.locator('#quiz-take').waitFor();
      for(const q of remaining){
        const field=p.locator('[data-qid="'+q.id+'"]');
        if(q.type==='choice')await field.getByRole('radio',{name:q.answer,exact:true}).check();
        else await field.locator('input').fill(q.answer);
      }
      await p.locator('#quiz-submit').click();await p.locator('[data-result]').first().waitFor();third=await quiz(3);
    }
    assert.equal(third.status,'done');assert.equal(third.score,remaining.length);
    await p.locator('[data-result]').first().waitFor();
    assert.equal(await p.locator('#quiz-retry').count(),0);
    await shot('06-complete');
    await p.reload();await p.setViewportSize({width:390,height:844});
    await p.locator('body.personal-library').waitFor();await selectNavigation(p,'library','[data-action=quizzes]');
    await p.locator('[data-quiz="'+key+'"]').click();
    await p.locator('#quiz-prior').click();
    await p.locator('[data-result]').first().waitFor();
    await p.locator('#quiz-prior').click();
    await p.locator('[data-result]').first().waitFor();
    assert.equal(await p.locator('[data-result]').count(),10);
    assert.equal((await quiz(1)).score,first.score);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({model:first.model,firstScore:first.score,firstTotal:10,retryScore:second.score,retryTotal:wrong.length,
      finalScore:third.score,finalTotal:remaining.length,sourceCounts:docs.map(doc=>first.questions.filter(q=>q.source.doc===doc.id).length),proofs}));
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
