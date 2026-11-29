import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ico=name=>`<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const groups=[
 {id:'brand',name:'브랜드 & 디자인',short:'브랜드',color:'#afdcc9',pos:[-29,16,2],desc:'브랜드의 이야기와 디자인의 단서를 모은 공간'},
 {id:'work',name:'회사 & 프로젝트',short:'회사 업무',color:'#90b9ed',pos:[29,18,-8],desc:'회의에서 실행까지, 프로젝트의 맥락이 이어지는 공간'},
 {id:'school',name:'학교 & 리서치',short:'학교 자료',color:'#c4adea',pos:[-9,-5,20],desc:'배운 내용과 새롭게 발견한 질문을 연결하는 공간'},
 {id:'life',name:'생활 & 기록',short:'생활 기록',color:'#e5bd91',pos:[33,-15,8],desc:'필요할 때 다시 꺼내볼 생활 속 기록'},
 {id:'idea',name:'아이디어 & 메모',short:'아이디어',color:'#83ccda',pos:[-39,-14,-13],desc:'아직 정리되지 않은 생각도 기억할 수 있는 공간'},
 {id:'inbox',name:'새로 넣은 자료',short:'새 자료',color:'#a0aabb',pos:[7,31,-26],desc:'이 브라우저 세션에서 추가한 자료. 서버에는 전송되지 않습니다.'}
];
const seeds=[
 ['brand','성수 로컬 브랜드 리브랜딩 사례','PDF','2026-11-06','브랜딩,리브랜딩,성수,브랜드 사례','지역의 정체성을 패키지와 매장 경험에 연결한 브랜드 사례입니다. 색상보다 먼저 고객이 기억할 한 문장을 정했습니다.','1. 프로젝트 배경\n성수의 작은 로컬 브랜드를 위한 리브랜딩 사례를 정리했습니다.\n\n2. 핵심 전략\n지역의 정체성을 패키지와 매장 경험에 연결합니다. 고객이 기억할 한 문장을 먼저 정한 뒤 색상과 서체를 선택합니다.\n\n3. 적용 아이디어\n매장 안내문과 온라인 소개 문구를 같은 말투로 정리합니다.','p. 3 · 핵심 전략'],
 ['brand','붉은 패키지 레퍼런스 모음','IMAGE','2026-11-05','빨간색,붉은색,패키지,브랜드 사례','따뜻한 붉은색과 큰 타이포그래피가 돋보이는 패키지 참고 자료입니다.','이미지 예시 설명\n붉은 패키지 표면에 간결한 브랜드명을 크게 배치합니다. 크림색 배경과 붉은 상자를 대비시킨 디자인 참고 기록입니다.','이미지 설명 · 예시'],
 ['brand','브랜드 톤앤매너 가이드','DOCX','2026-10-29','브랜드,말투,카피,가이드','친근한 설명과 구체적인 약속을 사용하는 브랜드 문장 가이드입니다.','브랜드 문장은 짧고 구체적으로 씁니다. 고객의 행동을 돕는 표현을 사용하며 추상적인 수식은 줄입니다. 제품 소개와 안내 문구에 같은 말투를 적용합니다.','문단 2'],
 ['brand','지속 가능한 포장 디자인','URL','2026-10-24','포장,패키지,지속 가능,디자인','포장 재료와 재사용 경험을 함께 설계한 사례를 모았습니다.','포장 재료를 줄이는 것과 고객이 다시 사용하는 경험을 함께 설계합니다. 분리배출 방법을 눈에 띄는 위치에 안내합니다.','본문 1'],
 ['brand','카페 사인과 공간 인테리어','IMAGE','2026-10-17','카페,인스타,공간,인테리어','차분한 공간과 읽기 쉬운 사인 시스템에 관한 시각 참고 자료입니다.','자연광을 활용한 카페 공간. 입구 사인과 메뉴판은 같은 서체와 색상 체계를 사용합니다.','이미지 설명 · 예시'],
 ['work','웹사이트 개편 킥오프 회의록','DOCX','2026-11-07','회의록,홈페이지,개편,프로젝트','프로젝트 목표를 자료 탐색 시간 단축으로 합의했습니다. 검색과 정보 구조를 먼저 검증하기로 했습니다.','회의 일시: 2026년 11월 7일\n안건: 홈페이지 개편\n결정 사항: 자료 탐색 시간을 줄이는 방향으로 검색과 정보 구조를 우선 검증합니다.\n후속 작업: 대표 사용자 질문을 모으고 시제품에서 검색 흐름을 검토합니다.','문단 3 · 결정 사항'],
 ['work','디자인 제작 견적서','XLSX','2026-11-04','견적서,예산,디자인,배송비','제작 항목과 비용을 정리한 예시 견적서입니다. 배송비가 별도 항목으로 기재되어 있습니다.','항목,금액\n디자인 제작,1200000\n인쇄,300000\n배송비,20000\n\n모든 금액은 시제품용 가상 데이터입니다.','견적 시트 · A1:B4'],
 ['work','프로젝트 일정과 마일스톤','XLSX','2026-11-02','일정,프로젝트,마일스톤','요구사항 검토부터 시제품 확인까지의 진행 순서를 정리했습니다.','단계,결과물\n요구사항 검토,범위 정의\n화면 설계,화면별 동작\n시제품 검증,사용성 기록\n구현,검증 가능한 기능','일정 시트 · A1:B5'],
 ['work','분기 서비스 개선 제안','PPTX','2026-10-21','서비스,기획안,개선','사용자가 정보를 다시 찾는 흐름을 중심으로 개선안을 구성했습니다.','슬라이드 1: 문제 정의\n자료가 흩어져 검색이 어렵습니다.\n슬라이드 2: 개선 방향\n내용 기반 검색과 출처 확인을 연결합니다.','슬라이드 2'],
 ['work','파트너 미팅 준비 메모','TXT','2026-10-15','파트너,회의,준비','회의에서 확인할 범위와 미결정 항목을 정리한 메모입니다.','확인할 것\n1. 일정과 자료 전달 방식\n2. 검토할 결과물\n3. 담당자와 다음 회의 날짜','줄 1–4'],
 ['school','소비자 행동과 브랜드 경험','PDF','2026-11-06','마케팅,브랜드,과제,소비자','고객 경험이 브랜드 기억에 미치는 영향을 정리한 수업 자료입니다.','고객은 일관된 경험을 통해 브랜드를 기억합니다. 시각 요소와 문장의 말투, 구매 이후 안내가 하나의 경험으로 연결되어야 합니다.','p. 12 · 브랜드 경험'],
 ['school','생성형 AI 기말 프로젝트 기획','HWPX','2026-11-03','과제,생성형,AI,자료 검색','흩어진 개인 자료를 검색하는 서비스의 문제와 목표를 정의했습니다.','기말 프로젝트 주제\n개인용 자료 검색 서비스\n목표\n자료를 넣으면 자동으로 내용을 정리하고 나중에 자연어로 원문을 찾아줍니다.','문단 2 · 프로젝트 목표'],
 ['school','정보 검색 수업 정리','PDF','2026-10-30','검색,의미,키워드,리서치','정확한 단어 검색과 의미 검색의 차이를 정리한 자료입니다.','키워드 검색은 정확한 문구를 찾는 데 적합합니다. 의미 검색은 표현이 달라도 유사한 개념을 찾는 데 도움을 줍니다. 두 방식을 함께 평가해야 합니다.','p. 5 · 검색 방식'],
 ['school','사용자 인터뷰 질문지','DOCX','2026-10-22','리서치,사용자,인터뷰','저장 습관과 다시 찾는 어려움을 묻는 질문지입니다.','최근 저장한 자료는 무엇인가요?\n그 자료를 어디에 저장했나요?\n다시 찾지 못한 경험이 있나요?\n어떤 단서가 기억에 남았나요?','문단 1–4'],
 ['school','지난 학기 광고 캠페인 과제','PPTX','2026-05-20','지난 학기,광고,캠페인,마케팅,과제','타깃 고객이 참여하는 광고 캠페인의 구성과 기대 효과를 정리했습니다.','광고 캠페인 과제\n타깃 고객의 참여 행동을 하나로 정합니다. 참여 방법은 간단하게 안내하고 결과를 다시 공유합니다.','슬라이드 4'],
 ['life','이사 준비 체크리스트','TXT','2026-11-08','생활,이사,체크리스트','이사 전 확인할 계약·공과금·주소 변경 항목입니다.','이사 전 확인\n계약서 보관\n공과금 정산\n주소 변경\n배송 일정 확인','줄 1–5'],
 ['life','생활 가전 사용 설명서','PDF','2026-10-19','가전,설명서,청소','필터 청소와 사용 전 확인 사항을 정리한 예시 설명서입니다.','전원을 끈 후 청소합니다. 분리 가능한 필터의 청소 방법은 기기별 안내를 확인합니다. 이 문서는 실제 제품 설명서가 아닌 예시입니다.','p. 4 · 관리'],
 ['life','여행 예약 일정','PDF','2026-10-10','여행,예약,일정','이동과 숙박 일정을 한곳에 모은 가상 여행 기록입니다.','여행 일정 예시\n첫째 날: 이동과 체크인\n둘째 날: 지역 산책\n셋째 날: 체크아웃과 귀가','p. 1 · 일정'],
 ['life','월별 지출 정리','XLSX','2026-11-01','생활,지출,예산','지출 항목을 분류한 예시 표입니다. 실제 금융 정보는 포함하지 않습니다.','항목,금액\n식비,250000\n교통,60000\n문화,40000\n가상 예시 금액입니다.','지출 시트 · A1:B4'],
 ['life','동네 산책 지도','IMAGE','2026-10-05','지도,산책,공원','다시 가고 싶은 산책 경로를 메모한 이미지 예시입니다.','집에서 공원까지 걸어가는 경로를 표시했습니다. 벤치와 작은 서점이 있는 길을 기억하기 위한 자료입니다.','이미지 설명 · 예시'],
 ['idea','나만의 검색엔진 아이디어','TXT','2026-11-08','검색,AI,아이디어,개인 자료','파일을 넣기만 하면 다시 찾을 수 있게 만드는 개인용 도구에 대한 메모입니다.','파일을 넣는 것과 질문하는 것만으로 사용할 수 있어야 한다. 원본은 보존하고 요약은 근거와 연결한다. 정리하지 않아도 다시 찾게 만든다.','줄 1–3'],
 ['idea','3D 지식 공간 스케치','IMAGE','2026-11-07','3D,공간,Three.js,지도','주제별 자료 묶음 사이를 이동하며 탐색하는 화면 아이디어입니다.','자료를 점으로, 관계를 선으로 보여줍니다. 묶음을 누르면 그 안으로 진입하고 문서를 선택하면 오른쪽에서 내용을 읽습니다.','이미지 설명 · 예시'],
 ['idea','브랜드 사례 적용 메모','TXT','2026-11-05','브랜딩,브랜드 사례,프로젝트,아이디어','브랜드 참고 자료를 프로젝트 소개 문구에 적용해 보려는 메모입니다.','성수 리브랜딩 사례에서 본 일관된 말투를 프로젝트 소개에도 적용해 보자. 기술 설명보다 사용자가 다시 찾을 수 있다는 경험을 먼저 전달한다.','줄 1–2'],
 ['idea','읽고 싶은 리서치 목록','TXT','2026-10-28','리서치,논문,검색','검색 품질과 시각적 탐색에 관해 읽어볼 주제를 모았습니다.','검색 결과 설명\n지식 그래프의 관계 표현\n문서 추출 품질 측정\n개인 자료 검색 평가','줄 1–4'],
 ['idea','작은 서비스의 첫 버전 원칙','TXT','2026-10-20','기획,서비스,첫 버전','실제 문제를 끝까지 해결하는 최소 범위를 적은 메모입니다.','작은 자료 묶음으로 먼저 검증한다. 핵심 흐름이 이어져야 한다. 실패 상태도 사용자가 이해할 수 있게 보여준다.','줄 1–3']
];
let docs=seeds.map((r,i)=>({id:'d'+(i+1),group:r[0],title:r[1],type:r[2],date:r[3],tags:r[4].split(','),summary:r[5],text:r[6],locator:r[7],status:'ready',sample:true}));
const demoDate='2026-11-08';
let notes={},reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
try{notes=JSON.parse(localStorage.getItem('archive.notes')||'{}');reduceMotion=localStorage.getItem('archive.motion')==='off'||reduceMotion;}catch{}
const state={group:null,query:'',format:'all',date:'all',view:'space',selected:null,history:[],lines:true,auto:false};
let scene,camera,renderer,controls,nodeMeshes=[],labelEls=[],animTarget=null,sceneReady=false,toastTimer,viewportFit=1;
const groupBy=id=>groups.find(g=>g.id===id);
const docBy=id=>docs.find(d=>d.id===id);
function toast(t){$('#toast').textContent=t;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3200);}
function eligible(d){
 if(state.group&&d.group!==state.group)return false;
 if(state.format!=='all'&&d.type!==state.format)return false;
 if(state.view==='recent'||state.date!=='all'){
  const days=(new Date(d.sample ? demoDate : localDate())-new Date(d.date))/86400000;
  if(days>(state.view==='recent'||state.date==='week'?7:30))return false;
 }
 if(state.query){const q=state.query.toLowerCase().replace(/찾아줘|보여줘|알려줘|검색해줘|저장한|지난번/g,'').trim();const tokens=q.split(/\s+/).filter(Boolean);const corpus=(d.title+' '+d.tags.join(' ')+' '+d.text).toLowerCase();if(tokens.length&&!tokens.every(x=>corpus.includes(x)))return false;}
 return true;
}
const visibleDocs=()=>docs.filter(eligible).sort((a,b)=>b.date.localeCompare(a.date));
function checkpoint(){state.history.push({group:state.group,query:state.query,format:state.format,date:state.date,view:state.view,selected:state.selected,camera:camera?.position.toArray(),target:controls?.target.toArray()});if(state.history.length>30)state.history.shift();}
function syncInputs(){$('#search').value=state.query;$('#format-filter').value=state.format;$('#date-filter').value=state.date;}
function focusGroup(id){checkpoint();state.group=id;state.selected=null;state.view='space';render();fly(groupBy(id).pos,37);}
function allSpace(){checkpoint();state.group=null;state.query='';state.format='all';state.date='all';state.view='space';state.selected=null;syncInputs();render();fly([0,0,0],112);}
function fly(pos,distance){if(!camera)return;distance*=viewportFit;let target=new THREE.Vector3(...pos);animTarget={target,position:target.clone().add(new THREE.Vector3(0,distance*.24,distance)),start:performance.now()};if(reduceMotion){camera.position.copy(animTarget.position);controls.target.copy(target);animTarget=null;controls.update();}}
function selectDoc(id){state.selected=id;renderDetail();renderGraphState();}
function card(d){return `<button class="doc-card" data-doc="${d.id}"><div class="card-top"><span class="file-badge">${esc(d.type)}</span><span class="tag-dot">${d.sample?'예시':'세션 자료'}</span></div><h3>${esc(d.title)}</h3><p>${esc(d.summary||'원본 보관 완료 · 분석 대기')}</p><div class="card-bottom"><span>${esc(groupBy(d.group).short)}</span><time>${d.date.slice(5).replace('-','.')}</time></div></button>`;}
function renderCategoryNav(){
 $('#category-nav').innerHTML=groups.filter(g=>docs.some(d=>d.group===g.id)).map(g=>`<button class="topic-nav ${state.group===g.id?'active':''}" data-group="${g.id}" style="--topic:${g.color}"><span class="topic-dot"></span>${g.short}<span class="count">${docs.filter(d=>d.group===g.id).length}</span></button>`).join('');
}
function render(){
 const result=visibleDocs(), count=result.length;
 $('#nav-count').textContent=docs.length;
 $('#result-count').textContent=`${count}개 자료${state.query?' · 키워드 일치':''}`;
 $('#clear-search').classList.toggle('hidden',!state.query);$('#reset-filters').classList.toggle('hidden',!state.query&&state.format==='all'&&state.date==='all'&&!state.group);
 renderCategoryNav();
 const title=state.view==='jobs'?'자료 처리 현황':state.query?`“${state.query}” 검색 결과`:state.group?`${groupBy(state.group).name} 공간`:state.view==='recent'?'최근에 저장한 기억.':state.view==='library'?'나의 모든 자료.':'흩어진 자료가, 하나의 공간으로.';
 $('#page-title').textContent=title;$('#page-description').textContent=state.view==='jobs'?'처리 상태를 선택해 자료를 확인하세요.':state.query?'시제품은 예시 본문의 키워드로 검색합니다. AI 의미 검색은 후속 구현 범위입니다.':'기억나는 단어로 찾거나, 연결된 자료 사이를 탐색해 보세요.';
 $('#top-name').textContent=state.view==='jobs'?'처리 현황':state.view==='recent'?'최근 저장':state.view==='space'?'지식 공간':'전체 자료';
 $$('.nav[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===state.view));
 $('.workspace').classList.toggle('jobs-view',state.view==='jobs');
 $('#space-panel').classList.toggle('hidden',state.view!=='space');$('#list-panel').classList.toggle('hidden',!['library','recent'].includes(state.view));$('#jobs-panel').classList.toggle('hidden',state.view!=='jobs');
 $('#space-view').classList.toggle('active',state.view==='space');$('#list-view').classList.toggle('active',state.view==='library'||state.view==='recent');
 $('#recent-section').classList.toggle('hidden',state.view==='jobs');$('#scope-summary').disabled=count===0||state.view==='jobs';
 $('#back').disabled=!state.history.length;$('#crumb').textContent=state.group?' / '+groupBy(state.group).short:'';
 $('#map-eyebrow').textContent=state.group?'선택한 주제 공간':state.query?'검색 결과를 공간에서 탐색':'나의 지식이 연결되는 곳';
 $('#map-title').textContent=state.query?`${count}개의 자료를 찾았어요.`:state.group?groupBy(state.group).desc:'자료를 따라, 생각을 넓혀 보세요.';
 $('#map-hint').textContent=count===0?'검색어를 바꾸거나 필터를 초기화해 보세요.':state.group?'작은 점 또는 문서 이름을 눌러 원문을 확인하세요.':'주제 이름을 누르면 그 공간으로 들어갑니다.';
 $('#cards-heading').textContent=state.query?'찾은 자료':state.group?'이 공간의 자료':'다시 꺼내볼 자료';
 $('#cards').innerHTML=result.slice(0,3).map(card).join('')||'<p class="muted small">조건에 맞는 자료가 없습니다.</p>';
 $('#list-panel').innerHTML=`<div class="list-heading"><span>${count}개 자료</span><span>최근 저장 순</span></div>`+(result.map(d=>`<button class="result-row" data-doc="${d.id}"><span class="file-badge">${esc(d.type)}</span><div><h3>${esc(d.title)}</h3><p>${esc((d.summary||'내용 분석 미지원 · 원본을 확인할 수 있습니다.').slice(0,110))}</p><small>${d.date} · ${esc(groupBy(d.group).short)} · ${d.sample?'예시 자료':d.status==='ready'?'텍스트 추출됨':'보관 전용'}</small></div><span class="arrow">↗</span></button>`).join('')||`<div class="empty">${ico('search')}<h3>아직 찾지 못했어요</h3><p>짧은 단어로 다시 검색하거나<br>날짜와 형식 조건을 넓혀 보세요.</p><button class="subtle" data-action="reset">검색 조건 초기화</button></div>`);
 renderJobs();renderDetail();renderGraphState();requestAnimationFrame(resize);
}
function renderDetail(){
 const d=docBy(state.selected),panel=$('#detail-panel');
 const queueOnly = state.view === 'jobs' && !d;
 panel.classList.toggle('hidden',queueOnly);
 $('.content-grid').classList.toggle('queue-only',queueOnly);
 if(queueOnly)return;
 if(!d){const current=visibleDocs();const gs=groups.filter(g=>current.some(x=>x.group===g.id));panel.innerHTML=`<div class="panel-eyebrow">${state.group?'INSIDE THIS SPACE':'YOUR LIBRARY, CONNECTED'}</div><h2>${state.group?esc(groupBy(state.group).short):'기억이 쌓이는 공간'}</h2><p>${state.group?'자료 하나를 선택하면 원문과 연결된 맥락을 확인할 수 있습니다.':'폴더를 정리하지 않아도 괜찮아요.<br>저장한 자료의 연결을 따라가 보세요.'}</p><div class="stats"><div><strong>${current.length}</strong><small>현재 범위의 자료</small></div><div><strong>${gs.length}</strong><small>연결된 주제</small></div></div><h3>공간의 구성</h3>${gs.map(g=>`<button class="topic-row" style="--topic:${g.color};width:100%" data-group="${g.id}"><span class="topic-dot"></span><span class="topic-name">${g.short}</span><span class="bar"><i style="width:${Math.max(10,current.filter(d=>d.group===g.id).length/current.length*100)}%"></i></span><span class="num">${current.filter(d=>d.group===g.id).length}</span></button>`).join('')}<div class="discovery"><div class="small">${ico('spark')} 연결에서 발견한 생각</div><p>브랜드 사례와 학교 과제,<br>서로 다른 자료에도<br>같은 질문이 담겨 있어요.</p><button data-doc="d1">브랜드 사례 살펴보기 →</button></div><p class="small muted" style="margin-top:18px;font-size:9px;line-height:1.8">예시 자료 ${seeds.length}개로 구성한 시제품입니다.<br>AI 요약과 관계는 사전에 작성한 예시입니다.</p>`;return;}
 const related=docs.filter(x=>x.id!==d.id&&(x.group===d.group||x.tags.some(t=>d.tags.includes(t)))).slice(0,3);
 panel.innerHTML=`<div class="detail-top"><span class="panel-eyebrow" style="margin:0">DOCUMENT DETAIL</span><button class="icon-button" data-action="close-detail" aria-label="자료 상세 닫기">×</button></div><span class="file-badge">${esc(d.type)}</span><h2 class="doc-title">${esc(d.title)}</h2><div class="doc-meta">${d.date} 저장 · ${d.sample?'시제품용 예시 자료':'이 브라우저 세션에만 보관'}</div><div class="tag-list">${d.tags.map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</div><h3>${d.sample?'요약 예시':d.text?'본문 앞부분':'분석 상태'}</h3><p class="summary-text">${esc(d.summary||(d.status==='ready'?'빈 본문입니다.':'이 형식은 원본을 내려받아 확인할 수 있습니다.'))}</p>${d.text?`<button class="citation" data-action="original">↗ ${esc(d.locator)}${d.sample?' · 예시 근거':''}</button>`:''}<div class="detail-actions"><button class="primary" data-action="original">${d.sample?'예시 원문 보기':d.edited?'편집본 보기':'원문 보기'}</button><button class="subtle" data-action="summary">${ico('spark')}요약</button></div>
 ${!d.sample && d.status === 'ready' && ['TXT', 'MD'].includes(d.type) ? `<button class="task-button body-edit" data-edit-doc="${d.id}">본문 편집</button>` : ''}<h3>연결된 자료 <span class="muted">${related.length}</span></h3>${related.map(x=>`<button class="related-row" data-doc="${x.id}">${ico('file')}<span>${esc(x.title)}<small>${x.tags.some(t=>d.tags.includes(t))?'공통 키워드: '+esc(x.tags.filter(t=>d.tags.includes(t)).join(', ')):'같은 주제: '+esc(groupBy(d.group).short)} · ${d.sample?'예시 관계':'텍스트 규칙'}</small></span></button>`).join('')||'<p class="small muted">아직 연결된 자료가 없습니다.</p>'}<h3>내 메모</h3><textarea class="note-area" id="note" aria-label="자료에 대한 내 메모" placeholder="이 자료를 어디에 활용할까요?">${esc(notes[d.id]||'')}</textarea><div class="note-actions"><small>${d.sample?'메모만 이 브라우저에 저장':'세션 자료의 메모'}</small><button class="link-button" data-action="save-note">저장</button></div>`;
}
const importJobs = [];
let jobFilter = 'all';
let draining = false;
const maxFileSize = 20 * 1024 * 1024;
const textTypes = new Set(['TXT', 'MD', 'CSV']);
const editorDrafts = new Map();
const jobGroups = [
  ['active', '처리 중'], ['ready', '검색 가능'], ['stored', '원본 보관'], ['failed', '실패']
];
const jobLabels = {
  queued: '대기 중', reading: '본문 읽는 중', ready: '검색 가능',
  stored: '원본 보관', failed: '처리 실패'
};

function bucket(job) {
  return ['queued', 'reading'].includes(job.status) ? 'active' : job.status;
}

function jobRow(job) {
  const {id, title, type, status} = job;
  const detail = {
    queued: '접수 완료 · 처리 순서를 기다리고 있습니다.',
    reading: '접수 완료 → 본문 읽는 중',
    ready: '접수 완료 → 본문 확인 → 검색 반영 완료',
    stored: '접수 완료 → 원본 보관 완료 · 이 형식은 파일명으로 찾을 수 있습니다.',
    failed: job.error
  }[status];
  let actions = '';
  if (status === 'ready' || status === 'stored') {
    actions = `<button class="task-button" data-open-job="${id}">자료 열기 ↗</button>`;
    if (status === 'ready' && ['TXT', 'MD'].includes(type)) actions += `<button class="task-button" data-edit-doc="${id}">본문 편집</button>`;
  } else if (status === 'failed') {
    if (job.file) actions += `<button class="task-button" data-failed-file="${id}">원본 받기</button>`;
    if (job.reason === 'read') actions += `<button class="task-button retry" data-retry="${id}">다시 시도</button>`;
    actions += `<button class="task-button" data-replace="${id}">파일 선택 후 재시도</button>`;
  }
  return `<article class="job-record" data-job-id="${id}"><span class="file-badge">${esc(type)}</span>
    <div class="job-info"><strong>${esc(title)}</strong><p>${job.attempts > 1 ? `재시도 ${job.attempts - 1}회 · ` : ''}${esc(detail)}</p></div>
    <div class="job-controls"><span class="job-state ${bucket(job)}">${jobLabels[status]}</span>${actions}</div></article>`;
}

function renderJobs() {
  $('#jobs-count').textContent = importJobs.length || '';
  const visible = importJobs.filter(job => jobFilter === 'all' || bucket(job) === jobFilter);
  const totals = jobGroups.map(([key,label]) => {
    const number = importJobs.filter(job => bucket(job) === key).length;
    return `<button class="job-stat ${key}" data-job-filter="${key}" aria-pressed="${jobFilter === key}"><span>${label}</span><strong>${number}</strong></button>`;
  }).join('');
  const empty = importJobs.length ? '이 상태의 자료가 없습니다.' : '파일을 놓거나 메모를 작성하면 여기에 처리 결과가 표시됩니다.';
  $('#jobs-panel').innerHTML = `<div class="queue-header"><h2>이번 세션</h2><span>총 ${importJobs.length}건</span></div>
    <div class="job-stats">${totals}</div>
    <div class="queue-heading"><h3>${jobFilter === 'all' ? '전체 자료' : jobGroups.find(([key]) => key === jobFilter)[1]} <small>${visible.length}</small></h3>
    ${jobFilter !== 'all' ? '<button class="link-button" data-job-filter="all">전체 보기</button>' : ''}</div>
    ${visible.map(jobRow).join('') || `<div class="queue-empty">${empty}</div>`}`;
}

function showJobs() {
  checkpoint();
  Object.assign(state, {view: 'jobs', group: null, selected: null, query: '', format: 'all', date: 'all'});
  jobFilter = 'all';
  syncInputs();
  render();
}

function modal(title,desc,body){$('#modal-content').innerHTML=`<div class="modal-head"><div><h2 id="dialog-title">${title}</h2><p>${desc}</p></div><button class="icon-button" data-action="close-modal" aria-label="대화상자 닫기">×</button></div><div class="modal-body">${body}</div>`;if(!$('#modal').open)$('#modal').showModal();}

function uploadModal(tab = 'file', editing = null) {
  const textMode = tab === 'text';
  const tabs = editing ? '' : `<div class="tabs"><button class="${textMode ? '' : 'active'}" data-upload-tab="file">파일 넣기</button><button class="${textMode ? 'active' : ''}" data-upload-tab="text">메모 작성</button></div>`;
  const draftKey = editing?.id || 'new';
  const draft = editorDrafts.get(draftKey) || {title: editing?.title || '', body: editing?.text || ''};
  const editor = `<label for="text-title">제목</label><input id="text-title" type="text" placeholder="예: 기말 발표 아이디어">
    <label for="text-content">본문</label><textarea id="text-content" class="body-editor" placeholder="기억해 둘 내용을 작성하세요."></textarea>
    <p class="editor-error" id="editor-error" role="alert"></p><button class="primary" id="save-text">${editing ? '변경 저장' : '메모 넣기'}</button>`;
  const picker = `<label class="dropzone" id="dropzone">${ico('upload')}<strong>파일을 끌어 놓거나 선택하세요</strong><p>TXT · Markdown (.md) · CSV는 본문까지 검색합니다.<br>그 외 형식은 원본을 보관합니다. 파일당 최대 20 MB</p><input id="file-input" type="file" multiple aria-label="추가할 파일 선택"></label>`;
  modal(editing ? '본문 편집' : textMode ? '메모 작성' : '자료 넣기',
    editing ? '저장하면 제목과 본문이 검색에 반영됩니다.' : '추가한 자료는 이 브라우저 세션에 보관됩니다.', tabs + (textMode ? editor : picker));
  if (!textMode) {
    $('#file-input').onchange = event => addFiles([...event.target.files]);
    return;
  }
  const title = $('#text-title'), body = $('#text-content');
  title.value = draft.title;
  body.value = draft.body;
  const remember = () => editorDrafts.set(draftKey, {title: title.value, body: body.value});
  title.oninput = body.oninput = remember;
  $('#save-text').onclick = () => {
    const name = title.value.trim() || '새로운 메모';
    if (!body.value.trim() || new Blob([body.value]).size > maxFileSize) {
      $('#editor-error').textContent = !body.value.trim() ? '본문을 입력해 주세요.' : '본문을 20 MB 이하로 줄여 주세요.';
      body.focus();
      return;
    }
    const content = body.value;
    editorDrafts.delete(draftKey);
    $('#modal').close();
    if (!editing) {
      addFiles([new File([content], name + '.txt', {type: 'text/plain'})], name);
      return;
    }
    editing.title = name;
    editing.text = content;
    editing.summary = content.slice(0,140);
    editing.edited = true;
    const job = importJobs.find(item => item.id === editing.id);
    job.title = name;
    rebuildGraph();
    render();
    toast('변경한 본문을 저장했습니다.');
  };
  (editing ? body : title).focus();
}

function localDate() {
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${today.getFullYear()}-${month}-${day}`;
}

