// Upload physical TXT fixtures once; verify reopens the same revisions after Docker recreation.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');

const cases = [
  {file:'mobile-public.txt', term:'28000원', label:'2024-03-14 19:24 · 이영희',
   previous:'2024-03-14 19:22 · 이영희', next:'2024-03-14 19:25 · 김철수', excerpt:'포장도 예쁘게 해줌'},
  {file:'desktop.txt', term:'붉은등대지도', label:'2026-11-27 23:58 · 다온 [디자인]',
   previous:'2026-11-27 23:57 · 수현', next:'2026-11-28 00:01 · 수현', excerpt:'표지 이름: 붉은등대지도'}
];
const fixture = file => path.join(__dirname,'fixtures','kakaotalk',file);

async function main(){
  const [mode,manifest] = process.argv.slice(2);
  if(!['capture','verify'].includes(mode) || !manifest)throw Error('capture|verify <manifest>');
  const url = process.env.ARCHIVE_TEST_URL || 'http://127.0.0.1:8080';
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const page = await browser.newPage({viewport:{width:1440,height:960}});
    page.setDefaultTimeout(25000);
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url);
    let ids;
    if(mode==='capture'){
      const before = (await (await page.request.get(url+'/api/library')).json()).items.map(r=>r.id);
      await page.locator('.add-main').click();
      await page.locator('#upload-ai').uncheck();
      await page.locator('#file-input').setInputFiles(cases.map(c=>fixture(c.file)));
      ids = {};
      for(const c of cases){
        const row = page.locator('.job-record').filter({has:page.getByText(c.file,{exact:true})})
          .filter({has:page.getByText('검색 가능',{exact:true})});
        await row.first().waitFor();
        await page.waitForFunction(({before,file})=>Array.from(document.querySelectorAll('.job-record')).some(el=>
          !before.includes(el.dataset.jobId) && el.innerText.includes(file) && el.innerText.includes('검색 가능')),{before,file:c.file});
        const id = (await row.evaluateAll(rows=>rows.map(el=>el.dataset.jobId))).find(id=>!before.includes(id));
        assert.ok(id);
        ids[c.file] = id;
      }
      await fs.writeFile(manifest,JSON.stringify(ids),{flag:'wx',mode:0o600});
      await page.reload();
    }else ids=JSON.parse(await fs.readFile(manifest,'utf8'));

    for(const c of cases){
      await page.locator('#format-filter').selectOption('KAKAO');
      await page.locator('#search').fill(c.term);
      await page.locator('#search').press('Enter');
      await page.locator('#list-view').click();
      const id = ids[c.file];
      await page.locator('#list-panel [data-loc-doc="'+id+'"]').filter({hasText:c.label}).click();
      await page.locator('#source-label').filter({hasText:c.label}).waitFor();
      assert.equal(await page.locator('#dialog-title').innerText(),'카카오톡 대화');
      const current = page.locator('.chat-context [data-current]');
      assert.equal(await current.locator('mark').innerText(),c.term);
      assert.ok((await current.locator('p').innerText()).includes(c.excerpt));
      const labels = await page.locator('.chat-meta').allTextContents();
      for(const adjacent of [c.previous,c.next]){
        const [stamp,sender] = adjacent.split(' · ');
        assert.ok(labels.some(label=>label.includes(stamp) && label.includes(sender)));
      }
      await page.getByRole('button',{name:'이전 메시지'}).click();
      await page.locator('#source-label').filter({hasText:c.previous}).waitFor();
      await page.getByRole('button',{name:'다음 메시지'}).click();
      await page.locator('#source-label').filter({hasText:c.label}).waitFor();
      await page.getByRole('button',{name:'다음 메시지'}).click();
      await page.locator('#source-label').filter({hasText:c.next}).waitFor();
      const download = page.waitForEvent('download');
      await page.getByRole('link',{name:'원본 내려받기'}).click();
      assert.deepEqual(await fs.readFile(await (await download).path()),await fs.readFile(fixture(c.file)));
      console.log(mode,c.file,c.term,c.label,'· 앞뒤 메시지 및 원본 일치');
      await page.locator('[data-action="close-modal"]').click();
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
