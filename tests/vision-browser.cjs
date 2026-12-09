// capture uses the connected account only for the two synthetic fixtures. verify is local-only.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const {chromium} = require('playwright');

async function main(){
  const [mode, manifest] = process.argv.slice(2);
  if(!manifest || !['capture','verify'].includes(mode))throw Error('capture|verify <manifest>');
  const url=process.env.ARCHIVE_TEST_URL||'http://127.0.0.1:8080';
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:980}});
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(25000);
    const library=async()=>(await (await context.request.get(url+'/api/library')).json()).items;
    let names;
    await page.goto(url);
    if(mode==='capture'){
      const tag='판독 검증 '+crypto.randomUUID().slice(0,8);
      names=['screen.png','scan.pdf'].map(file=>tag+' '+file);
      await fs.writeFile(manifest,JSON.stringify(names),{flag:'wx',mode:0o600});
      await page.locator('.add-main').click();
      const visual=page.locator('#upload-visual');
      assert.equal(await visual.isChecked(),false);
      await page.locator('#upload-ai').uncheck();
      await visual.check();
      const files=await Promise.all(['screen.png','scan.pdf'].map(async(file,i)=>({
        name:names[i],mimeType:i?'application/pdf':'image/png',
        buffer:await fs.readFile(path.join(__dirname,'fixtures','vision',file))
      })));
      await page.locator('#file-input').setInputFiles(files);
    }else names=JSON.parse(await fs.readFile(manifest,'utf8'));
    const deadline=Date.now()+210000;
    let rows;
    for(;;){
      const items=await library();
      rows=names.map(name=>items.find(r=>r.filename===name));
      for(const row of rows)if(row?.visual?.state==='blocked')throw Error(row.filename+' · '+row.visual.error);
      if(rows.every(r=>r?.visual?.state==='done'))break;
      if(Date.now()>deadline)throw Error('판독 시간 초과');
      await new Promise(resolve=>setTimeout(resolve,600));
    }
    await page.reload();
    for(const [i,term,label] of [[0,'BLUEGLASS-27','원본 이미지'],[1,'LUNAR-84','2쪽'],[1,'INDEX-COVER-159','1쪽'],[0,'바다유리','원본 이미지'],[1,'달빛우체국','2쪽']]){
      const row=rows[i];
      assert.equal(row.visual.total,1);
      assert.equal(row.visual.attempts,1);
      await page.locator('#search').fill(term);
      await page.locator('#search').press('Enter');
      await page.locator('#list-view').click();
      await page.locator('#list-panel [data-loc-doc="'+row.id+'"]').filter({hasText:label}).click();
      assert.equal(await page.locator('#source-label').innerText(),label);
      await page.waitForFunction(()=>document.querySelector('.source-page')?.naturalWidth>0);
      assert.equal(await page.locator('[data-current] mark').first().innerText(),term);
      const location=await (await context.request.get(url+'/api/documents/'+row.id+'/versions/'+row.revision+'/locations/'+(label==='2쪽'?2:1))).json();
      if(term==='INDEX-COVER-159')assert.equal(location.visual,null);
      else{
        assert.ok(location.visual.model);
        console.log(term+' → '+label+' · '+location.visual.model+' · 원본별 전송 '+row.visual.attempts+'회');
      }
      const download=page.waitForEvent('download');
      await page.getByRole('link',{name:'원본 내려받기'}).click();
      assert.deepEqual(await fs.readFile(await (await download).path()),
        await fs.readFile(path.join(__dirname,'fixtures','vision',i?'scan.pdf':'screen.png')));
      await page.locator('[data-action="close-modal"]').click();
    }
    for(const row of (await library()).filter(r=>names.includes(r.filename)))assert.equal(row.visual.attempts,1);
    assert.deepEqual(errors,[]);
    console.log(mode+' · 원본·페이지·로컬 검색 및 판독 횟수 일치');
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
