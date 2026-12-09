"""Fetch one public HTML page. The parent bounds the entire operation, including DNS."""
import base64
import gzip
import http.client
import ipaddress
import json
import re
import resource
import socket
import ssl
import sys
from email.message import Message
from io import BytesIO
from urllib.parse import quote, urljoin, urlsplit, urlunsplit

from .errors import ArchiveError
from . import youtube

MAX_HTML = 6 * 1024**2
MAX_BODY = 2_000_000
REDIRECTS = (301, 302, 303, 307, 308)


def public_address(address):
    ip = ipaddress.ip_address(address)
    if isinstance(ip,ipaddress.IPv6Address):
        if ip.ipv4_mapped:
            ip=ip.ipv4_mapped
        elif ip.sixtofour or ip.teredo or ip in ipaddress.ip_network("64:ff9b::/96"):
            return False
    return ip.is_global and not ip.is_multicast and not ip.is_reserved and not ip.is_loopback and not ip.is_link_local


def normalize_url(value):
    try:
        if not value or len(value)>4096 or "\\" in value or any(ord(c)<32 or ord(c)==127 for c in value):
            raise ValueError()
        uri=urlsplit(value)
        host=uri.hostname
        if uri.scheme not in ("http","https") or not host or uri.username is not None or uri.password is not None or "%" in host:
            raise ValueError()
        host=host.rstrip(".").encode("idna").decode("ascii").lower()
        try:
            ip=ipaddress.ip_address(host)
        except ValueError:
            if not re.fullmatch(r"[a-z0-9.-]+",host) or "." not in host or host.endswith((".localhost",".local")):
                raise ValueError()
        else:
            if not public_address(host):
                raise ValueError()
            if ip.version==6:
                host="["+host+"]"
        port=uri.port
        if port==0:
            raise ValueError()
        authority=host+(f":{port}" if port and port!={"http":80,"https":443}[uri.scheme] else "")
        # Encode international paths without changing existing percent escapes or query delimiters.
        path=quote(uri.path or "/",safe="/:@!$&'()*+,;=-._~%")
        query=quote(uri.query,safe="/?:@!$&'()*+,;=-._~%")
        return urlunsplit((uri.scheme,authority,path,query,""))
    except (ValueError,UnicodeError):
        raise ArchiveError("사용자 정보가 없는 공개 HTTP 또는 HTTPS 주소를 입력하세요.",422) from None


def checked_addresses(host,port):
    addresses=socket.getaddrinfo(host,port,type=socket.SOCK_STREAM,proto=socket.IPPROTO_TCP)
    if not addresses or any(not public_address(r[4][0]) for r in addresses):
        raise ArchiveError("공개 인터넷 주소만 수집할 수 있습니다.",422)
    return addresses


def open_page(url, *, method="GET", body=None, content_type=None, captions=False):
    uri=urlsplit(url)
    port=uri.port or (443 if uri.scheme=="https" else 80)
    for family,kind,proto,_,address in checked_addresses(uri.hostname,port):
        sock=socket.socket(family,kind,proto)
        try:
            sock.settimeout(6)
            sock.connect(address)
            if uri.scheme=="https":
                sock=ssl.create_default_context().wrap_socket(sock,server_hostname=uri.hostname)
        except OSError:
            sock.close()
            continue
        # Connect only to the vetted numeric address. TLS and Host still use the original name.
        cls=http.client.HTTPSConnection if uri.scheme=="https" else http.client.HTTPConnection
        conn=cls(uri.hostname,port,timeout=8)
        conn.sock=sock
        try:
            target=uri.path+("?"+uri.query if uri.query else "")
            headers={"User-Agent":"PersonalArchive/1.0","Accept":"*/*" if captions else "text/html, application/xhtml+xml",
                     "Accept-Encoding":"gzip, identity","Connection":"close"}
            if content_type:
                headers["Content-Type"]=content_type
            conn.request(method,target,body=body,headers=headers)
            with conn.getresponse() as res:
                if res.status in REDIRECTS:
                    location=res.getheader("Location")
                    if not location:
                        raise ArchiveError("이동할 주소가 없는 웹 응답입니다.",422)
                    return location,None,None
                if res.status!=200:
                    raise ArchiveError(f"사이트가 HTTP {res.status}로 응답했습니다.",422)
                if not captions and res.headers.get_content_type() not in ("text/html","application/xhtml+xml"):
                    raise ArchiveError("이 주소에서 HTML 기사를 찾지 못했습니다.",422)
                size=res.getheader("Content-Length")
                if size and int(size)>MAX_HTML:
                    raise ArchiveError("웹페이지가 6 MiB를 초과합니다.",422)
                raw=res.read(MAX_HTML+1)
                if len(raw)>MAX_HTML:
                    raise ArchiveError("웹페이지가 6 MiB를 초과합니다.",422)
                if size and int(size)!=len(raw):
                    raise ArchiveError("웹페이지 수신이 중단되었습니다.",422)
                encoding=res.getheader("Content-Encoding","identity").strip().lower()
                if encoding=="gzip":
                    with gzip.GzipFile(fileobj=BytesIO(raw)) as stream:
                        raw=stream.read(MAX_HTML+1)
                elif encoding!="identity":
                    raise ArchiveError("이 페이지의 전송 압축을 읽을 수 없습니다.",422)
                if len(raw)>MAX_HTML:
                    raise ArchiveError("압축을 푼 웹페이지가 6 MiB를 초과합니다.",422)
                return None,raw,res.getheader("Content-Type","text/html")
        finally:
            conn.close()
    raise ArchiveError("사이트에 연결하지 못했습니다. 주소와 네트워크를 확인하세요.",422)


