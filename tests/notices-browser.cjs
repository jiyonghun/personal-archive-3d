// Run against a disposable QA archive. 'verify' reopens the same records after restart.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');

async function main(){
  const mode=process.argv[2];
  if(!['capture','verify'].includes(mode))throw Error('capture | verify');
  const url=process.env.ARCHIVE_TEST_URL || 'http://127.0.0.1:18510';
  const dir=path.join(__dirname,'fixtures','notices');
  const screens=path.join(__dirname,'..','docs','qa-notices','screens');
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:980},acceptDownloads:true});
    page.setDefaultTimeout(20000);
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.goto(url);
    const shot=async name=>{
      if(mode==='capture'){
        await fs.mkdir(screens,{recursive:true});
        await page.screenshot({path:path.join(screens,name+'.png')});
      }
    };
    const library=async()=>(await (await page.request.get(url+'/api/library')).json()).items;
    async function upload(file, visual){
      await page.locator('.add-main').click();
      await page.locator('#upload-ai').uncheck();
      if(visual)await page.locator('#upload-visual').check();
      await page.locator('#file-input').setInputFiles(path.join(dir,file));
      await page.waitForFunction(async ({file,visual})=>{
        const items=(await (await fetch('/api/library')).json()).items;
        const row=items.find(r=>r.filename.normalize('NFC')===file);
        if(row?.visual?.state==='blocked')throw Error(row.visual.error);
        return row?.status==='ready' && (!visual || row.visual?.state==='done');
      },{file,visual});
      await page.reload();
    }
    async function search(term){
      await page.locator('#search').fill(term);
      const reply=page.waitForResponse(r=>r.url()===url+'/api/search' && r.request().postDataJSON()?.query===term);
      await page.locator('#search').press('Enter');
      const payload=await (await reply).json();
      assert.ok(Array.isArray(payload.changes),JSON.stringify(payload));
      await page.waitForFunction(n=>document.querySelectorAll('#notice-changes article').length===n,payload.changes.length);
      return payload.changes;
    }
    const chat='준비팀 대화.txt', fresh='장소 변경.png', stale='이전 공지.png';
    if(mode==='capture'){
      assert.equal((await library()).length,0,'capture requires an empty QA archive');
      await upload(chat,false);
      assert.equal((await search('302호')).length,0);
      await upload(fresh,true);
      const initial=await search('302호');
      assert.equal(initial.length,1,JSON.stringify(initial));
      await upload(stale,true);
      assert.deepEqual(await search('302호'),initial,'a late upload must not replace either evidence link');
    }
    for(const [query,old,next,field,label] of [
      ['302호','예술관 302호','미술관 501호','장소','place'],
      ['오후 2시','오후 2시','오후 3시','시간','time'],
      ['27일','11월 27일 18시','11월 28일 17시','마감일','deadline']
    ]){
      const changes=await search(query);
      assert.equal(changes.length,1,JSON.stringify(changes));
      const change=changes[0];
      assert.deepEqual([change.before.value,change.after.value,change.field],[old,next,field]);
      await page.locator('#list-view').click();
      const card=page.locator('.notice-change');
      await card.getByText(next,{exact:true}).waitFor();
      await shot(label);
      for(const [side,expected,file] of [['전',old,chat],['후',next,field==='장소'?fresh:chat]]){
        await card.getByRole('button',{name:'변경 '+side+' 원문 열기'}).click();
        await page.locator('#source-label').waitFor();
        if(file===fresh)await page.waitForFunction(()=>document.querySelector('.source-page')?.naturalWidth>0);
        const current=page.locator('#modal [data-current]');
        assert.ok((await current.innerText()).includes(expected));
        assert.equal(await current.locator('mark').first().innerText(),expected);
        if(field==='장소')await shot(side==='전'?'before-txt':'after-image');
        const download=page.waitForEvent('download');
        await page.getByRole('link',{name:'원본 내려받기'}).click();
        assert.deepEqual(await fs.readFile(await (await download).path()),await fs.readFile(path.join(dir,file)));
        await page.locator('[data-action="close-modal"]').click();
      }
      console.log(query,old,'→',next,'두 원문 및 내려받은 바이트 일치');
    }
    for(const term of ['401호','30일']){
      assert.equal((await search(term)).length,0);
      assert.equal(await page.locator('#notice-changes').isVisible(),false);
      await page.locator('#list-panel .result-row').first().waitFor();
    }
    await shot('suggestion');
    await search('302호');
    await page.locator('#space-view').click();
    await page.locator('#notice-changes').getByText('미술관 501호',{exact:true}).waitFor();
    await page.locator('#format-filter').selectOption('PDF');
    await page.locator('#notice-changes').waitFor({state:'hidden'});
    const docs=await library();
    assert.equal(docs.length,3);
    assert.ok(docs.filter(d=>d.type==='IMAGE').every(d=>d.visual.done===1 && d.visual.attempts===1));
    assert.deepEqual(errors,[]);
    console.log(mode,'제안 제외, 늦은 캡처, 지도·목록·필터, PNG 각각 한 번 판독 통과');
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