function fileType(file) {
  if (file.type.startsWith('image/')) return 'IMAGE';
  const ext = file.name.split('.').pop().toUpperCase();
  return ext === 'MARKDOWN' ? 'MD' : ext;
}

function addFiles(files, memoTitle = null) {
  if (!files.length) return;
  const batch = files.map(file => ({id: crypto.randomUUID(), file, title: memoTitle || file.name,
    type: fileType(file), status: 'queued', error: '', attempts: 0}));
  // New batches appear first. Within each batch the selection order is preserved.
  importJobs.unshift(...batch);
  pendingJobs.push(...batch);
  $('#modal').close();
  $('#drop-overlay').classList.add('hidden');
  showJobs();
  drainQueue();
}

const pendingJobs = [];
async function drainQueue() {
  if (draining) return;
  draining = true;
  try {
    while (pendingJobs.length) {
      const job = pendingJobs.shift();
      await processJob(job);
      renderJobs();
    }
  } finally {
    draining = false;
  }
}

async function processJob(job) {
  job.attempts++;
  const file = job.file;
  if (file.size > maxFileSize) {
    job.status = 'failed'; job.reason = 'size';
    job.error = '파일이 20 MB를 초과합니다. 크기를 줄인 파일을 다시 선택하세요.';
    job.file = null;
    return;
  }
  let body = '';
  if (textTypes.has(job.type)) {
    job.status = 'reading';
    renderJobs();
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' :
        bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
      body = new TextDecoder(encoding, {fatal:true}).decode(bytes);
    } catch (error) {
      job.status = 'failed';
      job.reason = error instanceof TypeError ? 'encoding' : 'read';
      job.error = job.reason === 'encoding' ? '본문 인코딩을 읽지 못했습니다. UTF-8로 저장한 파일을 선택하세요.' : '파일을 읽지 못했습니다. 다시 시도하거나 파일을 다시 선택하세요.';
      return;
    }
  }
  job.status = textTypes.has(job.type) ? 'ready' : 'stored';
  docs.unshift({id: job.id, group:'inbox', title:job.title, type:job.type, date:localDate(), tags:['새 자료'],
    text:body, summary:body.slice(0,140), locator:'본문 앞부분', status:job.status, sample:false, file});
  rebuildGraph();
  if (state.view === 'jobs') {
    $('#nav-count').textContent = docs.length;
    // Update navigation without disturbing a note being typed in the detail pane.
    renderCategoryNav();
  } else if (document.activeElement?.id !== 'note') render();
}

