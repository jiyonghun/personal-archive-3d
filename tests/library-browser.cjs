const selectNavigation = require('./select-navigation.cjs');
// Run "capture --live <manifest>" once, then "verify <manifest>" after a real restart.
// Creates clearly labelled fixtures in the target library. Verify only reads them.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const {chromium} = require('playwright');
const hash = data => crypto.createHash('sha256').update(data).digest('hex');

async function main(){
  const [mode,...args]=process.argv.slice(2);
  const manifest=args.at(-1), live=args.includes('--live');
  if (!manifest || !['verify','capture'].includes(mode) || (mode==='capture' && !live))
    throw new Error('capture --live <manifest> 또는 verify <manifest>');
  const url=process.env.ARCHIVE_TEST_URL||'http://127.0.0.1:8080';
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const p=await browser.newPage({viewport:{width:1440,height:980}});
    p.setDefaultTimeout(15000);
    const clientErrors=[];
    p.on('pageerror',e=>clientErrors.push(e.message));
    let summaryRequests=0, fixture;
    p.on('request',r=>{if(r.method()==='POST' && new URL(r.url()).pathname.endsWith('/summary')) summaryRequests++;});
    await p.goto(url);
    const rows=()=>p.locator('.job-record');
    const row=name=>rows().filter({hasText:name});
    const close=()=>p.locator('[data-action="close-modal"]').click();
    const status=()=>selectNavigation(p,'library','[data-view=jobs]');
    async function lookup(term,id){
      await p.locator('#search').fill(term);
      await p.locator('#search').press('Enter');
      await p.locator('#list-view').click();
      await p.locator('#list-panel .result-row[data-doc="'+id+'"]').click();
    }
    async function download(action){
      const next=p.waitForEvent('download');
      await p.locator('[data-action="'+action+'"]').click();
      const file=await next;
      return {hash:hash(await fs.readFile(await file.path())),name:file.suggestedFilename()};
    }
    async function verify(){
      await status();
      for(const [name,id,state] of fixture.jobs){
        await row(name).getByText(state,{exact:true}).waitFor();
        assert.equal(await row(name).getAttribute('data-job-id'),id);
      }
      await lookup(fixture.annotation,fixture.mdId);
      assert.equal(await p.locator('#note').inputValue(),fixture.annotation);
      await p.locator('#detail-panel .primary[data-action="original"]').click();
      assert.equal(await p.locator('.reading').innerText(),fixture.editBody);
      assert.deepEqual(await download('download-original'),{hash:fixture.mdHash,name:fixture.mdName});
      assert.deepEqual(await download('download-edited'),{hash:hash(fixture.editBody),name:fixture.editName});
      await close();
      await lookup(fixture.binName,fixture.binId);
      await p.locator('#detail-panel .primary[data-action="original"]').click();
      assert.equal((await download('download-original')).hash,fixture.binHash);
      await close();
      await lookup(fixture.memoName,fixture.memoId);
      await p.locator('#detail-panel [data-action="summary"]').click();
      assert.equal(await p.locator('#plan-summary .reading').innerText(),fixture.summary);
      await p.getByRole('button',{name:/메모 원문 보기/}).click();
      assert.equal(await p.locator('.reading').innerText(),fixture.memoBody);
      await close();
      // Search using words from the saved AI output as well as the current edited body.
      await lookup(fixture.summary.split(/\s+/)[0],fixture.memoId);
      await lookup('청록표지',fixture.mdId);
      await selectNavigation(p,'library','[data-view=recent]');
      assert.equal(await p.locator('#date-filter').inputValue(),'week');
      const count=await p.locator('#result-count').innerText();
      await p.locator('#space-view').click();
      assert.equal(await p.locator('#result-count').innerText(),count);
      await p.setViewportSize({width:390,height:844});
      await selectNavigation(p,'settings','[data-action=settings]');
      await p.getByRole('heading',{name:'공간 설정'}).waitFor();
      await close();
      await p.setViewportSize({width:1440,height:980});
    }
    if(mode==='capture'){
      const tag='M1 확인 '+crypto.randomBytes(3).toString('hex');
      const mdName=tag+' 원본.md',editName=tag+' 수정.md',binName=tag+' 첨부.bin',memoName=tag+' 메모';
      const md=Buffer.from('\ufeff# 발표 원본\r\n자료 준비\r\n','utf16le'), bin=Buffer.from([0,255,13,10,0,27,153]);
      const editBody='# 청록표지\n발표 초안을 검토한다.',annotation=tag+' 검토주석';
      const badName=tag+' 인코딩.md';
      const memoBody='금요일 오후 세 시에 학교 발표 초안을 검토한다. 그 전에 팀원에게 참고 자료 세 건을 공유한다.';
      await p.locator('.add-main').click();
      await p.locator('#file-input').setInputFiles([{name:mdName,mimeType:'text/markdown',buffer:md},
        {name:binName,mimeType:'application/octet-stream',buffer:bin},{name:badName,mimeType:'text/markdown',buffer:Buffer.from([255,251])}]);
      await row(badName).getByText('처리 실패',{exact:true}).waitFor();
      await row(mdName).getByText('본문 편집').click();
      await p.locator('#text-title').fill(editName);await p.locator('#text-content').fill(editBody);
      await p.locator('#save-text').click();
      await row(editName).locator('[data-open-job]').click();
      await p.locator('#note').fill(annotation);
      const noteWrite=p.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/annotation') && r.ok());
      await p.locator('[data-action="save-note"]').click();await noteWrite;
      await p.locator('.write-main').click();
      await p.locator('#text-title').fill(memoName);await p.locator('#text-content').fill(memoBody);
      await p.locator('#save-text').click();await row(memoName).locator('[data-open-job]').click();
      await p.locator('#detail-panel [data-action="summary"]').click();
      await p.getByRole('button',{name:'이 메모 보내고 요약'}).click();
      await p.locator('#plan-summary .reading').waitFor({timeout:150000});
      const summary=await p.locator('#plan-summary .reading').innerText();
      assert.ok(summary.length>0);await close();
      const jobs=[];
      for(const [name,state] of [[editName,'검색 가능'],[binName,'원본 보관'],[badName,'처리 실패'],[memoName,'검색 가능']])
        jobs.push([name,await row(name).getAttribute('data-job-id'),state]);
      fixture={tag,annotation,mdName,editName,binName,memoName,memoBody,editBody,summary,jobs,
        mdId:jobs[0][1],binId:jobs[1][1],memoId:jobs[3][1],mdHash:hash(md),binHash:hash(bin)};
      await fs.writeFile(manifest,JSON.stringify(fixture),{flag:'wx',mode:0o600});
      await p.reload();
    }else fixture=JSON.parse(await fs.readFile(manifest,'utf8'));
    await verify();
    assert.equal(summaryRequests,mode==='capture'?1:0);
    assert.deepEqual(clientErrors,[]);
    console.log(JSON.stringify({mode,tag:fixture.tag,jobs:fixture.jobs.length,mdSHA256:fixture.mdHash,
      binarySHA256:fixture.binHash,summary:fixture.summary,summaryRequests,checks:'IDs, status, original bytes, edited bytes, note, summary, search, recent and mobile'}));
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
