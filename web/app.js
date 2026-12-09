import {initLandingSky} from './landing-sky.js';
import {quizUI} from './quiz-ui.js';
import {tasteUI} from './taste-ui.js';
import {sourceUI} from './source-ui.js';
import {analysisUI, aiLabels, visualStatus} from './analysis-ui.js';
import { libraryRequest, serverDownload } from './library.js';
import { createPlanUI } from './plan-ui.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ico=name=>`<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const groups=[
 {id:'brand',name:'브랜드 & 디자인',short:'브랜드',color:'#b3a0ff',pos:[-29,16,2],desc:'브랜드의 이야기와 디자인의 단서를 모은 공간'},
 {id:'work',name:'회사 & 프로젝트',short:'회사 업무',color:'#90b9ed',pos:[29,18,-8],desc:'회의에서 실행까지, 프로젝트의 맥락이 이어지는 공간'},
 {id:'school',name:'학교 & 리서치',short:'학교 자료',color:'#edb6d4',pos:[-9,-5,20],desc:'배운 내용과 새롭게 발견한 질문을 연결하는 공간'},
 {id:'life',name:'생활 & 기록',short:'생활 기록',color:'#e5bd91',pos:[33,-15,8],desc:'필요할 때 다시 꺼내볼 생활 속 기록'},
 {id:'idea',name:'아이디어 & 메모',short:'아이디어',color:'#83ccda',pos:[-39,-14,-13],desc:'아직 정리되지 않은 생각도 기억할 수 있는 공간'},
 {id:'inbox',name:'새로 넣은 자료',short:'새 자료',color:'#c6a4ff',pos:[7,31,-26],desc:'이 브라우저에서 추가한 자료. 직접 작성한 메모에서 구독 요약을 실행할 수 있습니다.'}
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
const persistent = location.protocol === 'http:' && location.hostname === '127.0.0.1' && new URLSearchParams(location.search).get('demo') !== '1';
let docs=persistent ? [] : seeds.map((r,i)=>({id:'d'+(i+1),group:r[0],title:r[1],type:r[2],date:r[3],tags:r[4].split(','),summary:r[5],text:r[6],locator:r[7],status:'ready',sample:true}));
const demoDate='2026-11-08';
const systemMotion = matchMedia('(prefers-reduced-motion: reduce)');
let notes={}, personalMotionOff=false;
try{notes=JSON.parse(localStorage.getItem('archive.notes')||'{}');personalMotionOff=localStorage.getItem('archive.motion')==='off';}catch{}
let reduceMotion=systemMotion.matches || personalMotionOff;
document.documentElement.classList.toggle('reduced-motion', reduceMotion);
initLandingSky();
if(persistent) notes={};
let autoNew=false;
let archiveSequence=-1, searchGeneration=0;
let searchResult={query:'',status:'idle',ids:new Set(),locations:{}};
function hitsFor(id){return state.query && state.query===searchResult.query?searchResult.locations[id]:undefined;}
const uploadRows=new Map();
const state={group:null,query:'',format:'all',date:'all',view:'space',selected:null,history:[]};
const overviewTarget = [0, 3.2, 0];
let labelsDirty=true;
let scene,camera,renderer,controls,nodeMeshes=[],labelEls=[],animTarget=null,sceneReady=false,toastTimer,viewportFit=1;
const groupBy=id=>groups.find(g=>g.id===id);
const docBy=id=>docs.find(d=>d.id===id);
function toast(t){$('#toast').textContent=t;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3200);}
function eligible(d){
 if(state.group&&d.group!==state.group)return false;
 const format=persistent?({DOC:'DOCX',XLS:'XLSX'}[d.type]||d.type):d.type;
 if(state.format==='KAKAO' ? !d.isChat : state.format!=='all' && format!==state.format)return false;
 if((!persistent && state.view==='recent')||state.date!=='all'){
  const days=(new Date(d.sample ? demoDate : localDate())-new Date(d.date))/86400000;
  if(days>((!persistent && state.view==='recent')||state.date==='week'?7:30))return false;
 }
 if(state.query && persistent) return searchResult.query===state.query && searchResult.ids.has(d.id);
 if(state.query){const q=state.query.toLowerCase().replace(/찾아줘|보여줘|알려줘|검색해줘|저장한|지난번/g,'').trim();const tokens=q.split(/\s+/).filter(Boolean);const corpus=(d.title+' '+d.tags.join(' ')+' '+d.text).toLowerCase();if(tokens.length&&!tokens.every(x=>corpus.includes(x)))return false;}
 return true;
}
function visibleDocs(){
 if(persistent && state.query){
   const records=new Map(docs.map(d=>[d.id,d]));
   if(searchResult.query!==state.query)return [];
   return Array.from(searchResult.ids,id=>records.get(id)).filter(d=>d && eligible(d));
 }
 return docs.filter(eligible).sort((a,b)=>b.date.localeCompare(a.date));
}
function checkpoint(){state.history.push({group:state.group,query:state.query,format:state.format,date:state.date,view:state.view,selected:state.selected,camera:camera?.position.toArray(),target:controls?.target.toArray()});if(state.history.length>30)state.history.shift();}
function syncInputs(){$('#search').value=state.query;$('#format-filter').value=state.format;$('#date-filter').value=state.date;}
function focusGroup(id,{allMaterials=false}={}){
 checkpoint();
 if(allMaterials){
   Object.assign(state,{query:'',format:'all',date:'all'});
   syncInputs();
 }
 Object.assign(state,{group:id,selected:null,view:'space'});
 render();fly(groupBy(id).pos,37);
}
function openLibraryView(view){
 checkpoint();
 Object.assign(state,{view,group:null,selected:null,query:'',format:'all',date:view==='recent'?'week':'all'});
 syncInputs();render();
 if(view==='space')fly(overviewTarget,112);
}
function allSpace(){openLibraryView('space');}
function fly(pos,distance){if(!camera)return;pauseOrbit();distance*=viewportFit;let target=new THREE.Vector3(...pos);animTarget={target,position:target.clone().add(new THREE.Vector3(0,distance*.24,distance)),start:performance.now()};if(reduceMotion){camera.position.copy(animTarget.position);controls.target.copy(target);animTarget=null;controls.update();}}
let detailOpener;
function selectDoc(id){
 const panel=$('#detail-panel');
 if(!panel.contains(document.activeElement))detailOpener=document.activeElement;
 state.selected=id;
 renderDetail();
 renderGraphState();
 if(!panel.hidden){
   const close=panel.querySelector('[data-action="close-detail"]');
   close.focus({preventScroll:true});
   close.scrollIntoView({block:'nearest'});
 }
}
function closeDetail(){
 state.selected=null;
 renderDetail();
 renderGraphState();
 if(detailOpener?.isConnected && detailOpener.getClientRects().length)detailOpener.focus();
 else $('#search').focus({preventScroll:true});
 detailOpener=null;
}
function card(d){return `<button class="doc-card" data-format="${esc(d.type)}" data-doc="${d.id}"><div class="card-top"><span class="file-badge">${d.isChat?'카카오톡':esc(d.type)}</span><span class="tag-dot">${d.sample?'예시':persistent?'저장됨':'세션 자료'}</span></div><h3>${esc(d.title)}</h3><p>${esc(d.summary||'원본 보관 완료 · 분석 대기')}</p><div class="card-bottom"><span>${esc(groupBy(d.group).short)}</span><time>${d.date.slice(5).replace('-','.')}</time></div></button>`;}
let lastCategoryMenu = '';
function renderCategoryNav(){
 const menu=$('#category-nav');
 const markup=groups.map(group=>{
   const count=docs.filter(doc=>doc.group===group.id).length;
   if(!count)return '';
   const current=state.group===group.id?' aria-current="page"':'';
   return `<button type="button" class="topic-nav" data-group="${group.id}" style="--topic:${group.color}"${current}><span class="topic-dot"></span>${group.short}<span class="count">${count}</span></button>`;
 }).join('') || `<p class="menu-empty">${persistent && archiveSequence<0?'주제를 불러오는 중입니다.':'자료를 저장하면 주제별 공간이 생깁니다.'}</p>`;
 if(markup===lastCategoryMenu)return;
 const focused=menu.contains(document.activeElement) && document.activeElement.dataset.group;
 lastCategoryMenu=markup;
 menu.innerHTML=markup;
 if(focused)(menu.querySelector('[data-group="'+focused+'"]') || $('[data-nav-section="topics"]')).focus();
}
function emptyLibraryState(){
 if(archiveSequence<0)return {title:'자료함 연결 중',hint:'자료함을 불러오는 중입니다.'};
 if(!importJobs.length)return {title:'첫 자료를 저장해 보세요',hint:'파일을 넣거나 첫 메모를 작성해 보세요.',action:'upload',label:'자료 넣기'};
 const failures=importJobs.filter(job=>bucket(job)==='failed').length;
 if(failures===importJobs.length){
   return {title:'자료 처리 실패 '+failures+'건',hint:'자료 처리에 실패했습니다. 실패한 작업에서 원인을 확인하고 다시 시도하세요.',action:'show-failed-jobs',label:'실패한 작업 보기'};
 }
 return {title:'검색 준비 중인 자료함',hint:failures?'자료를 처리하고 있습니다. 실패한 작업도 처리 현황에서 확인하세요.':'처리 현황에서 자료의 상태를 확인하세요.',action:'show-jobs',label:'처리 현황'};
}
function emptyLibraryButton(empty,style){
 return empty?.action?`<button class="${style}" data-action="${empty.action}">${empty.label}</button>`:'';
}
function noticeCards(changes){
 function source(ref,side){
   return `<div class="notice-source"><small>${side}</small><strong>${esc(ref.value)}</strong>
    <span>${esc(ref.stamp)} · ${esc(ref.title)}</span>
    <button type="button" class="link-button" data-notice-doc="${esc(ref.job)}" data-rev="${ref.revision}" data-seq="${ref.seq}" data-value="${esc(ref.value)}">${side} 원문 열기</button></div>`;
 }
 return '<h2>바뀐 안내</h2>'+changes.map(c=>`<article class="notice-change"><h3>${esc(c.event)} <small>${esc(c.field)} 변경</small></h3>
   <div class="notice-pair">${source(c.before,'변경 전')}${source(c.after,'변경 후')}</div></article>`).join('');
}
function render(){
 const result=visibleDocs(), count=result.length;
 const unfiltered=!(state.query || state.group) && state.format==='all' && state.date==='all';
 const emptyLibrary=persistent && unfiltered && !docs.length?emptyLibraryState():null;
 $('.page-heading').hidden=state.view==='space' && unfiltered;
 const emptyAction=emptyLibraryButton(emptyLibrary,'subtle');
 if(persistent && state.view==='recent' && state.date!=='week') state.view='library';
 $('#nav-count').textContent=docs.length;
 const searching=persistent && state.query && state.view!=='jobs';
 const awaitingSearch=searching && (searchResult.query!==state.query || searchResult.status==='loading');
 const failedSearch=searching && searchResult.query===state.query && searchResult.status==='error';
 const feedback=$('#search-feedback');
 feedback.hidden=!(awaitingSearch || failedSearch);
 $('#search-message').textContent=failedSearch?'검색 결과를 불러오지 못했습니다. '+searchResult.message:awaitingSearch?'자료함에서 찾는 중입니다.':'';
 $('#retry-search').hidden=!failedSearch;
 const visibleIds=new Set(result.map(d=>d.id));
 const changes=searching && !awaitingSearch && !failedSearch
   ? (searchResult.changes||[]).filter(c=>c.matches.some(id=>visibleIds.has(id))) : [];
 const noticesPanel=$('#notice-changes');
 noticesPanel.hidden=!changes.length;
 noticesPanel.innerHTML=changes.length?noticeCards(changes):'';
 // A background search error can invalidate results while the open document is still editable.
 const keepDetail=!feedback.hidden && !!docBy(state.selected);
 $('.primary-content').classList.toggle('hidden',keepDetail);
 $('.content-grid').classList.toggle('hidden',!feedback.hidden && !keepDetail);
 $('#result-count').textContent=failedSearch?'검색 실패':awaitingSearch?'검색 중…':`${count}개 자료${state.query?' · 키워드 일치':''}`;
 $('#clear-search').classList.toggle('hidden',!state.query);$('#reset-filters').classList.toggle('hidden',!state.query&&state.format==='all'&&state.date==='all'&&!state.group);
 renderCategoryNav();
 const title=state.view==='jobs'?'자료 처리 현황':state.query?`“${state.query}” 검색 결과`:state.group?`${groupBy(state.group).name} 공간`:state.view==='recent'?'최근 저장':state.view==='library'?'전체 자료':'나의 지식 공간';
 $('#page-title').textContent=title;$('#page-description').textContent=state.view==='jobs'?'처리 상태를 선택해 자료를 확인하세요.':state.query?'제목과 본문에서 키워드가 일치하는 자료를 찾습니다.':'저장한 자료를 검색하거나 지도에서 주제별로 둘러보세요.';
 $$('#library-menu [data-view]').forEach(b=>{
   if(b.dataset.view===state.view && (state.view==='jobs' || !state.group))b.setAttribute('aria-current','page');
   else b.removeAttribute('aria-current');
 });
 $('.workspace').classList.toggle('jobs-view',state.view==='jobs');
 $('#space-panel').classList.toggle('hidden',state.view!=='space');$('#list-panel').classList.toggle('hidden',!['library','recent'].includes(state.view));$('#jobs-panel').classList.toggle('hidden',state.view!=='jobs');
 $('#space-view').classList.toggle('active',state.view==='space');$('#list-view').classList.toggle('active',state.view==='library'||state.view==='recent');
 $('#recent-section').classList.toggle('hidden',state.view!=='space');$('#scope-summary').disabled=count===0||state.view==='jobs';
 $('#back').disabled=!state.history.length;$('#crumb').textContent=state.group?' / '+groupBy(state.group).short:'';
 $('#map-title').textContent=state.query?`${count}개의 자료를 찾았어요.`:state.group?groupBy(state.group).desc:'나의 우주 지도';
 $('#map-hint').textContent=emptyLibrary?emptyLibrary.hint:count===0?'검색어를 바꾸거나 필터를 초기화해 보세요.':state.group?'작은 점 또는 문서 이름을 눌러 상세를 확인하세요.':'주제 이름을 누르면 행성 안의 자료를 볼 수 있어요.';
 $('#view-all').hidden=!!emptyLibrary;
 $('#cards-heading').textContent=emptyLibrary?emptyLibrary.title:state.query?'찾은 자료':state.group?'이 공간의 자료':'최근 자료';
 $('#cards').innerHTML=result.slice(0,3).map(card).join('')|| (emptyLibrary?`<div class="empty-library"><p>${emptyLibrary.hint}</p>${emptyAction}</div>`:'<p class="muted small">조건에 맞는 자료가 없습니다.</p>');
 $('#list-panel').innerHTML=`<div class="list-heading"><span>${count}개 자료</span><span>${persistent && state.query?'관련도 순':'최근 저장 순'}</span></div>`+(result.map(d=>`<button class="result-row" data-doc="${d.id}"><span class="file-badge">${d.isChat?'카카오톡':esc(d.type)}</span><div><h3>${esc(d.title)}</h3><p>${esc((d.summary||'내용 분석 미지원 · 원본을 확인할 수 있습니다.').slice(0,110))}</p><small>${d.date} · ${esc(groupBy(d.group).short)} · ${d.sample?'예시 자료':d.status==='ready'?'텍스트 추출됨':'보관 전용'}</small></div><span class="arrow">↗</span></button>${reader.hits(d.id,hitsFor(d.id))}`).join('')|| (emptyLibrary?`<div class="empty"><h3>${emptyLibrary.title}</h3><p>${emptyLibrary.hint}</p>${emptyAction}</div>`:`<div class="empty">${ico('search')}<h3>아직 찾지 못했어요</h3><p>짧은 단어로 다시 검색하거나<br>날짜와 형식 조건을 넓혀 보세요.</p><button class="subtle" data-action="reset">검색 조건 초기화</button></div>`));
 renderJobs();renderDetail();renderGraphState();requestAnimationFrame(resize);

}
function relatedDocs(doc) {
 const shared=other=>other.tags.some(t=>doc.tags.includes(t));
 return docs.filter(other=>other.id!==doc.id && (shared(other) || (doc.group===other.group && (!persistent || doc.group!=='inbox'))))
   .sort((a,b)=>Number(shared(b))-Number(shared(a))).slice(0,3);
}
function renderDetail(){
 const d=docBy(state.selected),panel=$('#detail-panel');
 panel.hidden=!d;
 $('.content-grid').classList.toggle('with-detail',!!d);
 if(!d){
   panel.replaceChildren();
   return;
 }
 const related=relatedDocs(d);
 const field=panel.querySelector('#note');
 if(field?.dataset.id!==d.id){
   panel.innerHTML=`<div class="detail-context"></div><h3>내 메모</h3><textarea class="note-area" id="note" data-id="${d.id}" data-base="${d.noteRevision||0}" aria-label="자료에 대한 내 메모" placeholder="이 자료를 어디에 활용할까요?">${esc(notes[d.id]||'')}</textarea><div class="note-actions"><small>${d.sample?'메모만 이 브라우저에 저장':persistent?'자료에 저장되는 주석':'세션 자료의 메모'}</small><button class="link-button" data-action="save-note">저장</button></div>`;
 }else if(field.value===field.defaultValue){
   const saved=notes[d.id]||'';
   if(field.defaultValue!==saved){field.defaultValue=saved;field.value=saved;}
   field.dataset.base=String(d.noteRevision||0);
 }
 // Keep the textarea mounted so background updates preserve its caret, selection and IME session.
 const detail=panel.querySelector('.detail-context');
 detail.innerHTML=`<div class="detail-top"><span class="panel-eyebrow" style="margin:0">자료 상세</span><button class="icon-button" data-action="close-detail" aria-label="자료 상세 닫기">×</button></div><span class="file-badge">${d.isChat?'카카오톡':esc(d.type)}</span><h2 class="doc-title">${esc(d.title)}</h2><div class="doc-meta">${d.date} 저장 · ${d.sample?'시제품용 예시 자료':persistent?'내 PC에 저장됨':'이 브라우저 세션에만 보관'}</div><div class="tag-list">${d.tags.map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</div><h3>${d.sample?'요약 예시':d.analysis?'AI 요약':(d.hasText||d.text)?'본문 앞부분':'분석 상태'}</h3><p class="summary-text">${esc(d.summary||(d.status==='ready'?'빈 본문입니다.':'이 형식은 원본을 내려받아 확인할 수 있습니다.'))}</p>${(d.hasText||d.text) && !d.analysis?`<button class="citation" data-action="original">↗ ${esc(d.locator)}${d.sample?' · 예시 근거':''}</button>`:''}<div class="detail-actions"><button class="primary" data-action="original">${d.sample?'예시 원문 보기':d.webCaptured?'저장 당시 기사 보기':d.edited?'편집본 보기':'원문 보기'}</button><button class="subtle" data-action="summary">${ico('spark')}요약</button></div>
 ${d.durable ? `<button type="button" class="task-button delete-document" data-delete-doc="${esc(d.id)}">자료 삭제</button>` : ''}
 ${!d.sample && d.status === 'ready' && ['TXT', 'MD'].includes(d.type) ? `<button class="task-button body-edit" data-edit-doc="${d.id}">본문 편집</button>` : ''}${reader.hits(d.id,hitsFor(d.id))}${d.error?'<p class="modal-note">'+esc(d.error)+'</p>':''}${d.webCaptured?`<p class="web-origin"><a href="${esc(d.webUrl)}" target="_blank" rel="noopener noreferrer">원문 링크 열기 ↗</a><small>${esc(new Date(d.webCaptured).toLocaleString('ko-KR'))} 저장</small></p>`:''}${d.canImportBookmarks?`<button class="task-button" data-import-bookmarks="${d.id}">이 파일의 북마크 수집</button>`:''}${d.durable?insights.controls(d):''}<h3>연결된 자료 <span class="muted">${related.length}</span></h3>${related.map(x=>`<button class="related-row" data-doc="${x.id}">${ico('file')}<span>${esc(x.title)}<small>${x.tags.some(t=>d.tags.includes(t))?'공통 키워드: '+esc(x.tags.filter(t=>d.tags.includes(t)).join(', ')):'같은 주제: '+esc(groupBy(d.group).short)} · ${d.sample?'예시 관계':'텍스트 규칙'}</small></span></button>`).join('')||'<p class="small muted">아직 연결된 자료가 없습니다.</p>'}`;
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
  if(job.visual?.state==='blocked')return 'failed';
  if(['queued','reading'].includes(job.visual?.state))return 'active';
  return ['queued', 'reading'].includes(job.status) ? 'active' : job.status;
}

