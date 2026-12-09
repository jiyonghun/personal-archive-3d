// Capture on a live Docker instance, then verify the same IDs after recreation.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');

const origin = process.env.ARCHIVE_TEST_URL || 'http://127.0.0.1:8080';
const video = 'https://www.youtube.com/watch?v=20SHvU2PKsM';
const fixture = path.join(__dirname,'fixtures','kakaotalk','desktop.txt');
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));

async function main(){
  const [mode,manifest] = process.argv.slice(2);
  assert.ok(manifest && ['capture','verify'].includes(mode),'capture|verify <manifest>');
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const p = await browser.newPage({viewport:{width:1440,height:950}});
    const errors = [];
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(22000);
    await p.goto(origin);
    const items = async()=> (await (await p.request.get(origin+'/api/library')).json()).items;
    const raw = await fs.readFile(fixture);
    let record;
    if(mode==='capture'){
      const before = new Set((await items()).map(r=>r.id));
      const tag = crypto.randomUUID().slice(0,8);
      record = {name:'카카오톡 원본 '+tag+'.txt',title:'대화 편집 '+tag};
      await p.locator('.add-main').click();
      await p.locator('#upload-ai').uncheck();
      await p.locator('#file-input').setInputFiles({name:record.name,mimeType:'text/plain',buffer:raw});
      const row = p.locator('.job-record').filter({has:p.getByText(record.name,{exact:true})});
      await row.getByText('검색 가능',{exact:true}).waitFor();
      record.chatId = await row.getAttribute('data-job-id');
      await row.locator('[data-edit-doc]').click();
      await p.locator('#text-title').fill(record.title);
      await p.locator('#text-content').fill(raw.toString().replaceAll('붉은등대지도','편집된등대지도'));
      await p.locator('#save-text').click();
      await p.locator('#modal').waitFor({state:'hidden'});
      await p.locator('.add-main').click();
      await p.locator('[data-upload-tab="link"]').click();
      await p.locator('#upload-ai').uncheck();
      await p.locator('#link-address').fill(video);
      await p.getByRole('button',{name:'링크 저장'}).click();
      const deadline=Date.now()+60000;
      while(!record.videoId){
        const job=(await items()).find(r=>!before.has(r.id) && r.webUrl===video);
        if(job?.status==='failed')throw Error(job.error);
        if(job?.status==='ready')record.videoId=job.id;
        if(Date.now()>deadline)throw Error('자막 수집 시간 초과');
        await sleep(250);
      }
      await fs.writeFile(manifest,JSON.stringify(record),{flag:'wx',mode:0o600});
      await p.reload();
    }else record=JSON.parse(await fs.readFile(manifest,'utf8'));
    async function search(term,type,id){
      await p.locator('#format-filter').selectOption(type);
      await p.locator('#search').fill(term);
      await p.locator('#search').press('Enter');
      await p.locator('#list-view').click();
      await p.locator('#list-panel [data-loc-doc="'+id+'"]').first().click();
      await p.locator('#source-label').waitFor();
      assert.equal(await p.locator('[data-current] mark').first().innerText(),term);
    }
    await search('자막','YOUTUBE',record.videoId);
    const label = await p.locator('#source-label').innerText();
    const link = p.getByRole('link',{name:'이 시점 재생'});
    const target = await link.getAttribute('href');
    const parts = label.split(':').map(Number);
    const seconds = Math.floor(parts.reduce((total,part)=>total*60+part,0));
    assert.ok(seconds>0);
    assert.equal(target,video+'&t='+seconds+'s');
    if(mode==='capture' || process.argv.includes('--play')){
      const opened=p.waitForEvent('popup');
      await link.click();
      const popup=await opened;
      await popup.waitForURL(target,{waitUntil:'commit'});
      await popup.waitForFunction(start=>{
        const player = document.querySelector('video');
        return player && player.readyState>=1 && player.currentTime>=start && player.currentTime<start+12;
      },seconds,{timeout:25000});
      await popup.close();
    }
    if(mode==='capture'){
      record.target=target;record.label=label;
      await fs.writeFile(manifest,JSON.stringify(record),{mode:0o600});
    }else{
      assert.equal(target,record.target);assert.equal(label,record.label);
    }
    console.log(mode,'W3C 한국어 자막',label,target);
    await p.locator('[data-action="close-modal"]').click();
    await search('편집된등대지도','KAKAO',record.chatId);
    async function download(label){
      const done = p.waitForEvent('download');
      await p.getByRole('link',{name:label,exact:true}).click();
      const file=await done;
      return {name:file.suggestedFilename(),bytes:await fs.readFile(await file.path())};
    }
    assert.deepEqual(await download('원본 내려받기'),{name:record.name,bytes:raw});
    const edited=raw.toString().replaceAll('붉은등대지도','편집된등대지도').replace(/\r\n/g,'\n');
    assert.deepEqual(await download('최신 편집본 내려받기'),{name:record.title+'.txt',bytes:Buffer.from(edited)});
    console.log(mode,'카카오톡 원본·최신 편집본 이름 및 바이트 일치');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
