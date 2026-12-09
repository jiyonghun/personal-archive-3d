// Mutations acquire a fresh CSRF proof, including after the app restarts.
let sessionRequest;
export async function libraryRequest(path, method='GET', body, contentType) {
  const headers={};
  if(method!=='GET') {
    if(!sessionRequest) {
      sessionRequest=fetch('/api/session',{cache:'no-store'}).then(r=>{
        if(!r.ok) throw new Error('저장소 연결 상태를 확인하세요.');
        return r.json();
      }).finally(()=>{sessionRequest=null;});
    }
    headers['X-Archive-CSRF']=(await sessionRequest).csrf;
    if(contentType) headers['Content-Type']=contentType;
    else if(body!==undefined && !(body instanceof Blob)) {
      headers['Content-Type']='application/json'; body=JSON.stringify(body);
    }
  }
  const res=await fetch('/api/'+path,{method,body,headers,cache:'no-store'});
  if(!res.ok) {
    const data=await res.json().catch(()=>({}));
    const err=new Error(data.error || ('자료 저장소 요청 실패 · HTTP '+res.status));
    err.status=res.status;
    throw err;
  }
  return res.json();
}
export function serverDownload(path) {
  const a=document.createElement('a');
  a.href='/api/'+path; a.download=''; a.click();
}