function jobRow(job) {
  const {id, title, type, status} = job;
  const detail = job.visual?.state==='blocked' ? (job.visual.error+' · 재시도 시 구독 사용량이 추가될 수 있습니다.') : {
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
  } else if(status==='failed' && job.reason==='web'){
    actions=`<a class="task-button" href="${esc(job.webUrl)}" target="_blank" rel="noopener noreferrer">원래 주소 열기 ↗</a>
      <button class="task-button retry" data-link-retry="${id}" data-attempt="${job.attempts}">주소 다시 수집</button>`;
  } else if (status === 'failed') {
    if ((job.file || job.durable) && job.reason!=='size') actions += `<button class="task-button" data-failed-file="${id}">원본 받기</button>`;
    if (job.reason === 'read') actions += `<button class="task-button retry" data-retry="${id}">다시 시도</button>`;
    actions += `<button class="task-button" data-replace="${id}">파일 선택 후 재시도</button>`;
  }
  if(job.visual?.state==='blocked')actions += `<button class="task-button" data-visual-retry="${id}">미완료 쪽 다시 읽기</button>`;
  return `<article class="job-record" data-job-id="${id}"><span class="file-badge">${esc(type)}</span>
    <div class="job-info"><strong>${esc(title)}</strong><p>${job.attempts > 1 ? `재시도 ${job.attempts - 1}회 · ` : ''}${esc(detail)}${job.durable && job.error && status!=='failed'?' · '+esc(job.error):''}${job.durable && status==='ready' && job.hasText?' · AI '+esc(aiLabels[job.aiState]||'미요청'):''}</p></div>
    <div class="job-controls"><span class="job-state ${bucket(job)}">${job.visual && job.visual.state!=='local'?visualStatus(job.visual):jobLabels[status]}</span>${actions}</div></article>`;
}

