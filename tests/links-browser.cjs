// capture imports two public articles; verify only reads the saved documents.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const crypto=require('node:crypto');
const {chromium}=require('playwright');
const digest=data=>crypto.createHash('sha256').update(data).digest('hex');
const cases=[
  {url:'https://science.nasa.gov/mars/facts/',term:'Phobos'},
  {url:'https://www.w3.org/History/1989/proposal.html',term:'Hypercard'}
];

async function main(){
  const [mode,manifest]=process.argv.slice(2);
  if(!manifest||!['capture','resume','verify'].includes(mode))throw Error('capture|resume|verify <manifest>');
  const url=process.env.ARCHIVE_TEST_URL||'http://127.0.0.1:8080';
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const context=await browser.newContext({viewport:{width:1420,height:940}});
    const page=await context.newPage();
    page.setDefaultTimeout(25000);
    const errors=[], unexpected=[];
    page.on('pageerror',e=>errors.push(e.message));
    let external=null;
    await context.route('**/*',route=>{
      const req=route.request(),target=req.url();
      if(new URL(target).origin===new URL(url).origin || target.startsWith('data:'))return route.continue();
      if(external && target===external && req.isNavigationRequest())return route.continue();
      if(!external)unexpected.push(target);
      return route.abort();
    });
    const get=async path=>(await (await context.request.get(url+'/api/'+path)).json());
    let records;
    await page.goto(url);
    if(mode==='capture'){
      const before=new Set((await get('library')).items.map(row=>row.id));
      await page.locator('.add-main').click();
      await page.locator('[data-upload-tab="link"]').click();
      await page.locator('#upload-ai').uncheck();
      await page.locator('#link-address').fill(cases[0].url);
      await page.getByRole('button',{name:'링크 저장',exact:true}).click();
      await page.locator('#modal').waitFor({state:'hidden'});
      await page.locator('.add-main').click();
      await page.locator('[data-upload-tab="link"]').click();
      await page.locator('#upload-ai').uncheck();
      const name='북마크 시험 '+crypto.randomUUID().slice(0,8)+'.html';
      const data='<!DOCTYPE NETSCAPE-Bookmark-file-1><TITLE>Bookmarks</TITLE><DL><p><DT><A HREF="'+cases[1].url+'">웹의 역사</A><DT><A HREF="'+cases[1].url+'#again">중복</A></DL>';
      await page.locator('#bookmark-file').setInputFiles({name,mimeType:'text/html',buffer:Buffer.from(data)});
      const deadline=Date.now()+90000;
      for(;;){
        const rows=(await get('library')).items.filter(row=>!before.has(row.id));
        const failed=rows.find(row=>row.status==='failed');
        if(failed)throw Error(failed.error);
        if(cases.every(c=>rows.some(row=>row.webUrl===c.url && row.webCaptured))){
          assert.equal(rows.filter(row=>row.webUrl).length,2);
          assert.match(rows.find(row=>row.title===name).error,/1건 접수.*1건 제외/);
          records=cases.map(c=>{
            const row=rows.find(r=>r.webUrl===c.url);
            return {...c,id:row.id,revision:row.revision,title:row.title,captured:row.webCaptured};
          });
          break;
        }
        if(Date.now()>deadline)throw Error('기사 수집 시간 초과');
        await new Promise(resolve=>setTimeout(resolve,500));
      }
      await fs.writeFile(manifest,JSON.stringify(records),{flag:'wx',mode:0o600});
      await page.reload();
    }else records=JSON.parse(await fs.readFile(manifest,'utf8'));
    for(const record of records){
      const {id,revision,term}=record;
      const item=(await get('library')).items.find(r=>r.id===id);
      assert.equal(item.webCaptured,record.captured);
      assert.equal(item.title,record.title);
      const version=await get('documents/'+id+'/versions/'+revision+'/content');
      assert.ok(version.body.toLowerCase().includes(term.toLowerCase()));
      await page.locator('#search').fill(term);
      await page.locator('#search').press('Enter');
      await page.locator('#list-view').click();
      await page.locator('#list-panel [data-loc-doc="'+id+'"]').first().click();
      await page.locator('#web-original').waitFor();
      assert.equal(await page.locator('#dialog-title').innerText(),'저장 당시 기사');
      assert.equal((await page.locator('[data-current] mark').first().innerText()).toLowerCase(),term.toLowerCase());
      const link=page.locator('#web-original');
      assert.equal(await link.getAttribute('href'),record.url);
      const savedLines=await page.locator('#modal .source-paragraph p').allTextContents();
      assert.equal(savedLines.join('\n'),version.body);
      const next=page.waitForEvent('download');
      await page.getByRole('link',{name:'저장 당시 HTML 내려받기'}).click();
      const raw=await fs.readFile(await (await next).path());
      assert.ok(raw.length>1000);
      if(mode!=='verify'){
        record.htmlHash=digest(raw);record.textHash=digest(version.body);
        external=record.url;
        const opened=context.waitForEvent('page');
        await link.click();
        const popup=await opened;
        await popup.waitForURL(record.url,{waitUntil:'commit'});
        await popup.close();
        external=null;
      }else{
        assert.equal(digest(raw),record.htmlHash);
        assert.equal(digest(version.body),record.textHash);
      }
      console.log(mode,record.title,'·',term,'·',savedLines.length+'개 문단');
      await page.locator('[data-action="close-modal"]').click();
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(unexpected,[]);
    if(mode!=='verify')await fs.writeFile(manifest,JSON.stringify(records),{mode:0o600});
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
