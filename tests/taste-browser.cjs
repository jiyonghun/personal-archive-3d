const selectNavigation = require('./select-navigation.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const mode=process.argv[2],base=process.env.ARCHIVE_TEST_URL;
  assert.ok(['begin','finish','verify'].includes(mode));
  assert.equal(new URL(base).hostname,'127.0.0.1');
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const context=await browser.newContext({locale:'ko-KR',viewport:{width:1360,height:900},reducedMotion:'reduce'});
  const p=await context.newPage(),errors=[],out=process.env.QA_SCREENSHOTS;
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(15000);
  if(out)await fs.mkdir(out,{recursive:true});
  const shot=async name=>{if(out)await p.locator('#modal').screenshot({path:path.join(out,name+'.png'),animations:'disabled'});};
  const get=async url=>{const r=await context.request.get(base+'/api/'+url);assert.ok(r.ok(),url+' '+r.status());return r.json();};
  const project='졸업 전시 · 포스터 기준';
  const fixtureDir=path.join(__dirname,'fixtures','taste');
  const filenames=(await fs.readdir(fixtureDir)).sort();
  async function entry(){
    await selectNavigation(p,'library','[data-action=taste]');
    await p.locator('#taste-project').waitFor();
  }
  // Choose the visually brighter poster. Also verify the visible credit strip is actually covered.
  async function choose(key){
    const state=await get('taste/'+key);
    assert.deepEqual(Object.keys(state).sort(),['id','round','state','total']);
    const choices=p.locator('.taste-card');
    await p.waitForFunction(()=>document.querySelectorAll('.taste-card:enabled').length===2);
    assert.equal(await choices.count(),2);
    assert.ok(!/SOURCE STUDIO|\.png|\.webp|\.jpg/i.test(await p.locator('#modal').innerText()));
    const images=choices.locator('img');
    const values=[];
    for(const [i,side] of ['left','right'].entries()){
      const url=await images.nth(i).getAttribute('src');
      assert.equal(url,'/api/taste/'+key+'/rounds/'+state.round+'/'+side+'.jpg');
      const res=await context.request.get(base+url),bytes=await res.body();
      assert.equal(res.headers()['content-type'],'image/jpeg');
      assert.ok(!bytes.includes(Buffer.from('SOURCE STUDIO')));
      const sample=await images.nth(i).evaluate(img=>{
        const canvas=document.createElement('canvas');
        canvas.width=48;canvas.height=64;
        const ctx=canvas.getContext('2d');
        ctx.drawImage(img,0,0,48,64);
        const bytes=ctx.getImageData(0,0,48,64).data;
        let sum=0;
        for(let j=0;j<48*54*4;j+=4)sum+=.299*bytes[j]+.587*bytes[j+1]+.114*bytes[j+2];
        return {brightness:sum/(48*54),masked:Array.from(ctx.getImageData(22,61,1,1).data).slice(0,3)};
      });
      assert.ok(sample.masked.every((channel,j)=>Math.abs(channel-[48,45,54][j])<5));
      values.push(sample.brightness);
    }
    const update=p.waitForResponse(r=>r.url()===base+'/api/taste/'+key+'/rounds/'+state.round && r.request().method()==='PUT');
    await choices.nth(values[0]>values[1]?0:1).click();
    const response=await update;assert.equal(response.status(),200);
    const next=await response.json();
    if(next.state==='voting')await p.waitForFunction(n=>document.querySelector('.taste-card img')?.src.includes('/rounds/'+n+'/'),next.round);
    return next;
  }
  try{
    await p.goto(base);
    await p.locator('body.personal-library').waitFor();
    if(mode==='begin'){
      assert.deepEqual((await get('library')).items,[],'Use an empty, isolated Docker library.');
      await p.locator('.add-main').click();
      await p.locator('#upload-ai').uncheck();
      await p.locator('#upload-visual').uncheck();
      await p.locator('#file-input').setInputFiles(filenames.map(n=>path.join(fixtureDir,n)));
      await p.locator('#modal').waitFor({state:'hidden'});
      await entry();
      await p.locator('#taste-project').fill(project);
      assert.equal(await p.locator('#taste-start').isDisabled(),true);
      let docs=[];
      for(let i=0;i<100;i++){
        docs=(await get('taste/images')).items;
        if(docs.length===6)break;
        await new Promise(resolve=>setTimeout(resolve,200));
      }
      assert.deepEqual(docs.map(d=>d.title).sort(),filenames);
      await p.locator('#taste-refresh').click();
      await p.waitForFunction(()=>document.querySelectorAll('[name=photo]').length===6);
      for(const [index,doc] of docs.entries()){
        await p.locator('[name=photo][value="'+doc.doc+'"]').check();
        await p.locator('[data-mask="'+doc.doc+'"]').click();
        if(index===0){
          const plane=p.locator('.mask-plane');
          await plane.locator('img').evaluate(img=>img.decode());
          const size=await plane.boundingBox();
          await plane.click({position:{x:1,y:Math.ceil(size.height*.85)}});
          await plane.click({position:{x:Math.floor(size.width)-1,y:Math.floor(size.height)-1}});
          assert.match(await p.locator('#mask-count').innerText(),/1곳/);
          await p.locator('#mask-undo').click();
        }
        await p.locator('#mask-bottom').click();
        await p.locator('#mask-apply').click();
      }
      await shot('01-selection');
      await p.locator('#taste-start').click();
      await p.waitForFunction(()=>document.querySelectorAll('.taste-card:enabled').length===2);
      const [exp]=(await get('taste')).items;assert.equal(exp.total,6);
      await shot('02-blind');
      await choose(exp.id);const s=await choose(exp.id);assert.equal(s.round,3);
      await p.locator('#taste-pause').click();
      assert.match(await p.locator('[data-history]').innerText(),/이어 고르기 · 2\/6/);
      console.log('Six poster files imported; six source strips masked; first two choices persisted.');
    }else{
      const history=(await get('taste')).items;
      assert.equal(history.length,1);const exp=history[0];assert.equal(exp.project,project);
      if(mode==='verify')await p.setViewportSize({width:390,height:844});
      await entry();await p.locator('[data-history="'+exp.id+'"]').click();
      if(mode==='finish'){
        let s=await get('taste/'+exp.id);assert.equal(s.round,3);
        while(s.state==='voting')s=await choose(exp.id);
        assert.equal(s.state,'result');
        assert.equal(s.items.reduce((sum,pic)=>sum+pic.wins,0),6);
        assert.ok(s.items.every(pic=>pic.shown===2));
        assert.ok(s.features.brightness.higher>=2 && s.features.brightness.lower===0);
        await p.locator('#taste-save').waitFor();
        await shot('03-trends');
        const boxes=p.locator('[name=basis]');assert.equal(await boxes.count(),6);
        await boxes.nth(3).check();await boxes.nth(4).check();
        assert.ok(await p.locator('#taste-save').isDisabled());
        await boxes.nth(5).check();assert.ok(await boxes.first().isDisabled());
        const expected=await p.locator('[name=basis]:checked').evaluateAll(es=>es.map(e=>Number(e.value)));
        await p.locator('#taste-save').click();
        await p.getByRole('heading',{name:'저장한 작업 기준'}).waitFor();
        const saved=await get('taste/'+exp.id);assert.deepEqual(saved.basis,expected);
        assert.ok(saved.items.some(pic=>pic.wins===0 && saved.basis.includes(pic.slot)));
        await shot('04-standards');
        console.log(JSON.stringify({features:s.features,rounds:s.total,basis:saved.basis.map(slot=>s.items.find(i=>i.slot===slot).title)}));
      }else{
        await p.getByRole('heading',{name:'저장한 작업 기준'}).waitFor();
        const state=await get('taste/'+exp.id);
        assert.equal(state.basis.length,3);
        const cards=p.locator('.taste-tiles').first().locator('a');
        assert.equal(await cards.count(),3);
        for(const [i,slot] of state.basis.entries()){
          const item=state.items.find(p=>p.slot===slot);
          assert.equal(await cards.nth(i).locator('strong').innerText(),item.title);
          const response=await context.request.get(base+await cards.nth(i).getAttribute('href'));
          assert.deepEqual(await response.body(),await fs.readFile(path.join(fixtureDir,item.title)));
        }
        assert.ok(await p.locator('#modal').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        await shot('05-mobile');
        console.log('After restart: six choices, three original files and mobile history verified.');
      }
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