function renderJobs() {
  $('#jobs-count').textContent = importJobs.length || '';
  const visible = importJobs.filter(job => jobFilter === 'all' || bucket(job) === jobFilter);
  const totals = jobGroups.map(([key,label]) => {
    const number = importJobs.filter(job => bucket(job) === key).length;
    return `<button class="job-stat ${key}" data-job-filter="${key}" aria-pressed="${jobFilter === key}"><span>${label}</span><strong>${number}</strong></button>`;
  }).join('');
  const empty = importJobs.length ? '이 상태의 자료가 없습니다.' : '파일을 놓거나 메모를 작성하면 여기에 처리 결과가 표시됩니다.';
  $('#jobs-panel').innerHTML = `<div class="queue-header"><h2>${persistent?'내 PC의 처리 기록':'이번 세션'}</h2><span>총 ${importJobs.length}건</span></div>
    <div class="job-stats">${totals}</div>
    <div class="queue-heading"><h3>${jobFilter === 'all' ? '전체 자료' : jobGroups.find(([key]) => key === jobFilter)[1]} <small>${visible.length}</small></h3>
    ${jobFilter !== 'all' ? '<button class="link-button" data-job-filter="all">전체 보기</button>' : ''}</div>
    ${visible.map(jobRow).join('') || `<div class="queue-empty">${empty}</div>`}`;
}

function showJobs(filter='all') {
  checkpoint();
  Object.assign(state, {view: 'jobs', selected: null});
  jobFilter = filter;
  syncInputs();
  render();
  if ($('#library').getBoundingClientRect().top > 0) enterLibrary();
}

function modal(title,desc,body){$('#modal-content').innerHTML=`<div class="modal-head"><div><h2 id="dialog-title">${title}</h2><p>${desc}</p></div><button class="icon-button" data-action="close-modal" aria-label="대화상자 닫기">×</button></div><div class="modal-body">${body}</div>`;if(!$('#modal').open)$('#modal').showModal();}