function retryJob(job, replacement) {
  if (!job || job.status !== 'failed') return;
  if (replacement) {
    job.file = replacement;
    job.title = replacement.name;
    job.type = fileType(replacement);
  }
  if (!job.file) return;
  job.status = 'queued';
  job.error = '';
  jobFilter = 'all';
  pendingJobs.push(job);
  renderJobs();
  drainQueue();
}

function original(){const d=docBy(state.selected);if(!d)return;let body='';
 if(d.sample){body=`<div class="answer-label">실제 ${esc(d.type)} 파일이 아닌 예시 본문입니다</div><div class="reading"><h3>${esc(d.title)}</h3>${esc(d.text)}</div><div class="modal-note">위치 표시 ${esc(d.locator)}는 화면 설계를 위한 가상 정보입니다.</div>`;}
 else if(d.status==='ready'){body=`<div class="reading">${esc(d.text)||'빈 본문입니다.'}</div>${d.edited?'<button class="task-button" data-action="download-edited">편집본 내려받기</button>':''}<button class="primary" style="margin-top:15px" data-action="download-original">원본 내려받기</button>`;}
 else{body=`<p class="answer-text">이 형식은 시제품 안에서 미리보기를 지원하지 않습니다. 현재 세션에 보관한 원본을 내려받아 확인할 수 있습니다.</p><button class="primary" data-action="download-original">원본 내려받기</button>`;}
 modal(d.sample?'예시 원문':d.edited?'편집본 확인':'원문 확인',esc(d.title),body);
}
function summary(scope=false){const ds=scope?visibleDocs():[docBy(state.selected)].filter(Boolean);const usable=ds.filter(d=>d.text);modal(scope?'이 공간의 자료 요약':'자료 요약',`${ds.length}개 선택 · ${usable.length}개 본문 확인 가능`,`<span class="answer-label">${ds.every(d=>d.sample)?'사전에 작성한 요약 예시 · AI 미연결':'본문 발췌 · AI 요약 미연결'}</span><div class="answer-text">${usable.length?usable.slice(0,6).map(d=>`<p>${esc(d.summary||d.text.slice(0,140))}</p><button class="source-item" data-source="${d.id}">↗ ${esc(d.title)} · ${esc(d.locator)}</button>`).join(''):'선택한 자료에서 읽을 수 있는 본문이 없습니다. 원본을 확인해 주세요.'}</div><div class="modal-note">${usable.length>6?`${usable.length}개 중 앞의 6개만 표시했습니다. `:''}${ds.length-usable.length}개 자료는 본문을 읽지 못했습니다. 실제 서비스에서는 대상 범위와 인용 근거를 AI 응답에 연결합니다.</div>`);}
function settings(){modal('공간 설정','탐색 방식과 시제품의 저장 범위를 확인하세요.',`<div class="setting-row"><div><strong>움직임 줄이기</strong><p>카메라 이동 애니메이션과 자동 회전을 줄입니다.</p></div><input id="motion-setting" type="checkbox" aria-label="움직임 줄이기" ${reduceMotion?'checked':''}></div><div class="setting-row"><div><strong>AI 연결 상태</strong><p>미연결 · 시제품은 API나 구독 사용량을 소비하지 않습니다.</p></div><span class="status warning">미연결</span></div><div class="setting-row"><div><strong>파일 저장</strong><p>추가한 파일은 새로고침 전까지만 보관됩니다.<br>예시 자료의 메모와 움직임 설정만 브라우저에 저장됩니다.</p></div></div><div class="setting-row"><div><strong>메모 내보내기</strong><p>작성한 메모를 JSON 파일로 내려받습니다.</p></div><button class="subtle" data-action="export-notes">내보내기</button></div><div class="modal-note">첫 정식 버전은 Docker 서버의 영속 저장소·데이터베이스·AI 연동을 사용합니다. 이 HTML은 화면과 상호작용을 검토하는 시제품입니다.</div>`);$('#motion-setting').addEventListener('change',e=>{reduceMotion=e.target.checked;if(reduceMotion){state.auto=false;if(controls)controls.autoRotate=false;$('#auto-rotate').setAttribute('aria-pressed','false');}try{localStorage.setItem('archive.motion',reduceMotion?'off':'on');}catch{}toast('탐색 설정을 적용했습니다.');});}
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1500);}

