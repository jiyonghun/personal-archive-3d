export function sourceUI({request,modal,esc,toast}){
  function colName(number){
    let name='';
    while(number>0){
      number--;
      name=String.fromCharCode(65+number%26)+name;
      number=Math.floor(number/26);
    }
    return name;
  }
  function highlight(text,spans){
    if(!spans.length)return esc(text);
    const chars=Array.from(text), parts=[];
    let end=0;
    for(const [start,stop] of spans){
      parts.push(esc(chars.slice(end,start).join('')), '<mark>'+esc(chars.slice(start,stop).join(''))+'</mark>');
      end=stop;
    }
    parts.push(esc(chars.slice(end).join('')));
    return parts.join('');
  }
  function spreadsheet(view){
    const t=view.target;
    const values=new Map(view.context.map(c=>[c.row_no+','+c.col_no,c.text]));
    const rowStart=Math.max(1,t.row_no-2),colStart=Math.max(1,t.col_no-2);
    const maxCol=view.type==='XLS'?256:16384, maxRow=view.type==='XLS'?65536:1048576;
    const cols=Array.from({length:Math.min(maxCol,t.col_no+2)-colStart+1},(_,i)=>i+colStart);
    const rows=[];
    for(let r=rowStart;r<=Math.min(maxRow,t.row_no+2);r++){
      rows.push(`<tr><th scope="row">${r}</th>${cols.map(c=>{
        const selected=r===t.row_no && c===t.col_no;
        const value=values.get(r+','+c)||'';
        return `<td ${selected?'class="source-selected" data-current=""':''}>${selected?highlight(value,view.highlights.text):esc(value)}</td>`;
      }).join('')}</tr>`);
    }
    return `<div class="source-grid"><table><caption>${esc(t.sheet)}</caption><thead><tr><th></th>${cols.map(c=>'<th scope="col">'+colName(c)+'</th>').join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  }
  function paragraphs(view){
    return view.context.map(p=>`<section class="source-paragraph ${p.seq===view.target.seq?'source-selected':''}" ${p.seq===view.target.seq?'data-current=""':''}>
      <small>${esc(p.label)}</small><p>${p.seq===view.target.seq?highlight(p.text,view.highlights.text):esc(p.text)}</p></section>`).join('');
  }
  function conversation(view){
    return '<ol class="chat-context" aria-label="앞뒤 대화">'+view.context.map(p=>{
      const selected=p.seq===view.target.seq;
      const time=p.clock?`<time datetime="${esc(p.day)}T${esc(p.clock)}">${esc(p.day)} ${esc(p.clock)}</time>`:`${esc(p.day)} · 시간 미표기`;
      return `<li class="source-paragraph chat-message ${selected?'source-selected':''}" ${selected?'data-current aria-current="true"':''}>
        <div class="chat-meta"><strong>${esc(p.sender||'시스템 알림')}</strong> ${time}</div>
        <p>${selected?highlight(p.text,view.highlights.text):esc(p.text)}</p></li>`;
    }).join('')+'</ol>';
  }
  async function show(id,revision,seq,terms=[],back=null,citation=null){
    const path='documents/'+id+'/versions/'+revision+'/locations/'+seq;
    modal('원문 위치','원본을 여는 중입니다.','<p id="source-loading" role="status">불러오는 중…</p>');
    const marker=document.querySelector('#source-loading');
    try{
      const view=terms.length?await request(path,'POST',{terms}):await request(path);
      if(!marker.isConnected || !document.querySelector('#modal').open)return;
      const target=view.target;
      let contents;
      if(['PDF','IMAGE','PPTX'].includes(view.type)){
        const visual=view.visual;
        const reading=visual?`<section class="source-paragraph" data-current><small>구독 판독문 · ${esc(visual.model)}</small><p>${highlight(visual.transcription,view.highlights.transcription)}</p><small>이미지 설명</small><p>${highlight(visual.description,view.highlights.description)}</p></section>`:'';
        contents=`<img class="source-page" src="/api/${path}/${view.type==='IMAGE'?'image':'page.png'}" alt="${esc(target.label)}">
          ${target.text?`<p class="source-paragraph" data-current>${highlight(target.text,view.highlights.text)}</p>`:''}
          ${reading||(!target.text && view.type!=='PPTX'?'<p>저장된 판독문이 없습니다.</p>':'')}`;
      }else if(view.type==='KAKAO')contents=conversation(view);
      else contents=target.col_no?spreadsheet(view):paragraphs(view);
      const web=view.web, video=view.video;
      const sourceLink=web?`<section class="web-origin"><small>저장 시각 · ${esc(new Date(web.captured).toLocaleString('ko-KR'))}</small>
        <span>${esc(web.url)}</span>${video?`<small>${esc(video.language)} · ${video.generated?'자동 생성 자막':'제공 자막'}</small>`:''}</section>`:'';
      const chat=view.type==='KAKAO';
      modal(chat?'카카오톡 대화':video?'저장한 영상 자막':web?'저장 당시 기사':'원문 위치',esc(view.title)+' · 버전 '+revision,`<header class="source-bar ${web?'web-toolbar':''}"><strong id="source-label">${esc(target.label)}</strong>
        ${web?`<a id="web-original" class="task-button" href="${esc(video?video.playUrl:web.url)}" target="_blank" rel="noopener noreferrer">${video?'이 시점 재생 ↗':'원문 링크 열기 ↗'}</a>`:''}
        <button class="task-button" id="source-prev" ${view.previous?'':'disabled'}>이전 ${chat?'메시지':video?'자막':'위치'}</button>
        <button class="task-button" id="source-next" ${view.next?'':'disabled'}>다음 ${chat?'메시지':video?'자막':'위치'}</button></header>
        ${sourceLink}${contents}<div class="source-footer"><a class="subtle" href="/api/documents/${id}/original" download>${video?'영상 페이지 HTML 내려받기':web?'저장 당시 HTML 내려받기':'원본 내려받기'}</a>
        ${view.hasEditedText?`<a class="subtle" href="/api/documents/${id}/latest-edit" download>최신 편집본 내려받기</a>`:''}
        ${back?'<button class="subtle" id="source-back">돌아가기</button>':''}</div>`);
      if(view.type==='HWPX'||chat||web)document.querySelector('#modal [data-current]')?.scrollIntoView({block:'nearest'});
      const move=n=>show(id,revision,n,terms,back,citation);
      document.querySelector('#source-prev').onclick=()=>move(view.previous);
      document.querySelector('#source-next').onclick=()=>move(view.next);
      const img=document.querySelector('.source-page');
      if(img)img.onerror=()=>{img.replaceWith(document.createTextNode('페이지 이미지를 열 수 없습니다. 원본을 내려받아 확인하세요.'));};
      if(back)document.querySelector('#source-back').onclick=back;
    }catch(err){
      if(!marker.isConnected || !document.querySelector('#modal').open)return;
      if(err.status===404 && citation)savedCitation(citation,back);
      else marker.textContent=err.message;
    }
  }
  const tokens=query=>query.normalize('NFC').replace(/찾아줘|보여줘|알려줘|검색해줘|저장한|지난번/g,'').trim().split(/\s+/).filter(Boolean);
  function button(id,hit){
    return `<button class="source-hit" data-loc-doc="${id}" data-rev="${hit.revision}" data-loc="${hit.seq}"><b>${esc(hit.label)}</b> ${esc(hit.excerpt)}</button>`;
  }
  function hits(id,locations){
    if(!locations?.length)return '';
    return '<div class="source-hits">'+locations.map(h=>button(id,h)).join('')+
      (locations[0].total>locations.length?`<button class="link-button" data-all-locs="${id}">일치 위치 ${locations[0].total}개 모두 보기</button>`:'')+'</div>';
  }
  async function all(id,query,offset=0){
    modal('일치한 원문 위치',esc(query),'<p id="matches-loading">불러오는 중…</p>');
    const marker=document.querySelector('#matches-loading');
    try{
      const {items}=await request('documents/'+id+'/matches?offset='+offset,'POST',{query});
      if(!marker.isConnected||!document.querySelector('#modal').open)return;
      const total=items[0]?.total||0;
      modal('일치한 원문 위치',esc(query)+' · '+total+'개',items.map(h=>button(id,h)).join('')+
        `<div class="source-footer"><button id="matches-prev" class="task-button" ${offset?'':'disabled'}>이전 20개</button><button id="matches-next" class="task-button" ${offset+items.length<total?'':'disabled'}>다음 20개</button></div>`);
      document.querySelector('#matches-prev').onclick=()=>all(id,query,Math.max(0,offset-20));
      document.querySelector('#matches-next').onclick=()=>all(id,query,offset+20);
      for(const el of document.querySelectorAll('#modal [data-loc]'))el.onclick=e=>{
        e.stopPropagation();void show(id,Number(el.dataset.rev),Number(el.dataset.loc),tokens(query),()=>all(id,query,offset));
      };
    }catch(err){if(marker.isConnected){marker.textContent=err.message;toast(err.message);}}
  }
  function savedCitation(c,back){
    modal('기록에 남은 인용',esc(c.title)+' · 버전 '+c.revision,
      `<p>이 버전의 원문을 자료함에서 찾을 수 없습니다.</p><blockquote class="reading">${esc(c.quote)}</blockquote><button class="subtle" id="answer-back">돌아가기</button>`);
    document.querySelector('#answer-back').onclick=back;
  }
  async function evidence(c,back,button){
    if(!c.doc){savedCitation(c,back);return;}
    if(c.location){
      await show(c.doc,c.revision,c.location.seq,[c.quote],back,c);return;
    }
    let version;
    try{
      version=await request(`documents/${c.doc}/versions/${c.revision}/content`);
    }catch(err){
      if(err.status!==404)throw err;
      if(button.isConnected && document.querySelector('#modal').open)savedCitation(c,back);
      return;
    }
    if(!button.isConnected || !document.querySelector('#modal').open)return;
    let start=0, points=0;
    for(const char of version.body) {
      if(points===c.start)break;
      start+=char.length;points++;
    }
    const end=start+c.quote.length, quote=version.body.slice(start,end);
    if(quote!==c.quote)throw new Error('인용과 저장된 본문이 일치하지 않습니다.');
    modal('인용 원문',esc(version.title)+' · 버전 '+c.revision,
      `<div class="reading">${esc(version.body.slice(0,start))}<mark id="evidence-mark">${esc(quote)}</mark>${esc(version.body.slice(end))}</div><button class="subtle" id="answer-back">돌아가기</button>`);
    document.querySelector('#evidence-mark').scrollIntoView({block:'center'});
    document.querySelector('#answer-back').onclick=back;
  }
  return {show,hits,all,tokens,evidence};
}