def read_article(raw,content_type):
    import trafilatura
    from trafilatura.utils import decode_file
    from lxml import html
    message=Message()
    message["content-type"]=content_type
    charset=message.get_content_charset()
    try:
        markup=raw.decode("cp949" if charset in ("euc-kr","ks_c_5601-1987") else charset) if charset else decode_file(raw)
    except (UnicodeError,LookupError):
        markup=decode_file(raw)
    tree=html.document_fromstring(markup,parser=html.HTMLParser(no_network=True))
    titles=tree.xpath('//meta[@property="og:title"]/@content') or tree.xpath('//article//h1|//main//h1') or tree.xpath('//title|//h1')
    title=""
    if titles:
        first=titles[0]
        title=" ".join((first if isinstance(first,str) else first.text_content()).split())[:1024]
    for el in tree.xpath('//nav|//aside|//footer|//script|//style|//form|//noscript|//template|//*[@hidden]'):
        el.drop_tree()
    content=trafilatura.extract(tree,output_format="txt",include_comments=False,include_links=False,include_tables=True)
    if not content or not content.strip():
        raise ArchiveError("공개 HTML에서 읽을 본문을 찾지 못했습니다. 로그인이나 자바스크립트가 필요할 수 있습니다.",422)
    lines=[line.strip() for line in content.splitlines() if line.strip()]
    if len(content)>MAX_BODY or len(lines)>20000:
        raise ArchiveError("기사 본문이 저장 한도를 초과합니다.",422)
    return {"title":title,"lines":lines}


def capture(url):
    requested_video = youtube.video_id(normalize_url(url))
    if requested_video:
        url = youtube.watch_url(requested_video)
    seen=set()
    for _ in range(6):
        url=normalize_url(url)
        if url in seen:
            break
        seen.add(url)
        location,raw,content_type=open_page(url)
        if location is None:
            identifier = youtube.video_id(url)
            if requested_video and requested_video != identifier:
                raise ArchiveError("이 영상은 공개 상태로 열 수 없습니다.",422)
            if identifier:
                from lxml import html
                tree = html.document_fromstring(raw,parser=html.HTMLParser(encoding="utf-8",no_network=True))
                titles = tree.xpath('//meta[@property="og:title"]/@content') or tree.xpath('//title/text()')
                lang, generated, cues = youtube.read_captions(identifier)
                result = {"video_id":identifier,"lang":lang,"generated":generated,"cues":cues,
                          "title":next(iter(titles),"")[:1024],"lines":[c[2] for c in cues]}
            else:
                result=read_article(raw,content_type)
            return {**result,"final_url":url,"raw":raw}
        url=urljoin(url,location)
    raise ArchiveError("주소 이동이 반복되거나 5회를 초과했습니다.",422)


if __name__=="__main__":
    resource.setrlimit(resource.RLIMIT_AS,(768*1024**2,768*1024**2))
    resource.setrlimit(resource.RLIMIT_CPU,(18,20))
    try:
        result=capture(sys.stdin.buffer.read(16385).decode())
        result["raw"]=base64.b64encode(result["raw"]).decode("ascii")
        print(json.dumps(result,ensure_ascii=False))
    except Exception as err:
        # Never copy response content, URL credentials, or parser diagnostics into logs or UI.
        message=str(err) if isinstance(err,ArchiveError) else "사이트 응답을 읽지 못했습니다. 주소와 네트워크를 확인하세요."
        print(json.dumps({"error":message},ensure_ascii=False))