// Real Three.js scene. All libraries are vendored locally; no network requests.
const meshRoot=new THREE.Group(),linkRoot=new THREE.Group();
function initScene(){try{scene=new THREE.Scene();scene.fog=new THREE.FogExp2('#101a29',.0035);camera=new THREE.PerspectiveCamera(42,1,.1,1000);camera.position.set(0,26,112);renderer=new THREE.WebGLRenderer({alpha:true,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(0x000000,0);$('#scene').appendChild(renderer.domElement);controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=!reduceMotion;controls.dampingFactor=.08;controls.minDistance=15;controls.maxDistance=350;controls.maxPolarAngle=Math.PI*.88;controls.autoRotateSpeed=.35;scene.add(meshRoot,linkRoot);scene.add(new THREE.AmbientLight(0xffffff,2));const light=new THREE.DirectionalLight(0xd7fff3,3);light.position.set(10,30,60);scene.add(light);
 const points=[];let seed=91;const rand=()=>{seed=(seed*16807)%2147483647;return(seed-1)/2147483646;};for(let i=0;i<260;i++)points.push((rand()-.5)*220,(rand()-.5)*150,(rand()-.5)*130-20);const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.Float32BufferAttribute(points,3));scene.add(new THREE.Points(pg,new THREE.PointsMaterial({color:0x68839d,size:.21,transparent:true,opacity:.35})));
 const grid=new THREE.GridHelper(170,24,0x2b4052,0x203344);grid.position.y=-32;grid.material.transparent=true;grid.material.opacity=.18;scene.add(grid);sceneReady=true;rebuildGraph();resize();
 let down=null;renderer.domElement.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY];animTarget=null;});renderer.domElement.addEventListener('wheel',()=>animTarget=null,{passive:true});renderer.domElement.addEventListener('pointerup',e=>{if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)return;const r=renderer.domElement.getBoundingClientRect();const ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1),camera);const hit=ray.intersectObjects(nodeMeshes.filter(m=>m.visible))[0];if(hit){const doc=docBy(hit.object.userData.docId);if(doc&&eligible(doc))selectDoc(doc.id);}});
 renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();sceneReady=false;$('#scene-fallback').classList.remove('hidden');toast('3D 연결이 중단되었습니다. 목록 보기를 이용해 주세요.');});
 animate();}catch(e){sceneReady=false;$('#scene-fallback').classList.remove('hidden');console.warn('3D unavailable:',e.message);}}
