const kinds={choice:'객관식',short:'단답식',essay:'서술형'};
const states={queued:'출제 대기',generating:'출제 중',failed:'출제 실패',ready:'퀴즈 열기',open:'풀이 중',
  grading:'채점 대기',marking:'채점 중',grade_error:'채점 확인 필요',done:'채점 완료'};

export function quizUI({request,modal,esc,evidence}){
  const root=()=>document.querySelector('#quiz-screen');
  const live=el=>el?.isConnected && document.querySelector('#modal').open;
  function screen(title,description,body){
    modal(title,description,`<div id="quiz-screen">${body}<p class="quiz-error" id="quiz-message" role="alert" tabindex="-1"></p></div>`);
    return root();
  }
  function on(button,action){
    button.onclick=async()=>{
      button.disabled=true;
      try{await action();}
      catch(err){if(live(button))showError(err.message);}
      finally{if(live(button))button.disabled=false;}
    };
  }
  function showError(message){
    const alert=root().querySelector('#quiz-message');
    alert.textContent=message;
    alert.focus();
  }
  const button=(id,label)=>`<button type="button" class="subtle" id="${id}">${label}</button>`;
  function reason(doc){
    if(doc.status==='failed')return '처리 실패';
    if(!doc.revision || ['reading','queued'].includes(doc.status))return '처리 중';
    if(doc.hasText || doc.visual?.done)return '';
    return doc.visual?'판독문이 필요합니다':'출제할 본문이 없습니다';
  }
  async function home(selection=null){
    const loading=screen('자료 마스터','내 자료로 퀴즈를 만들고 오답을 복습하세요.','<p role="status">자료함을 불러오는 중…</p>');
    try{
      const [library,history]=await Promise.all([request('library'),request('quizzes')]);
      if(!live(loading))return;
      const docs=library.items;
      const previous=new Map(selection?.scope.map(item=>[item.id,item.revision]));
      const opts=docs.map(d=>{
        const why=reason(d);
        const changed=previous.has(d.id) && previous.get(d.id)!==d.revision;
        return `<label class="quiz-doc"><input type="checkbox" name="doc" value="${esc(d.id)}" ${why?'disabled':''} ${previous.has(d.id)&&!why?'checked':''}>
          <span>${esc(d.title)}<small>${esc(d.isChat?'카카오톡 TXT':d.type)} · ${why||'출제 가능'}${changed?' · 버전 '+previous.get(d.id)+' → '+d.revision:''}</small></span></label>`;
      }).join('');
      const panel=screen('자료 마스터','자료와 유형을 고르면 내 ChatGPT 구독으로 문제를 만듭니다.',`
        <form id="quiz-setup"><fieldset><legend>출제할 자료</legend>
          <div class="quiz-docs">${opts||'<p>파일을 넣거나 메모를 작성한 뒤 이용하세요.</p>'}</div></fieldset>
        <fieldset><legend>문제 유형 · 복수 선택</legend><div class="quiz-options">${Object.entries(kinds).map(([k,name])=>
          `<label><input name="kind" type="checkbox" value="${k}" ${(selection?selection.types.includes(k):k==='choice')?'checked':''}> ${name}</label>`).join('')}</div></fieldset>
        <fieldset><legend>총 문항 수</legend><div class="quiz-options">${[10,20,30].map(n=>
          `<label><input name="total" type="radio" value="${n}" ${n===(selection?.total??10)?'checked':''}> ${n}문제</label>`).join('')}</div></fieldset>
        <p id="quiz-counts" role="status"></p><label class="quiz-consent"><input name="consent" type="checkbox"> 선택한 자료의 본문·저장된 판독문을 이번 출제에 한해 OpenAI로 전송하는 데 동의합니다.</label>
        <p class="modal-note">긴 자료는 여러 위치에서 발췌합니다. 구독 사용량이 적용됩니다. 원본 파일이나 이미지 자체는 전송하지 않습니다.</p>
        <button class="primary" type="submit" id="quiz-create">퀴즈 만들기</button></form>
        <h3>최근 퀴즈</h3><div id="quiz-history"></div>${button('quiz-older','이전 퀴즈 더 보기')}`);
      const list=panel.querySelector('#quiz-history'),older=panel.querySelector('#quiz-older');
      let cursor;
      function appendHistory(page){
        for(const item of page.items){
          const entry=document.createElement('button');
          entry.className='source-item';entry.dataset.quiz=item.id;
          entry.textContent=item.titles+' · '+item.total+'문제 · '+(states[item.state]||'');
          on(entry,()=>open(item.id));
          list.append(entry);
        }
        cursor=page.next;older.hidden=!cursor;
      }
      appendHistory(history);
      if(!history.items.length)list.textContent='아직 만든 퀴즈가 없습니다.';
      on(older,async()=>{
        const page=await request('quizzes?before='+cursor);
        if(!live(list))return;
        const last=list.lastElementChild;
        appendHistory(page);
        last?.nextElementSibling?.focus();
      });
      const form=panel.querySelector('form'),submit=form.querySelector('#quiz-create');
      const selected=name=>Array.from(form.querySelectorAll(`[name="${name}"]:checked`),el=>el.value);
      const update=()=>{
        const types=selected('kind'),total=Number(form.elements.total.value),count=selected('doc').length;
        const split=types.map((t,i)=>kinds[t]+' '+(Math.floor(total/types.length)+Number(i<total%types.length))+'개');
        form.querySelector('#quiz-counts').textContent='자료 '+count+'건 · '+(split.join(' / ')||'유형을 선택하세요.');
        submit.disabled=!count || !types.length || !form.elements.consent.checked || count>100;
        if(count>100)form.querySelector('#quiz-counts').textContent+=' · 한 번에 최대 100건까지 선택하세요.';
      };
      let pending=null,busy=false;
      form.onchange=()=>{if(!busy){pending=null;update();}};
      update();
      if(selection){
        const notice=document.createElement('p');
        notice.className='quiz-error';notice.tabIndex=-1;notice.setAttribute('role','alert');
        notice.textContent='자료 목록을 갱신했습니다. 선택된 자료의 최신 버전을 확인한 뒤 전송에 다시 동의해 주세요.';
        form.prepend(notice);notice.focus();
      }
      form.onsubmit=async e=>{
        e.preventDefault();if(busy||submit.disabled)return;
        const ids=new Set(selected('doc'));
        pending??={key:crypto.randomUUID(),scope:docs.filter(d=>ids.has(d.id)).map(d=>({id:d.id,revision:d.revision})),
          types:selected('kind'),total:Number(form.elements.total.value),consent:form.elements.consent.checked};
        busy=true;for(const field of form.querySelectorAll('fieldset'))field.disabled=true;
        form.elements.consent.disabled=true;submit.disabled=true;
        try{const q=await request('quizzes','POST',pending);if(live(form))await open(q.id);}
        catch(err){
          if(!live(form))return;
          if(err.status===409)await home(pending);
          else showError(err.message);
        }
        finally{if(live(form)){busy=false;for(const field of form.querySelectorAll('fieldset'))field.disabled=false;form.elements.consent.disabled=false;update();}}
      };
    }catch(err){if(live(loading))loading.textContent=err.message;}
  }

  async function open(id,round){
    const panel=screen('자료 마스터','퀴즈와 풀이 기록','<p id="quiz-status" role="status">불러오는 중…</p>'+button('quiz-home','자료 선택으로'));
    on(panel.querySelector('#quiz-home'),home);
    async function poll(){
      if(!live(panel))return;
      try{
        const q=await request('quizzes/'+id+(round?'?round='+round:''));
        if(!live(panel))return;
        if(q.status==='open')return solve(q);
        if(q.status==='done')return result(q);
        panel.querySelector('#quiz-status').textContent=states[q.status]+' · '+(q.error||'창을 닫아도 처리됩니다.');
        if(q.status==='failed')offerRegeneration(panel,q);
        if(q.status==='grade_error'){
          panel.insertAdjacentHTML('beforeend',button('quiz-regrade','구독으로 다시 채점'));
          on(panel.querySelector('#quiz-regrade'),async()=>{await request(path(q)+'/regrade','POST');if(live(panel))await open(id,q.round);});
        }
        if(['queued','generating','grading','marking'].includes(q.status))setTimeout(poll,1000);
      }catch(err){if(live(panel))panel.querySelector('#quiz-status').textContent=err.message;}
    }
    await poll();
  }
  function offerRegeneration(panel,q){
    const split=Object.entries(q.counts).map(([k,n])=>kinds[k]+' '+n+'개').join(' / ');
    panel.querySelector('#quiz-home').insertAdjacentHTML('beforebegin',`<ul>${q.scope.map(d=>`<li>${esc(d.title||'자료')} · 버전 ${d.revision}</li>`).join('')}</ul>
      <p>${q.total}문제 · ${split}</p><label class="quiz-consent"><input id="quiz-retry-consent" type="checkbox">
      같은 버전의 자료를 다시 전송하는 데 동의합니다. 구독 사용량이 적용됩니다.</label>
      <button type="button" class="primary" id="quiz-regenerate" disabled>같은 설정으로 다시 출제</button>`);
    const consent=panel.querySelector('#quiz-retry-consent'),retry=panel.querySelector('#quiz-regenerate');
    consent.onchange=()=>{retry.disabled=!consent.checked;};
    on(retry,async()=>{
      consent.disabled=true;
      try{
        await request('quizzes/'+q.id+'/regenerate','POST',{generation:q.generation,consent:consent.checked});
        if(live(panel))await open(q.id);
      }catch(err){
        if(live(panel) && err.status===409)await home({scope:q.scope,types:Object.keys(q.counts),total:q.total});
        else throw err;
      }finally{consent.disabled=false;}
    });
  }
  const path=q=>`quizzes/${q.id}/attempts/${q.round}`;
  const draftKey=q=>'archive.quiz.'+q.id+'.'+q.round;
  function solve(q){
    let draft={};
    try{draft=JSON.parse(sessionStorage.getItem(draftKey(q))||'{}');}catch{}
    const essay=q.questions.some(x=>x.type==='essay');
    const fields=q.questions.map((item,i)=>{
      const name='q'+item.id,value=draft[item.id]||'';
      const input=item.type==='choice'?item.choices.map(c=>`<label class="quiz-choice"><input type="radio" name="${name}" value="${esc(c)}" ${value===c?'checked':''}> ${esc(c)}</label>`).join(''):
        item.type==='short'?`<input type="text" aria-label="${i+1}번 단답" name="${name}" maxlength="4000" value="${esc(value)}">`:
        `<textarea aria-label="${i+1}번 서술" name="${name}" maxlength="4000">${esc(value)}</textarea>`;
      return `<fieldset class="quiz-question" data-qid="${item.id}" data-kind="${item.type}"><legend>${i+1}. ${kinds[item.type]}</legend><p>${esc(item.prompt)}</p>${input}</fieldset>`;
    }).join('');
    const panel=screen(q.round===1?'자료 마스터 · 퀴즈 풀기':'자료 마스터 · 오답 다시 풀기',
      `${q.round}회차 · ${q.questions.length}문제 · 답하지 않은 문항은 오답으로 기록됩니다.`,
      `${q.round>1?button('quiz-prior','이전 회차 결과'):''}<form id="quiz-take">${fields}${essay?'<label class="quiz-consent"><input type="checkbox" name="grade-consent" aria-describedby="quiz-consent-error"> 작성한 서술형 답안과 문제·근거를 구독으로 보내 기준별로 채점합니다.</label><p class="quiz-error" id="quiz-consent-error" role="alert"></p>':''}
      <button class="primary" id="quiz-submit">제출하고 채점</button></form>`);
    const form=panel.querySelector('form');
    const consentField=form.elements['grade-consent'],consentError=form.querySelector('#quiz-consent-error');
    if(consentField)consentField.onchange=()=>{consentError.textContent='';consentField.removeAttribute('aria-invalid');};
    if(q.round>1)on(panel.querySelector('#quiz-prior'),()=>open(q.id,q.round-1));
    const values=()=>Object.fromEntries(q.questions.map(item=>[item.id,form.elements['q'+item.id].value||'']));
    form.oninput=()=>{try{sessionStorage.setItem(draftKey(q),JSON.stringify(values()));}catch{}};
    form.onsubmit=async e=>{
      e.preventDefault();
      const b=form.querySelector('#quiz-submit');if(b.disabled)return;
      panel.querySelector('#quiz-message').textContent='';
      const answers=values(),consent=!!consentField?.checked;
      if(!consent && q.questions.some(i=>i.type==='essay' && answers[i.id].trim())){
        consentError.textContent='서술형 답안을 채점하려면 전송에 동의해 주세요.';
        consentField.setAttribute('aria-invalid','true');consentField.focus();return;
      }
      const controls=[...form.querySelectorAll('fieldset, input[name="grade-consent"], button'),panel.querySelector('#quiz-prior')].filter(Boolean);
      controls.forEach(el=>{el.disabled=true;});
      b.textContent='제출 중…';form.setAttribute('aria-busy','true');
      try{
        await request(path(q)+'/submit','POST',{answers,consent});
        try{sessionStorage.removeItem(draftKey(q));}catch{}
        if(live(form))await open(q.id,q.round);
      }catch(err){if(live(form))showError(err.message);}
      finally{if(live(form)){
        controls.forEach(el=>{el.disabled=false;});
        b.textContent='제출하고 채점';form.removeAttribute('aria-busy');
      }}
    };
  }
  function result(q){
    const wrong=q.questions.length-q.score;
    const rows=q.questions.map((item,i)=>`<section class="quiz-question" data-result="${item.id}"><h3>${i+1}. ${esc(item.prompt)}</h3>
      <p class="quiz-verdict ${item.correct?'right':'wrong'}">${item.correct?'정답':'오답'} · ${kinds[item.type]}</p>
      <p>내 답 · ${esc(item.given||'미응답')}<br>${item.type==='essay'?'모범 답안':'정답'} · ${esc(item.answer)}</p>
      ${item.criteria?`<ul>${item.criteria.map((c,j)=>`<li>${item.met[j]?'충족':'보완'} · ${esc(c)}</li>`).join('')}</ul>`:''}
      <p><strong>해설</strong> · ${esc(item.explanation)}</p>
      <button class="source-item" data-proof="${item.id}">${esc(item.source.title)} · ${esc(item.source.label)} · “${esc(item.source.quote)}”</button></section>`).join('');
    const panel=screen('자료 마스터 · 채점 결과',`${q.round}회차 · ${q.questions.length}문제 중 ${q.score}개 정답`,
      `<div class="quiz-toolbar">${wrong?button('quiz-retry','오답 '+wrong+'개 다시 풀기'):''}${q.round>1?button('quiz-prior','이전 회차 결과'):''}${button('quiz-home','자료 선택으로')}</div>${rows}`);
    on(panel.querySelector('#quiz-home'),home);
    if(q.round>1)on(panel.querySelector('#quiz-prior'),()=>open(q.id,q.round-1));
    if(wrong)on(panel.querySelector('#quiz-retry'),async()=>{
      const next=await request(path(q)+'/retry','POST');if(live(panel))await open(q.id,next.round);
    });
    for(const b of panel.querySelectorAll('[data-proof]'))on(b,async()=>{
      const s=q.questions.find(item=>item.id===Number(b.dataset.proof)).source;
      await evidence({...s,location:s.seq?{seq:s.seq}:null},()=>result(q),b);
    });
  }
  return home;
}
