export const aiLabels = {local:'로컬 전용', idle:'미요청', queued:'분석 대기', running:'분석 중',
  done:'정리 완료', auth:'재연결 필요', limited:'한도 대기', uncertain:'완료 확인 필요',
  failed:'분석 실패', obsolete:'버전 또는 허용 범위 변경', cancelled:'전송 취소'};

export function visualStatus(v){
  const labels={local:'전송 꺼짐',queued:'대기',reading:'읽는 중',blocked:'다시 시도 필요',done:'완료'};
  return '이미지 판독 '+labels[v.state]+' · '+v.done+'/'+v.total+'쪽';
}

export function analysisUI({request, modal, esc, groups, refresh, toast, showEvidence}) {
  const find = s=>document.querySelector(s);
  const open = el=>el.isConnected && find('#modal').open;
  let serial = 0;
  async function guard(button, action) {
    button.disabled=true;
    try { await action(); }
    catch(e) { toast(e.message); }
    finally { if(button.isConnected)button.disabled=false; }
  }
  function controls(doc) {
    const permitted=!!doc.allowed;
    const options=groups.map(g=>`<option value="${g.id}" ${doc.pin===g.id?'selected':''}>${esc(g.short)}</option>`).join('');
    const retry=['done','auth','limited','uncertain','failed'].includes(doc.aiState) && permitted;
    const v=doc.visual;
    const visual=v?`<section class="ai-policy"><h3>이미지 판독</h3><p>${visualStatus(v)}</p>
      <button class="task-button" data-visual-policy="${doc.id}" aria-pressed="${!!v.allowed}">${v.allowed?'이미지 전송 끄기':'이 자료의 이미지를 내 구독으로 보내기'}</button>
      ${v.state==='blocked'?`<p>${esc(v.error)} 재시도 시 구독 사용량이 추가될 수 있습니다.</p><button class="task-button" data-visual-retry="${doc.id}">미완료 쪽 다시 읽기</button>`:''}</section>`:'';
    return `${visual}<section class="ai-policy"><h3>AI 정리 <small>${esc(aiLabels[doc.aiState]||'미요청')}</small></h3>
      ${doc.hasText?`<button class="task-button" data-permission="${doc.id}" aria-pressed="${permitted}">${permitted?'자동 정리 끄기':'이 자료의 본문 전송·자동 정리 허용'}</button>`:''}
      ${retry?`<button class="task-button" data-reanalyze="${doc.id}">구독으로 다시 분석</button>`:''}
      ${doc.aiError?'<p>'+esc(doc.aiError)+'</p>':''}
      ${doc.aiState==='uncertain'?'<p>이전 요청이 구독 사용량에 반영됐을 수 있습니다.</p>':''}
      ${doc.analysis?`<button class="link-button" data-grounded="${doc.id}">요약과 근거 보기</button>`:''}
      <label>주제 고정 <select data-pin="${doc.id}"><option value="">AI 분류 따르기</option>${options}</select></label></section>`;
  }
  function present(title, description, result, back) {
    const items=result.claims.map((c,i)=>`<p>${esc(c.text)}</p><button class="source-item" data-evidence="${i}">↗ ${esc(c.title||'원문')} · 버전 ${c.revision} · ${esc(c.location?.label||'본문 구절 '+c.passage)} · “${esc(c.quote.slice(0,70))}”</button>`).join('');
    modal(title,description,`<div class="answer-text">${items||'<p>선택한 자료에서 답을 뒷받침할 근거를 찾지 못했습니다.</p>'}</div>
      <p class="modal-note">사용 ${result.included}건 · 제외 ${result.excluded}건 · 일부 본문 사용 ${result.partial}건${result.model?' · '+esc(result.model):''}</p>`);
    for(const button of document.querySelectorAll('[data-evidence]')) {
      button.onclick=()=>guard(button,()=>showEvidence(result.claims[Number(button.dataset.evidence)],back,button));
    }
  }
  function grounded(doc) {
    const again=()=>grounded(doc);
    present('요약과 근거',esc(doc.title)+' · 버전 '+doc.revision,doc.analysis,again);
  }
  function watch(id) {
    const run=++serial;
    modal('질문과 요약','선택한 자료의 본문에서 근거를 확인합니다.','<p id="analysis-progress" role="status">분석 상태 확인 중</p>');
    const box=find('#analysis-progress');
    const check=async()=>{
      if(run!==serial || !open(box))return;
      try {
        const data=await request('analyses/'+id);
        if(!open(box))return;
        if(data.state==='done') {
          present('질문과 요약',esc(data.question||'선택한 자료 요약'),data.result,()=>watch(id)); return;
        }
        box.textContent=(aiLabels[data.state]||data.state)+(data.error?' · '+data.error:'');
        if(['queued','running'].includes(data.state)) {
          setTimeout(check,700);
        } else if(['failed','uncertain','limited','auth'].includes(data.state)) {
          const retry=document.createElement('button');
          retry.className='subtle';retry.textContent='내 구독으로 다시 요청';
          if(data.state==='uncertain')box.append(' 다시 요청하면 구독 사용량이 추가로 쓰일 수 있습니다.');
          box.after(retry);
          retry.onclick=()=>guard(retry,async()=>{await request('analyses/'+id+'/retry','POST');if(open(retry))watch(id);});
        }
      } catch(e) { if(open(box))box.textContent=e.message; }
    };
    void check();
  }
  function scope(docs,{query='',singleDocument=false}={}) {
    const eligible=docs.filter(d=>d.allowed && d.hasText);
    const selected=singleDocument?docs[0]:null;
    const consent=selected && (!selected.hasText?'이 자료에는 전송할 본문이 없습니다.':
      selected.allowed?'이 자료의 본문 전송을 허용했습니다.':'질문하려면 자료 상세에서 본문 전송을 허용하세요.');
    modal(selected?'이 자료에 질문하기':'이 공간에 질문하기',
      selected?esc(selected.title):'현재 검색·필터 범위에서 허용한 본문을 사용합니다.',
      `<p>선택 ${docs.length}건 · 전송 대상${selected?'':' 최대'} ${Math.min(6,eligible.length)}건 · 제외 ${docs.length-Math.min(6,eligible.length)}건</p>
      <label for="scope-question">질문</label><textarea id="scope-question" maxlength="1000" placeholder="비워 두면 ${selected?'이 자료를':'이 범위를'} 요약합니다.">${esc(query)}</textarea>
      <button class="primary" id="send-question" ${eligible.length?'':'disabled'}>내 구독으로 질문·요약</button>
      <p class="modal-note">${selected?consent:'본문 전송을 허용한 자료 중 앞의 6건을 사용합니다.'} 긴 본문에서는 관련 구절을 골라 보냅니다.</p>
      <h3>${selected?'자료함의 최근 질문과 요약':'최근 질문과 요약'}</h3><div id="analysis-history"></div>`);
    const button=find('#send-question'), field=find('#scope-question'), history=find('#analysis-history');
    let submission;
    button.onclick=()=>guard(button,async()=>{
      const question=field.value.trim();
      if(!submission || submission.question!==question)submission={key:crypto.randomUUID(),question,scope:docs.map(d=>({id:d.id,revision:d.revision}))};
      const {id}=await request('analyses','POST',submission);
      if(open(button))watch(id);
    });
    request('analyses').then(({items})=>{
      if(!open(history))return;
      history.innerHTML=items.map(r=>`<button class="source-item" data-history="${esc(r.id)}">${esc(r.question||'공간 요약')} · ${esc(aiLabels[r.state])}</button>`).join('') || '<p>저장된 질문이 없습니다.</p>';
      for(const button of history.querySelectorAll('button'))button.onclick=()=>watch(button.dataset.history);
    }).catch(e=>{if(open(history))history.textContent=e.message;});
  }
  async function change(el, path, body, method='PUT') {
    await guard(el,async()=>{await request(path,method,body);await refresh();});
  }
  return {controls,grounded,scope,change};
}