function line(a,b,color,opacity=.2){const geometry=new THREE.BufferGeometry().setFromPoints([a,b]);const m=new THREE.Line(geometry,new THREE.LineBasicMaterial({color,transparent:true,opacity}));linkRoot.add(m);return m;}
function rebuildGraph(){if(!sceneReady)return;for(const root of [meshRoot,linkRoot]){while(root.children.length){const m=root.children[0];root.remove(m);m.geometry?.dispose();if(Array.isArray(m.material))m.material.forEach(x=>x.dispose());else m.material?.dispose();}}nodeMeshes=[];labelEls=[];$('#labels').replaceChildren();
 for(const g of groups){const children=docs.filter(d=>d.group===g.id);if(!children.length)continue;const center=new THREE.Vector3(...g.pos);const halo=new THREE.Mesh(new THREE.SphereGeometry(8,24,16),new THREE.MeshBasicMaterial({color:g.color,transparent:true,opacity:.035,depthWrite:false}));halo.position.copy(center);meshRoot.add(halo);
 const ring=new THREE.Mesh(new THREE.TorusGeometry(10.8,.035,8,80),new THREE.MeshBasicMaterial({color:g.color,transparent:true,opacity:.22}));ring.position.copy(center);ring.rotation.set(1.1,.3,0);meshRoot.add(ring);
 const cl=document.createElement('button');cl.className='cluster-label';cl.style.setProperty('--topic',g.color);cl.innerHTML=`<span class="topic-dot"></span>${g.short}<small>${children.length}</small><span style="color:#698d86">↗</span>`;cl.setAttribute('aria-label',g.name+' 공간 들어가기');cl.onclick=()=>focusGroup(g.id);$('#labels').append(cl);labelEls.push({el:cl,pos:center.clone().add(new THREE.Vector3(0,10,0)),group:g.id,cluster:true});
 children.forEach((d,i)=>{const a=i*2.399963,rad=4+Math.sqrt(i+1)*2.2;const pos=center.clone().add(new THREE.Vector3(Math.cos(a)*rad,Math.sin(a)*rad*.75,Math.sin(i*1.7)*5));const m=new THREE.Mesh(new THREE.SphereGeometry(.75,18,14),new THREE.MeshStandardMaterial({color:g.color,emissive:g.color,emissiveIntensity:.4,roughness:.5,metalness:.05,transparent:true}));m.position.copy(pos);m.userData.docId=d.id;meshRoot.add(m);nodeMeshes.push(m);const edge=line(center,pos,g.color,.17);edge.userData.docId=d.id;const label=document.createElement('button');label.className='cluster-label doc-label';label.textContent=d.title;label.setAttribute('aria-label',d.title+' 상세 보기');label.onclick=()=>selectDoc(d.id);$('#labels').append(label);labelEls.push({el:label,pos:pos.clone().add(new THREE.Vector3(0,2.5,0)),group:g.id,docId:d.id});});
 }
 for(const [a,b] of [['d1','d23'],['d1','d11'],['d13','d21']]){const ma=nodeMeshes.find(m=>m.userData.docId===a),mb=nodeMeshes.find(m=>m.userData.docId===b);if(ma&&mb)line(ma.position,mb.position,0x66879a,.13);}renderGraphState();}