function uploadModal(tab = 'file', editing = null, linkDraft = '') {
  const linkMode=persistent && tab==='link';
  const textMode = tab === 'text';
  const tabs = editing ? '' : `<div class="tabs"><button class="${tab==='file' ? 'active' : ''}" data-upload-tab="file">파일 넣기</button><button class="${textMode ? 'active' : ''}" data-upload-tab="text">메모 작성</button>${persistent?'<button class="'+(linkMode?'active':'')+'" data-upload-tab="link">URL·북마크</button>':''}</div>`;
  const draftKey = editing?.id || 'new';
  const draft = editorDrafts.get(draftKey) || {title: editing?.title || '', body: editing?.text || ''};
  const editor = `<label for="text-title">제목</label><input id="text-title" type="text" placeholder="예: 기말 발표 아이디어">
    <label for="text-content">본문</label><textarea id="text-content" class="body-editor" placeholder="기억해 둘 내용을 작성하세요."></textarea>
    <p class="editor-error" id="editor-error" role="alert"></p><button class="primary" id="save-text">${editing ? '변경 저장' : '메모 넣기'}</button>`;
  const picker = `<label class="dropzone" id="dropzone">${ico('upload')}<strong>파일을 끌어 놓거나 선택하세요</strong><p>${persistent?'PDF · Word · Excel · PPTX · HWPX · 카카오톡 대화 TXT · 일반 TXT · Markdown · CSV는 본문을 검색합니다.':'TXT · Markdown (.md) · CSV는 본문까지 검색합니다.'}<br>그 외 형식은 원본을 보관합니다. 파일당 최대 20 MiB(20,971,520바이트)</p><input id="file-input" type="file" multiple aria-label="추가할 파일 선택"></label>`;
  const linkForm=`<form id="link-form"><label for="link-address">기사 또는 YouTube 영상 주소</label>
    <input id="link-address" type="url" required maxlength="4096" placeholder="https://…" autocomplete="off">
    <p class="editor-error" id="link-error" role="alert"></p><button class="primary">링크 저장</button></form>
    <label class="dropzone">${ico('upload')}<strong>북마크 파일 가져오기</strong><p>브라우저에서 내보낸 북마크 HTML, .url, .webloc</p>
    <input id="bookmark-file" type="file" accept=".html,.htm,.url,.webloc" multiple></label>`;
  modal(editing ? '본문 편집' : textMode ? '메모 작성' : '자료 넣기',
    editing ? '저장하면 제목과 본문이 검색에 반영됩니다.' : persistent?'추가한 자료는 내 PC에 저장됩니다.':'추가한 자료는 이 브라우저 세션에 보관됩니다.', tabs + (linkMode ? linkForm : textMode ? editor : picker));
  if (persistent && !editing) {
    const label=document.createElement('label');
    label.className='upload-ai';
    const scope=linkMode?'수집한 기사 본문 또는 영상 자막을':textMode?'이 메모 본문을':'파일 본문 또는 북마크로 수집한 기사 본문·영상 자막을';
    label.innerHTML='<input type="checkbox" id="upload-ai"> '+scope+' 내 ChatGPT 구독으로 보내 자동 정리';
    label.querySelector('input').checked=autoNew;
    $('#modal .tabs').after(label);
    if(!textMode && !linkMode){
      const visual=document.createElement('label');
      visual.className='upload-ai';
      visual.innerHTML='<input type="checkbox" id="upload-visual"> 이 파일의 이미지 전송 허용 · 스크린샷과 PDF의 텍스트 없는 쪽을 내 ChatGPT 구독으로 한 번 읽고 PC에 저장';
      label.after(visual);
    }
  }
  if(linkMode){
    const field=$('#link-address'),form=$('#link-form'),error=$('#link-error');
    field.value=linkDraft;
    let lastURL,key;
    form.onsubmit=async e=>{
      e.preventDefault();
      const url=field.value.trim();
      if(url!==lastURL){key=crypto.randomUUID();lastURL=url;}
      const button=form.querySelector('button');
      button.disabled=true;
      try{
        await libraryRequest('web-links','POST',{key,url,allow_ai:$('#upload-ai').checked});
        if(form.isConnected){$('#modal').close();showJobs();}
        await refreshLibrary();
      }catch(err){error.textContent=err.message;}
      finally{button.disabled=false;}
    };
    $('#bookmark-file').onchange=e=>addFiles([...e.target.files],null,$('#upload-ai').checked);
    field.focus();
    return;
  }
  if (!textMode) {
    $('#file-input').onchange = event => addFiles([...event.target.files],null,$('#upload-ai')?.checked,$('#upload-visual')?.checked);
    return;
  }
  const title = $('#text-title'), body = $('#text-content');
  title.value = draft.title;
  body.value = draft.body;
  let baseRevision=draft.baseRevision ?? editing?.revision;
  const remember = () => editorDrafts.set(draftKey, {title: title.value, body: body.value, baseRevision});
  title.oninput = body.oninput = remember;
  $('#save-text').onclick = async () => {
    const name = title.value.trim() || '새로운 메모';
    if (!body.value.trim() || new Blob([body.value]).size > maxFileSize) {
      $('#editor-error').textContent = !body.value.trim() ? '본문을 입력해 주세요.' : '본문을 20 MiB 이하로 줄여 주세요.';
      body.focus();
      return;
    }
    const content = body.value;
    if(persistent && editing) {
      const submit=$('#save-text'), error=$('#editor-error');
      submit.disabled=true;
      try {
        await libraryRequest('documents/'+editing.id,'PATCH',{revision:baseRevision,title:name,body:content});
      } catch(err) {
        error.textContent=err.message;
        if(err.status===409) {
          try {
            const path='documents/'+editing.id;
            const current=await libraryRequest(path);
            const latest=await libraryRequest(path+'/versions/'+current.revision+'/content');
            error.textContent += ' 현재 저장된 제목과 본문 · '+latest.title+' · '+latest.body;
            editorDrafts.set(draftKey,{title:name,body:content,baseRevision:latest.revision});
            submit.textContent='최신 버전을 확인하고 내 초안 저장';
            baseRevision=latest.revision;
          } catch(lookupError) { error.textContent+=' '+lookupError.message; }
        }
        submit.disabled=false;
        return;
      }
      editorDrafts.delete(draftKey);
      if(submit.isConnected) $('#modal').close();
      await refreshLibrary();
      toast('편집본을 내 PC에 저장했습니다.');
      return;
    }
    editorDrafts.delete(draftKey);
    $('#modal').close();
    if (!editing) {
      addFiles([new File([content], name + '.txt', {type: 'text/plain'})], name,$('#upload-ai')?.checked);
      return;
    }
    editing.title = name;
    editing.text = content;
    editing.summary = content.slice(0,140);
    editing.edited = true;
    delete editing.planSummary;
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

function addFiles(files, memoTitle = null, allowAI, allowVisual=false) {
  if(persistent) { void uploadBatch(files,memoTitle,null,allowAI,allowVisual); return; }
  if (!files.length) return;
  const batch = files.map(file => ({id: crypto.randomUUID(), file, title: memoTitle || file.name,
    authoredMemo: memoTitle !== null, type: fileType(file), status: 'queued', error: '', attempts: 0}));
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
    job.error = '파일이 20 MiB를 초과합니다. 크기를 줄인 파일을 다시 선택하세요.';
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
  docs.unshift({id: job.id, authoredMemo:job.authoredMemo, group:'inbox', title:job.title, type:job.type, date:localDate(), tags:['새 자료'],
    text:body, summary:body.slice(0,140), locator:'본문 앞부분', status:job.status, sample:false, file});
  rebuildGraph();
  if (state.view === 'jobs') {
    $('#nav-count').textContent = docs.length;
    // Update navigation without disturbing a note being typed in the detail pane.
    renderCategoryNav();
  } else if (document.activeElement?.id !== 'note') render();
}

function retryJob(job, replacement) {
  if(persistent) {
    if(!job || job.status!=='failed') return;
    const file=replacement||job.file;
    if(file) void uploadBatch([file],replacement?null:job.memoTitle,job);
    return;
  }
  if (!job || job.status !== 'failed') return;
  if (replacement) {
    job.file = replacement;
    job.authoredMemo = false;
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

async function original(){const d=docBy(state.selected);if(!d)return;
 if(d.hasLocations){
   const hit=hitsFor(d.id)?.[0];await reader.show(d.id,d.revision,hit?.seq||1,reader.tokens(state.query));return;
 }
 if(!await loadBody(d) || state.selected!==d.id)return;
 let body='';
 if(d.sample){body=`<div class="answer-label">실제 ${esc(d.type)} 파일이 아닌 예시 본문입니다</div><div class="reading"><h3>${esc(d.title)}</h3>${esc(d.text)}</div><div class="modal-note">위치 표시 ${esc(d.locator)}는 화면 설계를 위한 가상 정보입니다.</div>`;}
 else if(d.status==='ready'){body=`<div class="reading">${esc(d.text)||'빈 본문입니다.'}</div>${d.edited?'<button class="task-button" data-action="download-edited">편집본 내려받기</button>':''}<button class="primary" style="margin-top:15px" data-action="download-original">원본 내려받기</button>`;}
 else{body=`<p class="answer-text">${esc(d.error||'이 형식은 미리보기를 지원하지 않습니다.')} ${persistent?'내 PC':'현재 세션'}에 보관한 원본을 내려받아 확인할 수 있습니다.</p><button class="primary" data-action="download-original">원본 내려받기</button>`;}
 modal(d.sample?'예시 원문':d.edited?'편집본 확인':'원문 확인',esc(d.title),body);
}
const reader=sourceUI({request:libraryRequest,modal,esc,toast});
const openQuizzes=quizUI({request:libraryRequest,modal,esc,evidence:reader.evidence});
const openTaste=tasteUI({request:libraryRequest,modal,esc});
const insights=analysisUI({showEvidence:reader.evidence,request:libraryRequest,modal,esc,groups,refresh:refreshLibrary,toast});
const planUI = createPlanUI({escape: esc, openModal: modal, summarizeSaved:(doc,model)=>libraryRequest('documents/'+doc.id+'/summary','POST',{revision:doc.revision,model}), showOriginal(id) { selectDoc(id); original(); }});
async function summary(scope=false){
 if(scope && persistent){insights.scope(visibleDocs(),{query:state.query});return;}
 const selected=docBy(state.selected);
 if(!scope && selected?.analysis){insights.grounded(selected);return;}
 if(!scope && planUI.local && docBy(state.selected)?.authoredMemo) {
   const doc=docBy(state.selected);
   if(await loadBody(doc) && state.selected===doc.id) planUI.showMemo(doc);
   return;
 }
 if(persistent && selected){insights.scope([selected],{singleDocument:true});return;}
 const ds=scope?visibleDocs():[docBy(state.selected)].filter(Boolean);const usable=ds.filter(d=>d.hasText||d.text);modal(scope?'이 공간의 자료 요약':'자료 요약',`${ds.length}개 선택 · ${usable.length}개 본문 확인 가능`,`<span class="answer-label">${ds.every(d=>d.sample)?'사전에 작성한 요약 예시':'본문 발췌'}</span><div class="answer-text">${usable.length?usable.slice(0,6).map(d=>`<p>${esc(d.summary||d.text.slice(0,140))}</p><button class="source-item" data-source="${d.id}">↗ ${esc(d.title)} · ${esc(d.locator)}</button>`).join(''):'선택한 자료에서 읽을 수 있는 본문이 없습니다. 원본을 확인해 주세요.'}</div><div class="modal-note">${usable.length>6?`${usable.length}개 중 앞의 6개만 표시했습니다. `:''}${ds.length-usable.length}개 자료는 본문을 읽지 못했습니다. 실제 서비스에서는 대상 범위와 인용 근거를 AI 응답에 연결합니다.</div>`);}
function subscriptionSettings(){
 modal('ChatGPT 구독','연결한 계정과 사용할 모델을 확인하세요.',
   '<div id="ai-settings" class="plan-controls"></div><p><a class="task-button" href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">사용량 관리</a></p>');
 void planUI.controls($('#ai-settings'));
}
function settings(){modal('공간 설정',persistent?'탐색 옵션과 내 PC의 자료 저장 방식을 확인하세요.':'예시 체험에서 추가한 자료는 새로고침 전까지 이 탭에 보관됩니다.',`<div class="setting-row"><div><strong>움직임 줄이기</strong><p><span id="motion-description">${systemMotion.matches?'기기의 움직임 줄이기 설정이 적용되어 있습니다.':'카메라 이동 애니메이션과 자동 회전을 멈춥니다.'}</span></p></div><input id="motion-setting" type="checkbox" aria-label="움직임 줄이기" ${reduceMotion?'checked':''} ${systemMotion.matches?'disabled':''}></div><div class="setting-row"><div><strong>파일 저장</strong><p>추가한 파일은 ${persistent?'내 PC에 저장됩니다.':'새로고침 전까지만 보관됩니다.'}<br>${persistent?'원본·편집본·요약·주석과 작업 기록은 자료 볼륨에 보관됩니다.':'예시 자료의 주석과 표시 설정은 브라우저에 저장됩니다.'}</p></div></div><div class="setting-row"><div><strong>자료 주석 내보내기</strong><p>자료 상세의 ‘내 메모’에 쓴 주석을 JSON 파일로 저장합니다.</p></div><button class="subtle" data-action="export-notes">내보내기</button></div><div class="modal-note">Docker는 계정 연결을 보존합니다. ${persistent?'저장한 메모와 요약은 다시 접속해도 열 수 있습니다. 백업·복원 방법은 저장소 README의 ‘자료 백업과 복원’에 있습니다.':'체험용 자료는 현재 탭에서만 열 수 있습니다.'}</div>`);$('#motion-setting').addEventListener('change',e=>{personalMotionOff=e.target.checked;try{localStorage.setItem('archive.motion',personalMotionOff?'off':'on');}catch{}applyMotionPreference();toast('탐색 설정을 적용했습니다.');});
 if(persistent){
   const label=document.createElement('label');label.className='setting-row';
   label.innerHTML='<span><strong>새 자료 자동 정리</strong><p>앞으로 넣는 자료의 읽을 수 있는 본문을 내 ChatGPT 구독으로 보냅니다. 자료별로 변경할 수 있습니다.</p></span><input type="checkbox" id="auto-new">';
   $('#motion-setting').closest('.setting-row').after(label);
   const input=$('#auto-new');input.checked=autoNew;
   input.onchange=async()=>{input.disabled=true;try{await libraryRequest('analysis-settings','PUT',{enabled:input.checked});await refreshLibrary();}catch(e){input.checked=autoNew;toast(e.message);}finally{input.disabled=false;}};
 }else if(location.protocol==='http:' && location.hostname==='127.0.0.1'){
   const link=document.createElement('a');
   link.className='task-button';
   link.href='/#library';
   link.textContent='내 자료함으로';
   $('#modal .modal-body').append(link);
 }

}
function download(blob,name){const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1500);}

// Real Three.js scene. All libraries are vendored locally; no network requests.
const meshRoot=new THREE.Group(),linkRoot=new THREE.Group();
let orbitHeld=false, resumeOrbitAt=0;
function applyMotionPreference(){
 reduceMotion=systemMotion.matches || personalMotionOff;
 document.documentElement.classList.toggle('reduced-motion',reduceMotion);
 const setting=$('#motion-setting');
 if(setting){
   setting.checked=reduceMotion;
   setting.disabled=systemMotion.matches;
   $('#motion-description').textContent=systemMotion.matches?'기기의 움직임 줄이기 설정이 적용되어 있습니다.':'카메라 이동 애니메이션과 자동 회전을 멈춥니다.';
 }
 if(!controls)return;
 controls.autoRotate=false;
 controls.enableDamping=!reduceMotion;
 if(reduceMotion && animTarget){
   camera.position.copy(animTarget.position);
   controls.target.copy(animTarget.target);
   animTarget=null;
   controls.update();
 }
}
systemMotion.addEventListener('change',applyMotionPreference);
function pauseOrbit(){
 resumeOrbitAt=performance.now()+1200;
 if(controls){
   controls.autoRotate=false;
   controls.enableDamping=!reduceMotion;
 }
}
function initScene(){try{scene=new THREE.Scene();scene.fog=new THREE.FogExp2('#171025',.0035);camera=new THREE.PerspectiveCamera(42,1,.1,1000);camera.position.set(0,26+overviewTarget[1],112);renderer=new THREE.WebGLRenderer({alpha:true,antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setClearColor(0x000000,0);$('#scene').appendChild(renderer.domElement);controls=new OrbitControls(camera,renderer.domElement);controls.target.fromArray(overviewTarget);controls.update();
 controls.addEventListener('start',()=>{orbitHeld=true;animTarget=null;pauseOrbit();});
 controls.addEventListener('end',()=>{orbitHeld=false;pauseOrbit();});
 controls.addEventListener('change',()=>{labelsDirty=true;});controls.enableDamping=!reduceMotion;controls.dampingFactor=.08;controls.minDistance=15;controls.maxDistance=350;controls.maxPolarAngle=Math.PI*.88;controls.autoRotateSpeed=.35;scene.add(meshRoot,linkRoot);scene.add(new THREE.AmbientLight(0xffffff,2));const light=new THREE.DirectionalLight(0xeee0ff,3);light.position.set(10,30,60);scene.add(light);
 const points=[];let seed=91;const rand=()=>{seed=(seed*16807)%2147483647;return(seed-1)/2147483646;};for(let i=0;i<260;i++)points.push((rand()-.5)*220,(rand()-.5)*150,(rand()-.5)*130-20);const pg=new THREE.BufferGeometry();pg.setAttribute('position',new THREE.Float32BufferAttribute(points,3));scene.add(new THREE.Points(pg,new THREE.PointsMaterial({color:0xc5b8e4,size:.24,transparent:true,opacity:.62})));
 const grid=new THREE.GridHelper(170,24,0x6c5298,0x4a3c63);grid.position.y=-32;grid.material.transparent=true;grid.material.opacity=.18;scene.add(grid);sceneReady=true;rebuildGraph();resize();
 let down=null;renderer.domElement.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY];animTarget=null;});renderer.domElement.addEventListener('wheel',()=>animTarget=null,{passive:true});renderer.domElement.addEventListener('pointerup',e=>{if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>5)return;const r=renderer.domElement.getBoundingClientRect();const ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1),camera);const hit=ray.intersectObjects(meshRoot.children.filter(m=>m.visible && (m.userData.group || m.userData.docId)))[0];if(hit?.object.userData.group){focusGroup(hit.object.userData.group);}else if(hit){const doc=docBy(hit.object.userData.docId);if(doc&&eligible(doc))selectDoc(doc.id);}});
 renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();sceneReady=false;$('#scene-fallback').classList.remove('hidden');toast('3D 연결이 중단되었습니다. 목록 보기를 이용해 주세요.');});
 new IntersectionObserver(([panel]) => {
   lastFrameTime = performance.now();
   renderer.setAnimationLoop(panel.isIntersecting ? animate : null);
 }).observe($('#space-panel'));
}catch(e){sceneReady=false;$('#scene-fallback').classList.remove('hidden');console.warn('3D unavailable:',e.message);}}
function line(a,b,color,opacity=.2){const geometry=new THREE.BufferGeometry().setFromPoints([a,b]);const m=new THREE.Line(geometry,new THREE.LineBasicMaterial({color,transparent:true,opacity}));linkRoot.add(m);return m;}
function rebuildGraph(){if(!sceneReady)return;for(const root of [meshRoot,linkRoot]){while(root.children.length){const m=root.children[0];root.remove(m);m.geometry?.dispose();if(Array.isArray(m.material))m.material.forEach(x=>x.dispose());else m.material?.dispose();}}nodeMeshes=[];labelEls=[];$('#labels').replaceChildren();
 for(const g of groups){const children=docs.filter(d=>d.group===g.id);if(!children.length)continue;const center=new THREE.Vector3(...g.pos);const halo=new THREE.Mesh(new THREE.SphereGeometry(11.2,24,16),new THREE.MeshBasicMaterial({color:g.color,transparent:true,opacity:.035,depthWrite:false}));halo.position.copy(center);meshRoot.add(halo);
 const core=new THREE.Mesh(new THREE.SphereGeometry(1.05,22,16),new THREE.MeshBasicMaterial({color:g.color}));
 core.position.copy(center);core.userData.group=g.id;meshRoot.add(core);
 const ring=new THREE.Mesh(new THREE.TorusGeometry(10.8,.035,8,80),new THREE.MeshBasicMaterial({color:g.color,transparent:true,opacity:.22}));ring.position.copy(center);ring.rotation.set(1.1,.3,0);meshRoot.add(ring);
 const cl=document.createElement('button');cl.className='cluster-label';cl.style.setProperty('--topic',g.color);cl.innerHTML=`<span class="topic-dot"></span>${g.short}<small>${children.length}</small><span class="label-arrow">↗</span>`;cl.setAttribute('aria-label',g.name+' 공간 들어가기');cl.onclick=()=>focusGroup(g.id);$('#labels').append(cl);labelEls.push({el:cl,pos:center.clone().add(new THREE.Vector3(0,10,0)),group:g.id,cluster:true});
 children.forEach((d,i)=>{const a=i*2.399963,rad=4+Math.sqrt(i+1)*2.2;const pos=center.clone().add(new THREE.Vector3(Math.cos(a)*rad,Math.sin(a)*rad*.75,Math.sin(i*1.7)*5));const m=new THREE.Mesh(new THREE.SphereGeometry(.75,18,14),new THREE.MeshStandardMaterial({color:g.color,emissive:g.color,emissiveIntensity:.4,roughness:.5,metalness:.05,transparent:true}));m.position.copy(pos);m.userData.docId=d.id;meshRoot.add(m);nodeMeshes.push(m);const edge=line(center,pos,g.color,.17);edge.userData.docId=d.id;const label=document.createElement('button');label.className='cluster-label doc-label';label.textContent=d.title;label.setAttribute('aria-label',d.title+' 상세 보기');label.onclick=()=>selectDoc(d.id);$('#labels').append(label);labelEls.push({el:label,pos:pos.clone().add(new THREE.Vector3(0,2.5,0)),group:g.id,docId:d.id});});
 }
 const pairs=persistent?[]:[['d1','d23'],['d1','d11'],['d13','d21']];
 if(persistent){
   const seen=new Set();
   for(const doc of docs)for(const other of relatedDocs(doc)){
     const pair=[doc.id,other.id].sort(), key=pair.join('/');
     if(!seen.has(key)){seen.add(key);pairs.push(pair);}
   }
 }
 for(const [a,b] of pairs){const ma=nodeMeshes.find(m=>m.userData.docId===a),mb=nodeMeshes.find(m=>m.userData.docId===b);if(ma&&mb)line(ma.position,mb.position,0x66879a,.13);}renderGraphState();}
