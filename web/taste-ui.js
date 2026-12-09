const imageURL=item=>'/api/documents/'+item.doc+'/versions/'+item.revision+'/locations/1/image';
const features=[
  ['brightness','밝기','더 밝은 쪽','더 어두운 쪽'],
  ['saturation','채도','색이 더 선명한 쪽','색이 더 차분한 쪽'],
  ['contrast','명암 대비','명암 대비가 더 강한 쪽','명암 대비가 더 약한 쪽']
];

export function tasteUI({request,modal,esc}){
  const dialog=()=>document.querySelector('#modal');
  const live=panel=>panel.isConnected && dialog().open;
  function screen(title,desc,html,style=''){
    modal(title,desc,'<div class="taste-screen '+style+'">'+html+'<p class="taste-error" role="alert"></p></div>');
    dialog().scrollTop=0;
    return dialog().querySelector('.taste-screen');
  }
  const fail=(panel,error)=>{if(live(panel))panel.querySelector('.taste-error').textContent=error.message;};
  function view(state){
    if(state.state==='voting')compare(state);
    else result(state);
  }
  async function home(){
    const loading=screen('내 취향 실험','이번 작업에 쓰고 싶은 이미지를 골라 보세요.','<p role="status">자료함을 여는 중…</p>');
    try{
      const [library,history]=await Promise.all([request('taste/images'),request('taste')]);
      if(live(loading))setup(library.items,history.items);
    }catch(error){fail(loading,error);}
  }
  function setup(photos,history){
    const selected=new Set(),masks=new Map();
    let project='',key=crypto.randomUUID();
    function draw(){
      const rows=photos.map(photo=>{
        const count=(masks.get(photo.doc)||[]).length;
        return `<div class="taste-row"><label><input type="checkbox" name="photo" value="${photo.doc}" ${selected.has(photo.doc)?'checked':''}>
          <img loading="lazy" alt="" src="${imageURL(photo)}"><span>${esc(photo.title)}</span></label>
          <button type="button" class="subtle" data-mask="${photo.doc}">${count?'가림 '+count+'곳':'가림 설정'}</button></div>`;
      }).join('');
      const panel=screen('내 취향 실험','이름과 출처를 숨기고 두 장씩 비교합니다.',`
        <form><fieldset class="taste-fields"><label for="taste-project">작업 이름</label>
        <input id="taste-project" type="text" maxlength="100" placeholder="예: 졸업 전시 포스터" value="${esc(project)}">
        <div class="taste-library-head"><h3>비교할 이미지</h3><button type="button" class="subtle" id="taste-refresh">목록 새로고침</button></div>
        <p class="muted">처리를 마친 이미지 중 3~100장을 고르세요. 이미지 안에 적힌 브랜드명이나 서명은 ‘가림 설정’에서 덮을 수 있습니다.</p>
        <div class="taste-library">${rows||'<p>자료함에 JPG, PNG, WebP 정지 이미지를 먼저 넣어 주세요.</p>'}</div>
        <div class="taste-actions"><span id="taste-count" role="status"></span><button class="primary" id="taste-start">비교 시작</button></div>
        </fieldset></form>
        <h3>내 작업</h3><div class="taste-history">${history.map(h=>`<button class="source-item" data-history="${h.id}"><strong>${esc(h.project)}</strong><span>${h.saved?'기준 3장 저장됨':h.done===h.total?'결과 보기':'이어 고르기'} · ${h.done}/${h.total}</span></button>`).join('')||'<p class="muted">저장한 실험이 없습니다.</p>'}</div>`);
      const form=panel.querySelector('form'),field=form.querySelector('fieldset'),start=form.querySelector('#taste-start');
      panel.querySelector('#taste-refresh').onclick=async()=>{
        field.disabled=true;
        try{
          const latest=await request('taste/images');
          if(!live(panel))return;
          const available=new Map(latest.items.map(p=>[p.doc,p.revision]));
          for(const p of photos)if(available.get(p.doc)!==p.revision){selected.delete(p.doc);masks.delete(p.doc);}
          photos=latest.items;draw();
        }catch(error){if(live(panel)){fail(panel,error);field.disabled=false;}}
      };
      const update=()=>{
        panel.querySelector('#taste-count').textContent=selected.size+'장 선택';
        start.disabled=selected.size<3 || selected.size>100 || !project.trim();
      };
      panel.querySelector('#taste-project').oninput=e=>{project=e.target.value;key=crypto.randomUUID();update();};
      form.onchange=e=>{
        if(e.target.name!=='photo')return;
        if(e.target.checked)selected.add(e.target.value);else selected.delete(e.target.value);
        key=crypto.randomUUID();update();
      };
      for(const b of panel.querySelectorAll('[data-mask]')){
        b.onclick=()=>{
          const photo=photos.find(p=>p.doc===b.dataset.mask);
          editMasks(photo,masks.get(photo.doc)||[],next=>{
            if(next){masks.set(photo.doc,next);key=crypto.randomUUID();}
            draw();
          });
        };
      }
      form.onsubmit=async e=>{
        e.preventDefault();if(start.disabled || field.disabled)return;
        field.disabled=true;start.textContent='비교 이미지 준비 중…';
        try{
          const items=photos.filter(p=>selected.has(p.doc)).map(p=>({doc:p.doc,revision:p.revision,masks:masks.get(p.doc)||[]}));
          const state=await request('taste','POST',{key,project,items});
          if(live(panel))view(state);
        }catch(error){fail(panel,error);}
        finally{if(live(panel)){field.disabled=false;start.textContent='비교 시작';update();}}
      };
      for(const b of panel.querySelectorAll('[data-history]'))b.onclick=async()=>{
        try{const state=await request('taste/'+b.dataset.history);if(live(panel))view(state);}
        catch(error){fail(panel,error);}
      };
      update();
    }
    draw();
  }
  function editMasks(photo,existing,back){
    let regions=[...existing],corner=null;
    const panel=screen('가림 설정',esc(photo.title),`<p>가릴 곳의 한쪽 모서리와 반대쪽 모서리를 차례로 누르세요. 최대 16곳까지 지정할 수 있습니다.</p>
      <div class="mask-frame"><div class="mask-plane"><img src="${imageURL(photo)}" alt="가림 영역을 지정할 이미지" draggable="false"><div class="mask-marks"></div></div></div>
      <details class="mask-coordinates"><summary>좌표로 가리기</summary><form id="mask-coordinates">
        <p>이미지의 왼쪽 위를 0%로 두고 가릴 사각형의 경계를 입력하세요.</p>
        <div>${[['left','왼쪽',30],['top','위',30],['right','오른쪽',70],['bottom','아래',70]].map(([key,label,value])=>
          `<label>${label} (%)<input name="${key}" type="number" min="0" max="100" step="any" required value="${value}"></label>`).join('')}</div>
        <button class="subtle" id="mask-add">이 영역 가리기</button></form></details>
      <div class="taste-actions"><button class="subtle" id="mask-top">상단 15% 가리기</button><button class="subtle" id="mask-bottom">하단 15% 가리기</button>
      <button class="subtle" id="mask-undo">마지막 가림 취소</button></div><p id="mask-count" role="status"></p>
      <div class="taste-actions"><button class="primary" id="mask-apply">적용</button><button class="subtle" id="mask-cancel">취소</button></div>`);
    const plane=panel.querySelector('.mask-plane'),coords=panel.querySelector('#mask-coordinates');
    coords.oninput=()=>{coords.elements.right.setCustomValidity('');coords.elements.bottom.setCustomValidity('');};
    coords.onsubmit=e=>{
      e.preventDefault();
      if(regions.length>=16)return;
      const values=['left','top','right','bottom'].map(k=>coords.elements[k].valueAsNumber/100);
      for(const [index,key] of [[0,'right'],[1,'bottom']]){
        if(values[index+2]-values[index]<=.005){
          const input=coords.elements[key];
          input.setCustomValidity('반대쪽 경계와 0.5%보다 크게 차이가 나야 합니다.');
          input.reportValidity();return;
        }
      }
      corner=null;regions.push(values);show();
    };
    function show(){
      plane.querySelector('.mask-marks').innerHTML=regions.map(([x,y,r,b])=>
        `<i style="left:${x*100}%;top:${y*100}%;width:${(r-x)*100}%;height:${(b-y)*100}%"></i>`).join('')+
        (corner?`<b style="left:${corner[0]*100}%;top:${corner[1]*100}%"></b>`:'');
      panel.querySelector('#mask-count').textContent=regions.length+'곳 가림'+(corner?' · 반대쪽 모서리를 누르세요.':'');
      panel.querySelector('#mask-apply').disabled=!!corner;
      panel.querySelector('#mask-undo').disabled=!regions.length && !corner;
      for(const id of ['#mask-top','#mask-bottom','#mask-add'])panel.querySelector(id).disabled=regions.length>=16;
    }
    plane.onclick=e=>{
      if(regions.length>=16)return;
      const rect=plane.getBoundingClientRect(),x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height;
      if(!corner)corner=[x,y];
      else{
        const [a,b]=corner;
        if(Math.abs(x-a)>.005 && Math.abs(y-b)>.005)regions.push([Math.min(a,x),Math.min(b,y),Math.max(a,x),Math.max(b,y)]);
        corner=null;
      }
      show();
    };
    for(const [id,area] of [['#mask-top',[0,0,1,.15]],['#mask-bottom',[0,.85,1,1]]])
      panel.querySelector(id).onclick=()=>{regions.push(area);corner=null;show();};
    panel.querySelector('#mask-undo').onclick=()=>{if(corner)corner=null;else regions.pop();show();};
    panel.querySelector('#mask-apply').onclick=()=>back(regions);
    panel.querySelector('#mask-cancel').onclick=()=>back(null);
    show();
  }
  function compare(state){
    const path='taste/'+state.id+'/rounds/'+state.round;
    const panel=screen('이번 작업에 하나만 쓴다면?',state.round+' / '+state.total+'번째 비교',`
      <div class="taste-pair">${[['left','왼쪽'],['right','오른쪽']].map(([side,label])=>
        `<button disabled class="taste-card" data-side="${side}"><img alt="${label} 비교 이미지" src="/api/${path}/${side}.jpg"><span>${label} 선택</span></button>`).join('')}</div>
      <div class="taste-actions"><p class="muted" role="status">두 이미지를 여는 중…</p><button class="subtle" id="taste-pause">나중에 이어 하기</button></div>
      <button hidden class="subtle" id="taste-reload">현재 비교 다시 열기</button>`,'taste-blind');
    const buttons=[...panel.querySelectorAll('[data-side]')],status=panel.querySelector('[role="status"]');
    async function reload(){
      try{const next=await request('taste/'+state.id);if(live(panel))view(next);}
      catch(error){fail(panel,error);}
    }
    const retry=panel.querySelector('#taste-reload');
    retry.onclick=reload;panel.querySelector('#taste-pause').onclick=home;
    Promise.all(buttons.map(b=>b.querySelector('img').decode())).then(()=>{
      if(!live(panel))return;
      buttons.forEach(b=>{b.disabled=false;});status.textContent='이미지를 눌러 선택하세요.';
    }).catch(()=>{if(live(panel)){status.textContent='이미지를 불러오지 못했습니다.';retry.hidden=false;}});
    for(const b of buttons)b.onclick=async()=>{
      buttons.forEach(el=>{el.disabled=true;});
      status.textContent='선택을 저장하는 중…';
      try{const next=await request(path,'PUT',{side:b.dataset.side});if(live(panel))view(next);}
      catch(error){if(live(panel)){status.textContent='저장 상태를 다시 확인해 주세요.';retry.hidden=false;fail(panel,error);}}
    };
  }
  function result(state){
    const saved=state.state==='saved',chosen=new Set(state.basis);
    const rows=features.map(([key,name,hi,lo])=>{
      const {higher,lower}=state.features[key],n=higher+lower;
      let hint='차이가 뚜렷한 비교가 없었어요.';
      if(n===1)hint=(higher?hi:lo)+'을 한 번 골랐어요.';
      if(n>1)hint=higher===lower?'두 쪽을 '+higher+'번씩 골랐어요.':n+'번 중 '+Math.max(higher,lower)+'번 '+(higher>lower?hi:lo)+'을 골랐어요.';
      return `<li><strong>${name}</strong><span>${hint}</span></li>`;
    }).join('');
    const sorted=[...state.items].sort((a,b)=>b.wins-a.wins||a.slot-b.slot);
    function card(i,select){
      const image=`<img loading="lazy" alt="" src="${esc(i.previewUrl||imageURL(i))}"><strong>${esc(i.title)}</strong><small>${i.shown}번 비교 · ${i.wins}번 선택</small>`;
      if(select)return `<label class="taste-tile"><input type="checkbox" name="basis" value="${i.slot}">${image}</label>`;
      if(i.doc)return `<a class="taste-tile" href="${imageURL(i)}" target="_blank" rel="noopener">${image}</a>`;
      return `<div class="taste-tile">${image}</div>`;
    }
    const standards=state.basis.map(slot=>state.items.find(i=>i.slot===slot));
    const panel=screen(saved?'저장한 작업 기준':'내 선택 결과',esc(state.project)+' · '+state.total+'번 비교',`
      ${saved?'<h3>이번 작업의 기준 3장</h3><div class="taste-tiles">'+standards.map(i=>card(i,false)).join('')+'</div>':''}
      <h3>자주 고른 특징</h3><ul class="taste-trends">${rows}</ul>
      <p class="muted">각 특징은 두 사진의 차이가 뚜렷했던 비교에서만 집계합니다.</p>
      <h3>${saved?'전체 비교 결과':'이번 작업의 기준 고르기'}</h3>
      ${saved?'':'<p>득표수와 관계없이 마음에 드는 세 장을 선택하세요.</p>'}
      <div class="taste-tiles">${sorted.map(i=>card(i,!saved)).join('')}</div>
      <div class="taste-actions">${saved?'':'<span id="basis-count" role="status"></span><button class="primary" id="taste-save" disabled>작업 기준 저장</button>'}
      <button class="subtle" id="taste-home">내 작업 목록</button></div>`);
    panel.querySelector('#taste-home').onclick=home;
    if(saved)return;
    const inputs=[...panel.querySelectorAll('[name="basis"]')],save=panel.querySelector('#taste-save');
    function update(){
      for(const input of inputs)input.disabled=!input.checked && chosen.size===3;
      panel.querySelector('#basis-count').textContent=chosen.size+' / 3장 선택';
      save.disabled=chosen.size!==3;
    }
    for(const input of inputs)input.onchange=()=>{
      const slot=Number(input.value);
      if(input.checked)chosen.add(slot);else chosen.delete(slot);
      update();
    };
    save.onclick=async()=>{
      save.disabled=true;inputs.forEach(el=>{el.disabled=true;});
      try{const next=await request('taste/'+state.id+'/basis','PUT',{slots:[...chosen]});if(live(panel))view(next);}
      catch(error){if(live(panel)){fail(panel,error);update();}}
    };
    update();
  }
  return home;
}