function renderGraphState(){if(!sceneReady)return;const ids=new Set(visibleDocs().map(d=>d.id));for(const m of nodeMeshes){const yes=ids.has(m.userData.docId);m.material.opacity=yes?1:.1;m.scale.setScalar(state.selected===m.userData.docId?1.7:1);m.material.emissiveIntensity=state.selected===m.userData.docId?1.5:.4;}linkRoot.visible=state.lines;linkRoot.children.forEach(l=>{l.material.opacity=l.userData.docId?(ids.has(l.userData.docId)?.17:.025):.1;});for(const lab of labelEls){const gDocs=docs.filter(d=>d.group===lab.group&&ids.has(d.id));const show=lab.cluster?(!state.group||state.group===lab.group):((state.group===lab.group&&ids.has(lab.docId))||state.selected===lab.docId||(state.query&&ids.has(lab.docId)));lab.el.hidden=!show;lab.el.classList.toggle('dim',!gDocs.length);lab.el.classList.toggle('selected',state.selected===lab.docId);}}
function resize(){if(!renderer||$('#space-panel').classList.contains('hidden'))return;const r=$('#scene').getBoundingClientRect();if(r.width<1||r.height<1)return;renderer.setSize(r.width,r.height);camera.aspect=r.width/r.height;const fit=Math.max(1,1.4/camera.aspect),ratio=fit/viewportFit;camera.position.sub(controls.target).multiplyScalar(ratio).add(controls.target);if(animTarget)animTarget.position.sub(animTarget.target).multiplyScalar(ratio).add(animTarget.target);viewportFit=fit;camera.updateProjectionMatrix();}
let last=performance.now();function animate(t=performance.now()){requestAnimationFrame(animate);if(!sceneReady||state.view!=='space')return;const delta=Math.min((t-last)/1000,.1);last=t;if(animTarget){camera.position.lerp(animTarget.position,.085);controls.target.lerp(animTarget.target,.085);if(camera.position.distanceTo(animTarget.position)<.07)animTarget=null;}controls.update(delta);renderer.render(scene,camera);const w=$('#scene').clientWidth,h=$('#scene').clientHeight;for(const lab of labelEls){if(lab.el.hidden)continue;const v=lab.pos.clone().project(camera);const x=(v.x*.5+.5)*w,y=(-v.y*.5+.5)*h;lab.el.style.left=x+'px';lab.el.style.top=y+'px';lab.el.style.visibility=v.z>1||x<0||x>w||y<48||y>h-50?'hidden':'visible';}}
new ResizeObserver(resize).observe($('#space-panel'));