function renderGraphState(){if(!sceneReady)return;labelsDirty=true;const ids=new Set(visibleDocs().map(d=>d.id));for(const m of nodeMeshes){const yes=ids.has(m.userData.docId);m.material.opacity=yes?1:.1;m.scale.setScalar(state.selected===m.userData.docId?1.7:1);m.material.emissiveIntensity=state.selected===m.userData.docId?1.5:.4;}linkRoot.children.forEach(l=>{l.material.opacity=l.userData.docId?(ids.has(l.userData.docId)?.17:.025):.1;});for(const lab of labelEls){const gDocs=docs.filter(d=>d.group===lab.group&&ids.has(d.id));const show=lab.cluster?(!state.group||state.group===lab.group):((state.group===lab.group&&ids.has(lab.docId))||state.selected===lab.docId||(state.query&&ids.has(lab.docId)));lab.el.hidden=!show;lab.el.classList.toggle('dim',!gDocs.length);lab.el.classList.toggle('selected',state.selected===lab.docId);}}
function resize(){labelsDirty=true;if(!renderer||$('#space-panel').classList.contains('hidden'))return;const r=$('#scene').getBoundingClientRect();if(r.width<1||r.height<1)return;renderer.setSize(r.width,r.height);camera.aspect=r.width/r.height;const fit=Math.max(1,1.4/camera.aspect),ratio=fit/viewportFit;camera.position.sub(controls.target).multiplyScalar(ratio).add(controls.target);if(animTarget)animTarget.position.sub(animTarget.target).multiplyScalar(ratio).add(animTarget.target);viewportFit=fit;camera.updateProjectionMatrix();}
// Keep projected titles on their nodes. When space runs out the list exposes every document.
function layoutMapLabels(){
 const layer=$('#labels').getBoundingClientRect();
 const occupied=['.breadcrumb','.space-live','.map-controls','.map-caption']
   .map(selector=>$(selector).getBoundingClientRect());
 const candidates=labelEls.filter(label=>!label.el.hidden);
 const priority=label=>label.el===document.activeElement?3:label.docId && label.docId===state.selected?2:label.cluster?1:0;
 candidates.sort((a,b)=>priority(b)-priority(a));
 const measured=candidates.map(label=>({label,width:label.el.offsetWidth,height:label.el.offsetHeight}));
 let omitted=0;
 for(const {label,width,height} of measured){
   const point=label.pos.clone().project(camera);
   const x=(point.x+1)*layer.width/2, y=(1-point.y)*layer.height/2;
   let box=null;
   if(point.z>=-1 && point.z<=1){
     box=mapLabelPosition(x,y,width,height,layer,occupied,label.cluster && !state.group);
   }
   label.el.style.visibility=box?'visible':'hidden';
   if(box){
     label.el.style.left=(box.left-layer.left+width/2)+'px';
     label.el.style.top=(box.top-layer.top+height/2)+'px';
     occupied.push(box);
   }else if(label.docId)omitted++;
 }
 const overflow=$('#map-overflow');
 if(overflow.hidden !== !omitted){
   overflow.hidden=!omitted;
   requestAnimationFrame(()=>{labelsDirty=true;});
 }
 if(omitted)overflow.textContent='숨겨진 이름표 '+omitted+'개 · 목록 보기';
}
function mapLabelPosition(x,y,width,height,layer,occupied,overviewTopic){
 // Near an edge, keep a topic's entry point on the map without pinning offscreen topics during navigation.
 if(x < -width/2 || x > layer.width+width/2 || y < -height || y > layer.height+height)return null;
 const left=layer.left+(overviewTopic?Math.max(0,Math.min(x-width/2,layer.width-width)):x-width/2);
 const origin=overviewTopic?Math.max(0,Math.min(y-height/2,layer.height-height)):y-height/2;
 for(const step of (overviewTopic?[0,1,-1,2,-2]:[0])){
   const top=layer.top+origin+step*(height+4);
   const box={left,top,right:left+width,bottom:top+height};
   if(left<layer.left || box.right>layer.right || top<layer.top || box.bottom>layer.bottom)continue;
   const blocked=occupied.some(other=>left<other.right+3 && other.left<box.right+3 &&
     top<other.bottom+3 && other.top<box.bottom+3);
   if(!blocked)return box;
 }
 return null;
}
let lastFrameTime = performance.now();
function animate(time) {
  if (!sceneReady || state.view !== 'space') return;
  const delta = Math.max(0, Math.min((time - lastFrameTime) / 1000, 0.1));
  lastFrameTime = time;
  if (animTarget) {
    camera.position.lerp(animTarget.position, 0.085);
    controls.target.lerp(animTarget.target, 0.085);
    if (camera.position.distanceTo(animTarget.position) < 0.07) animTarget = null;
  }
  const focused=document.activeElement;
  const readingLabel=$('#labels').querySelector('button:hover') ||
    (focused?.matches(':focus-visible') && $('#space-panel').contains(focused));
  controls.autoRotate=!reduceMotion && !orbitHeld && !animTarget && !state.selected &&
    !readingLabel && !$('#modal').open && time>=resumeOrbitAt;
  // Keep drag inertia separate from the idle orbit so a focused label stops immediately.
  controls.enableDamping=!reduceMotion && !controls.autoRotate;
  controls.update(delta);
  renderer.render(scene, camera);
  if (labelsDirty) {
    layoutMapLabels();
    labelsDirty = false;
  }
}
new ResizeObserver(resize).observe($('#space-panel'));

