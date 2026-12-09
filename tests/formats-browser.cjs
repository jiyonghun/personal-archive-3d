const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright');
const cases=[
  ['field-notes.pdf','청자빛진열대','2쪽'],
  ['meeting.docx','솔방울서가','문단 3'],
  ['ledger.xlsx','별무리인쇄소','봄 예산!C5'],
  ['meeting.doc','솔방울서가','문단 3'],
  ['ledger.xls','별무리인쇄소','봄 예산!C5'],
  ['briefing.pptx','물비늘항로','슬라이드 3'],
  ['fieldwork.hwpx','은방울화단','문단 5']
];
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex');
async function main(){
  const [mode,manifest]=process.argv.slice(2);
  if(!manifest || !['capture','verify'].includes(mode))throw Error('capture|verify <manifest>');
  const url=process.env.ARCHIVE_TEST_URL||'http://127.0.0.1:8080';
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const p=await browser.newPage({viewport:{width:1440,height:980}});
    p.setDefaultTimeout(20000);
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.goto(url);
    let fixtures;
    if(mode==='capture'){
      const tag='M3 확인 '+crypto.randomUUID().slice(0,8);
      const inputs=[],records=[];
      for(const [filename,term,label] of cases){
        const buffer=await fs.readFile(path.join(__dirname,'fixtures','m3',filename));
        const name=tag+' '+filename;
        inputs.push({name,buffer,mimeType:'application/octet-stream'});
        records.push({name,term,label,hash:sha(buffer)});
      }
      await p.locator('.add-main').click();
      await p.locator('#upload-ai').uncheck();
      await p.locator('#file-input').setInputFiles(inputs);
      for(const r of records){
        const row=p.locator('.job-record').filter({has:p.getByText(r.name,{exact:true})});
        await row.getByText('검색 가능',{exact:true}).waitFor();
        r.id=await row.getAttribute('data-job-id');
      }
      fixtures={tag,records};
      await fs.writeFile(manifest,JSON.stringify(fixtures),{flag:'wx',mode:0o600});
      await p.reload();
    }else fixtures=JSON.parse(await fs.readFile(manifest,'utf8'));
    for(const r of fixtures.records){
      if(r.name.endsWith('.xls'))await p.setViewportSize({width:390,height:844});
      const format=r.name.endsWith('.hwpx')?'HWPX':r.name.endsWith('.pptx')?'PPTX':'all';
      await p.locator('#format-filter').selectOption(format);
      await p.locator('#search').fill(r.term);
      await p.locator('#search').press('Enter');
      await p.locator('#list-view').click();
      await p.locator('#list-panel [data-loc-doc="'+r.id+'"]').filter({hasText:r.label}).click();
      assert.equal(await p.locator('#source-label').innerText(),r.label);
      assert.equal(await p.locator('[data-current] mark').first().innerText(),r.term);
      if(r.name.endsWith('.pdf')){
        await p.waitForFunction(()=>document.querySelector('.source-page')?.naturalWidth>0);
        await p.locator('#source-next').click();
        await p.locator('#source-label').filter({hasText:'3쪽'}).waitFor();
        await p.waitForFunction(()=>document.querySelector('.source-page')?.naturalWidth>0);
        assert.match(await p.locator('[data-current]').innerText(),/수요일/);
        await p.locator('#source-prev').click();
        await p.locator('#source-label').filter({hasText:'2쪽'}).waitFor();
      } else if(r.name.endsWith('.pptx')){
        async function checkColor(red,green,blue){
          await p.waitForFunction(()=>document.querySelector('.source-page')?.naturalWidth>0);
          const pixels=await p.locator('.source-page').evaluate(img=>{
            const canvas=document.createElement('canvas');
            canvas.width=canvas.height=1;
            const ctx=canvas.getContext('2d');
            ctx.drawImage(img,0,0,1,1,0,0,1,1);
            return [...ctx.getImageData(0,0,1,1).data].slice(0,3);
          });
          assert.ok(pixels.every((v,i)=>Math.abs(v-[red,green,blue][i])<5),'슬라이드 번호와 실제 시각 내용이 일치해야 합니다.');
        }
        await checkColor(25,92,80);
        assert.match(await p.locator('[data-current]').innerText(),/돌고래부두/);
        await p.locator('#source-prev').click();
        await p.locator('#source-label').filter({hasText:'슬라이드 2'}).waitFor();
        await checkColor(187,119,51);
      } else if(r.name.endsWith('.hwpx')){
        assert.match(await p.locator('[data-current]').innerText(),/자주색 은방울화단 옆에 안내판/);
        assert.match(await p.locator('.modal-body').innerText(),/둘째 구역/);
      } else if(/\.xlsx?$/.test(r.name)){
        assert.match(await p.locator('.source-grid').innerText(),/42000/);
        assert.equal(await p.locator('td[data-current]').innerText(),r.term);
      } else assert.match(await p.locator('.modal-body').innerText(),/목요일/);
      const next=p.waitForEvent('download');
      await p.getByRole('link',{name:'원본 내려받기'}).click();
      const file=await next;
      assert.equal(sha(await fs.readFile(await file.path())),r.hash);
      await p.locator('[data-action="close-modal"]').click();
    }
    assert.deepEqual(errors,[]);
    console.log(fixtures.tag+' · '+mode+' · 실제 파일 '+fixtures.records.length+'개 위치·원본 SHA-256 일치');
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