document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(b.dataset.doc){selectDoc(b.dataset.doc);return;}
 if(b.dataset.group){focusGroup(b.dataset.group);return;}
 if(b.dataset.view==='jobs'){showJobs();return;}
 if(b.dataset.view){checkpoint();state.view=b.dataset.view;state.selected=null;state.group=null;render();if(state.view==='space')fly([0,0,0],112);return;}
 if(b.dataset.uploadTab){uploadModal(b.dataset.uploadTab);return;}
 if(b.dataset.source){state.selected=b.dataset.source;renderDetail();original();return;}
 if(b.dataset.jobFilter){jobFilter=b.dataset.jobFilter;renderJobs();return;}
 if(b.dataset.openJob){selectDoc(b.dataset.openJob);$('#detail-panel .doc-title')?.scrollIntoView({block:'nearest'});return;}
 if(b.dataset.editDoc){const doc=docBy(b.dataset.editDoc);if(doc)uploadModal('text',doc);return;}
 if(b.dataset.retry){retryJob(importJobs.find(job=>job.id===b.dataset.retry));return;}
 if(b.dataset.failedFile){const job=importJobs.find(job=>job.id===b.dataset.failedFile);if(job?.file)download(job.file,job.file.name);return;}
 if(b.dataset.replace){
   const input=document.createElement('input');
   input.type='file';
   const job=importJobs.find(item=>item.id===b.dataset.replace);
   input.onchange=()=>{if(input.files[0])retryJob(job,input.files[0]);};
   input.click();
   return;
 }
 if(b.dataset.action==='write'){uploadModal('text');return;}
 if(b.dataset.action==='show-jobs'){showJobs();return;}
 if(b.dataset.action==='download-edited'){
   const d=docBy(state.selected);
   const suffix='.'+d.type.toLowerCase();
   const name=d.title.toLowerCase().endsWith(suffix)?d.title:d.title+suffix;
   download(new Blob([d.text],{type:'text/plain;charset=utf-8'}),name);
   return;
 }
 const a=b.dataset.action;if(a==='upload')uploadModal();if(a==='settings')settings();if(a==='close-modal')$('#modal').close();if(a==='reset')allSpace();if(a==='close-detail'){state.selected=null;renderDetail();renderGraphState();}if(a==='original')original();if(a==='summary')summary();if(a==='save-note'){notes[state.selected]=$('#note').value;try{localStorage.setItem('archive.notes',JSON.stringify(Object.fromEntries(Object.entries(notes).filter(([id])=>id.startsWith('d')))));toast('메모를 저장했습니다.');}catch{toast('이번 세션에 메모를 저장했습니다.');}}
 if(a==='download-original'){const d=docBy(state.selected);if(d?.file)download(d.file,d.file.name);}
 if(a==='export-notes')download(new Blob([JSON.stringify(notes,null,2)],{type:'application/json'}),'archive-notes.json');
 if(a==='help')modal('공간을 탐색하는 방법','3D가 기본 화면입니다. 자료는 목록으로도 찾을 수 있습니다.',`<p class="answer-text">1. 주제 이름을 누르면 해당 공간으로 이동합니다.<br>2. 드래그로 회전하고 스크롤로 확대합니다.<br>3. 작은 점이나 자료 카드를 누르면 상세가 열립니다.<br>4. “브랜드”, “견적서”, “과제”로 검색해 보세요.<br>5. 왼쪽 화살표로 이전 위치로 돌아갑니다.</p><div class="modal-note">기능 범위: 예시 자료 검색, 실제 3D 조작, 상세·예시 원문·요약, 세션 파일 추가, 텍스트 읽기, 메모 저장. 서버·AI·OCR 연동은 포함하지 않습니다.</div>`);
});
$('#search-form').addEventListener('submit',e=>{e.preventDefault();checkpoint();state.query=$('#search').value.trim();state.selected=null;if(state.view==='jobs')state.view='space';render();});
$('#clear-search').onclick=()=>{state.query='';syncInputs();render();};
$('#format-filter').onchange=e=>{state.format=e.target.value;state.selected=null;render();};$('#date-filter').onchange=e=>{state.date=e.target.value;state.selected=null;render();};
$('#reset-filters').onclick=allSpace;$('#home-space').onclick=allSpace;$('#brand').onclick=e=>{e.preventDefault();allSpace();};
$('#back').onclick=()=>{const old=state.history.pop();if(!old)return;Object.assign(state,{group:old.group,query:old.query,format:old.format,date:old.date,view:old.view,selected:old.selected});syncInputs();render();if(camera&&old.camera){animTarget=null;camera.position.fromArray(old.camera);controls.target.fromArray(old.target);controls.update();}};
$('#space-view').onclick=()=>{state.view='space';render();};$('#list-view').onclick=()=>{state.view='library';render();};$('#view-all').onclick=()=>{state.view='library';render();};$('#fallback-list').onclick=()=>{state.view='library';render();};
$('#zoom-in').onclick=()=>{if(camera){animTarget=null;camera.position.sub(controls.target).multiplyScalar(.8).add(controls.target);controls.update();}};$('#zoom-out').onclick=()=>{if(camera){animTarget=null;camera.position.sub(controls.target).multiplyScalar(1.2).add(controls.target);controls.update();}};
$('#reset-camera').onclick=()=>fly(state.group?groupBy(state.group).pos:[0,0,0],state.group?37:112);
$('#auto-rotate').onclick=()=>{if(reduceMotion){toast('움직임 줄이기 설정이 켜져 있습니다.');return;}state.auto=!state.auto;if(controls)controls.autoRotate=state.auto;$('#auto-rotate').setAttribute('aria-pressed',String(state.auto));};
$('#toggle-lines').onclick=()=>{state.lines=!state.lines;$('#toggle-lines').setAttribute('aria-pressed',String(state.lines));renderGraphState();};$('#scope-summary').onclick=()=>summary(true);
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=$('#modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('#modal').close();}});
document.addEventListener('keydown',e=>{if(e.key==='/'&&!['INPUT','TEXTAREA'].includes(document.activeElement.tagName)&&!$('#modal').open){e.preventDefault();$('#search').focus();}if(e.key==='Escape'&&!$('#modal').open&&state.selected){state.selected=null;renderDetail();renderGraphState();}});
let dragDepth=0;document.addEventListener('dragenter',e=>{if([...e.dataTransfer.types].includes('Files')){dragDepth++;$('#drop-overlay').classList.remove('hidden');}});document.addEventListener('dragleave',()=>{if(--dragDepth<=0){dragDepth=0;$('#drop-overlay').classList.add('hidden');}});document.addEventListener('dragover',e=>{if([...e.dataTransfer.types].includes('Files'))e.preventDefault();});document.addEventListener('drop',e=>{e.preventDefault();dragDepth=0;$('#drop-overlay').classList.add('hidden');if(e.dataTransfer.files.length)addFiles([...e.dataTransfer.files]);});
{const b=document.createElement('button');b.className='mobile-add';b.dataset.action='upload';b.setAttribute('aria-label','자료 넣기');b.innerHTML=ico('plus');document.body.append(b);}
render();initScene();