document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(b.dataset.action==='subscription'){subscriptionSettings();return;}
 if(b.dataset.visualPolicy){const d=docBy(b.dataset.visualPolicy);void insights.change(b,'documents/'+d.id+'/visual-policy',{enabled:!d.visual.allowed});return;}
 if(b.dataset.visualRetry){void insights.change(b,'documents/'+b.dataset.visualRetry+'/visual-retry',undefined,'POST');return;}
 if(b.dataset.permission){const d=docBy(b.dataset.permission);void insights.change(b,'documents/'+d.id+'/ai-policy',{enabled:!d.allowed});return;}
 if(b.dataset.reanalyze){const d=docBy(b.dataset.reanalyze);void insights.change(b,'documents/'+d.id+'/versions/'+d.revision+'/reanalyze',undefined,'POST');return;}
 if(b.dataset.grounded){insights.grounded(docBy(b.dataset.grounded));return;}
 if(b.dataset.loc){selectDoc(b.dataset.locDoc);void reader.show(b.dataset.locDoc,Number(b.dataset.rev),Number(b.dataset.loc),reader.tokens(state.query));return;}
 if(b.dataset.allLocs){void reader.all(b.dataset.allLocs,state.query);return;}
 if(b.dataset.noticeDoc){void reader.show(b.dataset.noticeDoc,Number(b.dataset.rev),Number(b.dataset.seq),[b.dataset.value]);return;}
 if(b.dataset.doc){selectDoc(b.dataset.doc);return;}
 if(b.dataset.group){focusGroup(b.dataset.group,{allMaterials:!!b.closest('#category-nav')});return;}
 if(b.dataset.view==='jobs'){showJobs(jobFilter);return;}
 if(b.dataset.view){openLibraryView(b.dataset.view);return;}
 if(b.dataset.importBookmarks){
   b.disabled=true;
   libraryRequest('documents/'+b.dataset.importBookmarks+'/import-bookmarks','POST')
     .then(()=>{showJobs();return refreshLibrary();}).catch(e=>toast(e.message)).finally(()=>{b.disabled=false;});
   return;
 }
 if(b.dataset.linkRetry){
   b.disabled=true;
   libraryRequest('web-links/'+b.dataset.linkRetry+'/retry?attempt='+b.dataset.attempt,'POST')
     .then(refreshLibrary).catch(e=>toast(e.message)).finally(()=>{b.disabled=false;});
   return;
 }
 if(b.dataset.deleteDoc){confirmDocumentDeletion(docBy(b.dataset.deleteDoc));return;}
 if(b.dataset.uploadTab){uploadModal(b.dataset.uploadTab);return;}
 if(b.dataset.source){state.selected=b.dataset.source;renderDetail();original();return;}
 if(b.dataset.jobFilter){jobFilter=b.dataset.jobFilter;renderJobs();return;}
 if(b.dataset.openJob){selectDoc(b.dataset.openJob);$('#detail-panel .doc-title')?.scrollIntoView({block:'nearest'});return;}
 if(b.dataset.editDoc){const doc=docBy(b.dataset.editDoc);if(doc)loadBody(doc).then(ok=>{if(ok)uploadModal('text',doc);});return;}
 if(b.dataset.retry){retryJob(importJobs.find(job=>job.id===b.dataset.retry));return;}
 if(b.dataset.failedFile){const job=importJobs.find(job=>job.id===b.dataset.failedFile);if(job?.durable) serverDownload('documents/'+job.id+'/original');else if(job?.file)download(job.file,job.file.name);return;}
 if(b.dataset.replace){
   const input=document.createElement('input');
   input.type='file';
   const job=importJobs.find(item=>item.id===b.dataset.replace);
   input.onchange=()=>{if(input.files[0])retryJob(job,input.files[0]);};
   input.click();
   return;
 }
 if(b.dataset.action==='quizzes'){void openQuizzes();return;}
 if(b.dataset.action==='taste'){void openTaste();return;}
 if(b.dataset.action==='write'){uploadModal('text');return;}
 if(b.dataset.action==='show-jobs'){showJobs();return;}
 if(b.dataset.action==='show-failed-jobs'){showJobs('failed');return;}
 if(b.dataset.action==='download-edited'){
   const d=docBy(state.selected);
   if(d.durable) {serverDownload('documents/'+d.id+'/versions/'+d.revision+'/content?download=true');return;}
   const suffix='.'+d.type.toLowerCase();
   const name=d.title.toLowerCase().endsWith(suffix)?d.title:d.title+suffix;
   download(new Blob([d.text],{type:'text/plain;charset=utf-8'}),name);
   return;
 }
 const a=b.dataset.action;if(a==='upload')uploadModal();if(a==='settings')settings();if(a==='close-modal')$('#modal').close();if(a==='reset')allSpace();if(a==='close-detail')closeDetail();if(a==='original')original();if(a==='summary')summary();if(a==='save-note'&&persistent){void saveAnnotation();return;}if(a==='save-note'){notes[state.selected]=$('#note').value;try{localStorage.setItem('archive.notes',JSON.stringify(Object.fromEntries(Object.entries(notes).filter(([id])=>id.startsWith('d')))));toast('메모를 저장했습니다.');}catch{toast('이번 세션에 메모를 저장했습니다.');}}
 if(a==='download-original'){const d=docBy(state.selected);if(d?.durable)serverDownload('documents/'+d.id+'/original');else if(d?.file)download(d.file,d.file.name);}
 if(a==='export-notes')download(new Blob([JSON.stringify(notes,null,2)],{type:'application/json'}),'archive-notes.json');
 if(a==='help')modal('공간을 탐색하는 방법','3D가 기본 화면입니다. 자료는 목록으로도 찾을 수 있습니다.',`<p class="answer-text">1. 주제 이름을 누르면 해당 공간으로 이동합니다.<br>2. 드래그로 회전하고 스크롤로 확대합니다.<br>3. 작은 점이나 자료 카드를 누르면 상세가 열립니다.<br>4. “브랜드”, “견적서”, “과제”로 검색해 보세요.<br>5. 왼쪽 화살표로 이전 위치로 돌아갑니다.</p><div class="modal-note">${persistent?'개인 자료함에 넣은 파일과 메모는 이 PC에 저장됩니다. PDF·Word·Excel·PPTX·HWPX는 검색 결과에서 원문 위치를 열 수 있습니다. TXT·Markdown·CSV도 본문으로 검색합니다.':'이 체험 공간에서는 예시 자료 25건을 둘러볼 수 있습니다. 여기에 추가한 파일은 현재 탭에 보관합니다.'}</div>`);
});
document.addEventListener('change',e=>{const el=e.target;if(el.dataset.pin)void insights.change(el,'documents/'+el.dataset.pin+'/category',{category:el.value||null});});
$('#search-form').addEventListener('submit',e=>{e.preventDefault();checkpoint();state.query=$('#search').value.trim();state.selected=null;if(state.view==='jobs')state.view='space';if(persistent) void updateMatches();else render();});
$('#retry-search').onclick=()=>void updateMatches();
$('#clear-search').onclick=()=>{state.query='';syncInputs();render();};
$('#format-filter').onchange=e=>{state.format=e.target.value;state.selected=null;render();};$('#date-filter').onchange=e=>{state.date=e.target.value;state.selected=null;render();};
$('#reset-filters').onclick=allSpace;$('#home-space').onclick=allSpace;$('#brand').onclick=e=>{e.preventDefault();allSpace();};
$('#back').onclick=()=>{const old=state.history.pop();if(!old)return;Object.assign(state,{group:old.group,query:old.query,format:old.format,date:old.date,view:old.view,selected:docBy(old.selected)?.id||null});syncInputs();if(persistent)void updateMatches();else render();if(camera&&old.camera){animTarget=null;camera.position.fromArray(old.camera);controls.target.fromArray(old.target);controls.update();}};
$('#map-overflow').onclick=()=>$('#list-view').click();
$('#space-view').onclick=()=>{state.view='space';render();};$('#list-view').onclick=()=>{state.view='library';render();};$('#view-all').onclick=()=>{state.view='library';render();};$('#fallback-list').onclick=()=>{state.view='library';render();};
$('#zoom-in').onclick=()=>{if(camera){pauseOrbit();animTarget=null;camera.position.sub(controls.target).multiplyScalar(.8).add(controls.target);controls.update();}};$('#zoom-out').onclick=()=>{if(camera){pauseOrbit();animTarget=null;camera.position.sub(controls.target).multiplyScalar(1.2).add(controls.target);controls.update();}};
$('#reset-camera').onclick=()=>fly(state.group?groupBy(state.group).pos:overviewTarget,state.group?37:112);
$('#scope-summary').onclick=()=>summary(true);
$('#modal').addEventListener('click',e=>{if(e.target===$('#modal')){const r=$('#modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('#modal').close();}});
function initLibraryMenu(){
 const header=$('.library-header');
 const triggers=[...header.querySelectorAll('[data-nav-section]')];
 const panelFor=button=>document.getElementById(button.getAttribute('aria-controls'));
 let openButton=null, openedByHover=false;
 function show(button,hover=false){
   if(openButton){panelFor(openButton).hidden=true;openButton.setAttribute('aria-expanded','false');}
   openButton=button;openedByHover=hover;
   if(button){panelFor(button).hidden=false;button.setAttribute('aria-expanded','true');}
 }
 for(const [index,button] of triggers.entries()){
   button.addEventListener('pointerenter',e=>{
     if(e.pointerType==='mouse' && openButton!==button)show(button,true);
   });
   button.addEventListener('click',()=>{
     if(openedByHover && openButton===button){openedByHover=false;return;}
     show(openButton===button?null:button);
   });
   button.addEventListener('keydown',e=>{
     if(e.key==='ArrowRight' || e.key==='ArrowLeft'){
       e.preventDefault();
       const step=e.key==='ArrowRight'?1:-1;
       const next=triggers[(index+step+triggers.length)%triggers.length];
       if(openButton)show(next);
       next.focus();
     }else if(['ArrowDown','Enter',' '].includes(e.key)){
       e.preventDefault();show(button);
       const first=[...panelFor(button).querySelectorAll('button')].find(el=>el.getClientRects().length);
       first?.focus();
     }
   });
 }
 header.addEventListener('click',e=>{
   if(!openButton || e.target.closest('[data-nav-section]'))return;
   if(e.target.closest('.library-menu button'))openButton.focus({preventScroll:true});
   show(null);
 });
 header.addEventListener('pointerleave',e=>{
   if(openButton && e.pointerType==='mouse' && !panelFor(openButton).contains(document.activeElement))show(null);
 });
 header.addEventListener('focusout',e=>{
   if(e.relatedTarget && !header.contains(e.relatedTarget))show(null);
 });
 document.addEventListener('pointerdown',e=>{if(openButton && !header.contains(e.target))show(null);});
 document.addEventListener('keydown',e=>{
   if(!openButton || e.key!=='Escape' || $('#modal').open)return;
   e.preventDefault();
   openButton.focus({preventScroll:true});
   show(null);
 },true);
}

function enterLibrary(focusTarget = $('#library')) {
  focusTarget.focus({preventScroll: true});
  const motionOff = reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('#library').scrollIntoView({block: 'start', behavior: motionOff ? 'instant' : 'smooth'});
}

function initLandingScroll() {
  const library = $('#library');
  const hasScrollEnd = 'onscrollend' in document;
  let lastScrollY = scrollY;
  let startY = null;
  let touchHeld = false;
  let inMotion = false;
  let idleTimer;

  function cancel() {
    clearTimeout(idleTimer);
    startY = null;
    touchHeld = false;
    inMotion = false;
  }

  function settle() {
    const origin = startY;
    cancel();
    if (origin === null || Math.abs(scrollY - origin) <= 1) return;
    const gap = library.getBoundingClientRect().top;
    if (gap <= 1 || scrollY <= 1) return;
    const boundary = scrollY + gap;
    const threshold = Math.min(boundary, innerHeight) / 3;
    const fromLibrary = origin >= boundary / 2;
    const showIntro = fromLibrary ? gap >= threshold : scrollY < threshold;
    window.scrollTo({top: showIntro ? 0 : boundary, behavior: reduceMotion ? 'instant' : 'smooth'});
  }

  function afterMotion() {
    clearTimeout(idleTimer);
    if (!touchHeld && !inMotion) idleTimer = setTimeout(settle, 180);
  }

  function begin(event) {
    if (event.defaultPrevented || $('#modal').open || event.target.closest?.('#scene, textarea, select')) return;
    // A passive wheel event can see the new compositor position before the scroll event arrives.
    if (startY === null) startY = lastScrollY;
    afterMotion();
  }

  window.addEventListener('wheel', event => {
    if (event.ctrlKey) { cancel(); return; }
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    begin(event);
  }, {passive: true});
  window.addEventListener('touchstart', event => {
    cancel();
    if (event.touches.length !== 1) return;
    touchHeld = true;
    begin(event);
  }, {passive: true});
  window.addEventListener('touchend', () => {
    touchHeld = false;
    if (startY !== null) afterMotion();
  }, {passive: true});
  window.addEventListener('touchcancel', cancel, {passive: true});
  window.addEventListener('keydown', event => {
    if (['ArrowUp','ArrowDown','PageUp','PageDown',' '].includes(event.key) &&
        !event.altKey && !event.ctrlKey && !event.metaKey &&
        !event.target.closest?.('button, a, input, [contenteditable="true"]')) begin(event);
    else cancel();
  });

  window.addEventListener('scroll', () => {
    lastScrollY = scrollY;
    if (startY === null) return;
    inMotion = hasScrollEnd;
    const gap = library.getBoundingClientRect().top;
    const boundary = scrollY + gap;
    // A single fling from either end stops at the library entrance the first time it crosses it.
    if ((startY > boundary + 1 && gap > 1) || (startY < boundary - 1 && gap < -1)) {
      window.scrollTo({top: boundary, behavior: 'instant'});
    }
    afterMotion();
  }, {passive: true});
  document.addEventListener('scrollend', () => {
    inMotion = false;
    if (startY !== null) afterMotion();
  });
  window.addEventListener('pointerdown', event => { if (event.pointerType !== 'touch') cancel(); });
  window.addEventListener('focusin', cancel);
  window.addEventListener('hashchange', cancel);
  window.addEventListener('pagehide', cancel);
}

initLandingScroll();

$('#enter-library').addEventListener('click', event => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  enterLibrary();
});

new IntersectionObserver(([intro]) => {
  document.body.classList.toggle('library-in-view', intro.intersectionRatio <= 0.1);
}, {threshold: 0.1}).observe($('#intro'));

document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || $('#modal').open) return;
  const target = document.activeElement;
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey &&
      !target?.matches('input, textarea, select') && !target?.isContentEditable) {
    event.preventDefault();
    enterLibrary($('#search'));
  }
  if (event.key === 'Escape' && state.selected) {
    closeDetail();
  }
});
let dragDepth=0;document.addEventListener('dragenter',e=>{if([...e.dataTransfer.types].includes('Files')){dragDepth++;$('#drop-overlay').classList.remove('hidden');}});document.addEventListener('dragleave',()=>{if(--dragDepth<=0){dragDepth=0;$('#drop-overlay').classList.add('hidden');}});document.addEventListener('dragover',e=>{
 const types=[...e.dataTransfer.types];
 if(types.includes('Files')||(persistent && types.includes('text/uri-list')))e.preventDefault();
});
document.addEventListener('drop',e=>{
 e.preventDefault();dragDepth=0;$('#drop-overlay').classList.add('hidden');
 if(e.dataTransfer.files.length){
   addFiles([...e.dataTransfer.files],null,$('#modal').open?$('#upload-ai')?.checked:undefined,$('#modal').open && $('#upload-visual')?.checked);
 }else if(persistent){
   const url=e.dataTransfer.getData('text/uri-list').split(/\r?\n/).find(line=>/^https?:\/\//i.test(line));
   if(url)uploadModal('link',null,url);
 }
});
let archiveItems=[];
let refreshTask=null;
let refreshAgain=false;

function syncJobRows(){
 const localIds=new Set(uploadRows.keys());
 importJobs.splice(0,importJobs.length,...uploadRows.values(),...archiveItems.filter(j=>!localIds.has(j.id)));
}

async function updateMatches({background=false}={}){
 const run=++searchGeneration, query=state.query;
 if(!background || searchResult.query!==query || searchResult.status!=='ready'){
   searchResult={query,status:query?'loading':'idle',ids:new Set(),locations:{}};
   render();
 }
 if(!query)return;
 try {
   const result=await libraryRequest('search','POST',{query});
   if(run!==searchGeneration || query!==state.query)return;
   searchResult={query,status:'ready',ids:new Set(result.ids),locations:result.locations||{},changes:result.changes||[]};
   render();
 } catch(err){
   if(run!==searchGeneration || query!==state.query)return;
   searchResult={query,status:'error',message:err.message,ids:new Set(),locations:{}};
   render();
 }
}

function applySnapshot(snapshot){
 if(snapshot.seq===archiveSequence)return;
 const previous=new Map(snapshot.seq>archiveSequence ? docs.map(doc=>[doc.id,doc]) : []);
 archiveSequence=snapshot.seq;autoNew=snapshot.autoNew;
 archiveItems=snapshot.items.map(row=>({...row,durable:true}));
 for(const row of archiveItems){
   const local=uploadRows.get(row.id);
   if(local && row.attempts>=local.expected+1)uploadRows.delete(row.id);
 }
 notes=Object.fromEntries(archiveItems.filter(j=>j.annotation).map(j=>[j.id,j.annotation]));
 docs=archiveItems.filter(j=>j.revision>0).map(row=>{
   const old=previous.get(row.id);
   const doc=old?.revision===row.revision?old:{};
   return Object.assign(doc,row,{group:row.category||'inbox',date:new Date(row.created).toLocaleDateString('sv-SE'),
     tags:row.analysis?.tags||[],summary:row.analysis?.claims.map(c=>c.text).join(' ')||row.preview||(row.visual?.done?'이미지 판독문을 원문 보기에서 확인할 수 있습니다.':''),sample:false,edited:row.revision>1 && ['TXT','MD'].includes(row.type),locator:row.hasLocations?'원문 위치 보기':'본문 앞부분',
     planSummary:row.aiSummary?{summary:row.aiSummary,model:row.model,revision:row.revision}:null});
 });
 if(state.selected && !docBy(state.selected))state.selected=null;
 syncJobRows();
 rebuildGraph();
 render();
}

async function refreshLibrary(){
 if(refreshTask){refreshAgain=true;return refreshTask;}
 refreshTask=(async()=>{
   do {
     refreshAgain=false;
     const snap=await libraryRequest('library?since='+archiveSequence);
     if(snap.items && snap.seq!==archiveSequence){
       applySnapshot(snap);
       if(state.query)await updateMatches({background:true});
     }
     $('#storage-status').hidden=true;
   } while(refreshAgain);
 })().catch(err=>{
   $('#storage-status').textContent='자료함을 동기화하지 못했습니다. 연결 복구 후 다시 확인합니다. '+err.message;
   $('#storage-status').hidden=false;
 }).finally(()=>{refreshTask=null;});
 return refreshTask;
}

async function loadBody(doc){
 if(!doc.durable || typeof doc.text==='string')return true;
 try{
   const result=await libraryRequest('documents/'+doc.id+'/versions/'+doc.revision+'/content');
   doc.text=result.body;
   doc.planSummary=result.planSummary && {...result.planSummary,revision:doc.revision};
   return true;
 }catch(err){toast(err.message);return false;}
}

async function uploadBatch(files,memoTitle,previous=null,allowAI,allowVisual=false){
 if(!files.length)return;
 const batch=files.map(file=>{
   const id=previous?.id||crypto.randomUUID();
   // A transport retry resends the same ID, attempt and bytes. A replacement of a
   // server-side failure uses the next attempt of that same job.
   const expected=previous?.durable?previous.attempts:(previous?.expected||0);
   const job={id,file,memoTitle,expected,allowVisual:previous?.allowVisual??allowVisual,allowAI:previous?.allowAI??allowAI,title:memoTitle||file.name,type:fileType(file),
     status:'queued',attempts:expected+1,error:''};
   uploadRows.set(id,job);
   return job;
 });
 $('#modal').close();
 showJobs();
 syncJobRows();renderJobs();
 for(const job of batch){
   try{
     if(job.file.size>maxFileSize){
       const oversize=new URLSearchParams({key:job.id,name:job.title,size:job.file.size,attempt:job.expected});
       job.reason='size';
       await libraryRequest('imports/oversize?'+oversize,'POST');
     }else{
       const path=job.expected?'jobs/'+job.id+'/retry':job.memoTitle?'memos':'imports';
       const query=new URLSearchParams({key:job.id,name:job.title,attempt:job.expected});
       if(job.allowVisual && !job.expected && !job.memoTitle)query.set('allow_visual','true');
       if(job.allowAI!==undefined && !job.expected)query.set('allow_ai',job.allowAI);
       await libraryRequest(path+'?'+query,'POST',job.file,job.file.type||'application/octet-stream');
     }
     uploadRows.delete(job.id);
   }catch(err){
     job.status='failed';job.reason=job.reason||'read';job.error=err.message;
     // A rejected replacement did not supersede the previous durable input.
     if(previous?.durable && job.reason==='size'){uploadRows.delete(job.id);toast(job.error);}
   }
   await refreshLibrary();
   syncJobRows();renderJobs();
 }
}

function confirmDocumentDeletion(doc){
 if(!doc?.durable)return;
 const {id,title,filename,type,date,revision}=doc;
 const originalName=filename && filename!==title?' · '+esc(filename):'';
 modal('이 자료를 삭제할까요?',esc(type)+' · '+esc(date)+' 저장'+originalName,`
   <strong id="delete-title">${esc(title)}</strong>
   <p>자료함에서 원본과 편집본, 메모를 영구 삭제합니다. 삭제 후에는 복구할 수 없습니다.</p>
   <p class="small muted">기존 퀴즈와 AI 답변의 인용, 취향 실험의 비교 이미지는 해당 기록에 남습니다.</p>
   <p class="delete-error" role="alert"></p>
   <div class="delete-actions">
     <button type="button" class="subtle" id="cancel-delete" aria-describedby="delete-title" data-action="close-modal">취소</button>
     <button type="button" class="primary" id="confirm-delete" aria-describedby="delete-title">영구 삭제</button>
   </div>`);
 const dialog=$('#modal'),confirm=$('#confirm-delete'),cancel=$('#cancel-delete'),error=dialog.querySelector('.delete-error');
 cancel.focus();
 confirm.onclick=async()=>{
   confirm.disabled=true;
   confirm.textContent='삭제 중…';
   cancel.textContent='닫기';
   error.textContent='';
   try{
     await libraryRequest('documents/'+encodeURIComponent(id)+'?revision='+revision,'DELETE');
   }catch(err){
     if(confirm.isConnected && dialog.open){
       error.textContent=err.message;
       confirm.textContent='영구 삭제';
       confirm.disabled=err.status===404 || err.status===409;
       if(!confirm.disabled)cancel.textContent='취소';
     }else toast(err.message);
     if(err.status===404 || err.status===409)await refreshLibrary();
     return;
   }
   if(confirm.isConnected && dialog.open)dialog.close();
   editorDrafts.delete(id);
   await refreshLibrary();
   toast('자료를 삭제했습니다.');
 };
}

async function saveAnnotation(){
 const field=$('#note');
 const id=field.dataset.id, value=field.value;
 try{
   const next=await libraryRequest('documents/'+id+'/annotation','PUT',{revision:Number(field.dataset.base),text:value});
   if(field.isConnected){field.defaultValue=value;field.dataset.base=next.revision;}
   await refreshLibrary();toast('자료 주석을 저장했습니다.');
 }catch(err){toast(err.message);}
}

async function pollLibrary(){
 await refreshLibrary();
 const busy=importJobs.some(j=>['queued','reading'].includes(j.status)||['queued','running'].includes(j.aiState)||['queued','reading'].includes(j.visual?.state));
 setTimeout(pollLibrary,busy?250:3000);
}

if(persistent){
 $('#drop-overlay p').textContent='접수한 원본을 내 PC에 보관합니다.';
 document.body.classList.add('personal-library');
 void pollLibrary();
 window.addEventListener('focus',refreshLibrary);
}else{
 $('.demo-mode').hidden=false;
}
initLibraryMenu();
render();initScene();
