// Shared by settings and the summary panel. Only an explicit summary click sends memo content.
export function createPlanUI({escape, openModal, showOriginal, summarizeSaved}) {
  const usage = '<a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">ChatGPT 사용량 관리</a>';
  const link = '<a class="task-button" href="/connect.html" target="_blank" rel="noopener noreferrer">Continue with ChatGPT</a>';
  const local = location.protocol === 'http:' && location.hostname === '127.0.0.1';
  const inFlight = new Map();

  async function api(path, data) {
    const init = {cache: 'no-store'};
    if (data !== undefined) {
      const state = await api('status');
      Object.assign(init, {method:'POST', headers:{'Content-Type':'application/json','X-Archive-CSRF':state.csrf},
        body: JSON.stringify(data)});
    }
    const response = await fetch('/api/ai/' + path, init);
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Docker 앱에서 다시 열어 주세요.');
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || '요청을 처리하지 못했습니다. 연결 상태를 확인하세요.');
    return payload;
  }

  async function controls(panel, onRun) {
    const set = html => { if (panel.isConnected) panel.innerHTML = html; };
    if (!local) { set('구독 연결은 127.0.0.1의 Docker 앱에서 사용할 수 있습니다.'); return; }
    async function update() {
      set('<p role="status">계정 상태 확인 중…</p>');
      try {
        const state = await api('status');
        if (!panel.isConnected) return;
        if (!state.permitted) {
          set('<p>' + (state.connected ? '로그인됨 · 플랜 사용 권한 승인 필요' : 'ChatGPT 미연결') + '</p>' + link +
              ' <button class="task-button" data-refresh>연결 확인</button>');
          panel.querySelector('[data-refresh]').onclick = update;
          if (!state.connected) return;
        } else {
          set('<p>ChatGPT 연결됨 · 플랜 사용 승인</p><p role="status" data-catalog>모델 목록을 확인하고 있습니다.</p>');
        }
        if (!onRun) {
          panel.insertAdjacentHTML('beforeend',' <button class="task-button" data-disconnect>연결 해제</button>');
          panel.querySelector('[data-disconnect]').onclick = async e => {
            e.target.disabled = true;
            try {
              const result = await api('disconnect', {});
              await update();
              if (!result.revoked) panel.insertAdjacentHTML('beforeend','<p>로컬 연결을 해제했습니다. ChatGPT 설정에서 앱 연결을 확인하세요.</p>');
            } catch (err) { set(escape(err.message)); }
          };
        }
        if (!state.permitted) return;
        const catalog = panel.querySelector('[data-catalog]');
        try {
          const {models} = await api('models');
          if (!catalog.isConnected) return;
          if (!models.length) { catalog.textContent = '이 계정에서 선택 가능한 모델이 없습니다.'; return; }
          catalog.outerHTML = '<label>요약 모델 <select data-model>' + models.map(m =>
            '<option value="'+escape(m.slug)+'" '+(m.slug === state.model?'selected':'')+'>'+escape(m.name)+'</option>').join('') +
            '</select></label> <button class="task-button" data-confirm>' + (onRun?'이 메모 보내고 요약':'모델 저장') + '</button>' +
            '<p role="status" data-result></p>';
          panel.querySelector('[data-confirm]').onclick = async e => {
            const button=e.currentTarget, result=panel.querySelector('[data-result]');
            const model=panel.querySelector('[data-model]').value;
            button.disabled = true;
            try {
              if (onRun) await onRun(model);
              else { await api('model', {model}); result.textContent = '요약 모델을 저장했습니다.'; }
            } catch(err) { result.textContent = err.message; }
            finally { button.disabled=false; }
          };
          if (state.lastSuccess) panel.querySelector('[data-result]').textContent =
            '마지막 요약 성공 · '+new Date(state.lastSuccess*1000).toLocaleString('ko-KR');
        } catch(err) { if(catalog.isConnected) catalog.textContent=err.message; }
      } catch(err) { set('<p role="alert">'+escape(err.message)+'</p>'); }
    }
    await update();
  }

  function showMemo(doc) {
    const sourceText=doc.text;
    openModal('메모 요약',escape(doc.title),'<div id="plan-summary"></div>');
    const panel=document.querySelector('#plan-summary');
    function result(answer) {
      panel.innerHTML='<p class="answer-label">ChatGPT 구독 · '+escape(answer.model)+'</p><p class="reading"></p><button class="source-item">↗ 메모 원문 보기</button>';
      panel.querySelector('.reading').textContent=answer.summary;
      panel.querySelector('button').onclick=()=>showOriginal(doc.id);
    }
    if (doc.planSummary && (doc.durable ? doc.planSummary.revision===doc.revision : doc.planSummary.body===sourceText)) {result(doc.planSummary);return;}
    async function run(model) {
      panel.innerHTML='<p role="status">ChatGPT가 메모를 요약하고 있습니다…</p>';
      let task=inFlight.get(doc.id)?.get(sourceText);
      if (!task) {
        if (!inFlight.has(doc.id)) inFlight.set(doc.id,new Map());
        const pending = inFlight.get(doc.id);
        task=(doc.durable ? summarizeSaved(doc,model) : api('summary',{body:sourceText,model})).then(answer=>{
          if(doc.text===sourceText) doc.planSummary={...answer,body:sourceText,revision:doc.revision};
          return answer;
        }).finally(()=>{ pending.delete(sourceText); if (!pending.size) inFlight.delete(doc.id); });
        pending.set(sourceText,task);
      }
      try {
        const answer=await task;
        if(panel.isConnected && doc.text===sourceText) result(answer);
      } catch(err) {
        if(panel.isConnected) {
          panel.innerHTML='<p role="alert">'+escape(err.message)+'</p>'+usage+' <button class="task-button">다시 열기</button>';
          panel.querySelector('button').onclick=()=>showMemo(doc);
        }
      }
    }
    if(inFlight.get(doc.id)?.has(sourceText)) {void run();return;}
    panel.innerHTML='<p>이 메모의 본문만 OpenAI에 보냅니다. 선택한 모델이 내 ChatGPT 플랜의 사용량을 사용합니다.</p><div class="plan-controls"></div>'+usage;
    void controls(panel.querySelector('.plan-controls'),run);
  }
  return {controls, showMemo, local};
}
