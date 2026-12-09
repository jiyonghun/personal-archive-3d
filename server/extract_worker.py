"""One bounded child process per extraction or PDF page render. Inputs stay local."""
from contextlib import redirect_stdout
from datetime import date
from io import BytesIO
import json
import math
import resource
import subprocess
import sys
from tempfile import NamedTemporaryFile
from zipfile import ZipFile

from .office_parts import hwpx_parts, pptx_parts

MAX_PARTS = 100_000
MAX_TEXT = 4_000_000
OLE = bytes.fromhex("d0cf11e0a1b11ae1")


class Unreadable(ValueError):
    pass


def check_package(raw):
    with ZipFile(BytesIO(raw)) as book:
        entries = book.infolist()
        if len(entries)>6000 or sum(e.file_size for e in entries)>128*1024*1024:
            raise Unreadable("압축 해제 크기 또는 항목 수가 미리보기 한도를 초과합니다.")


def pdf_parts(raw):
    import pypdfium2 as pdfium
    with pdfium.PdfDocument(raw) as book:
        if len(book)>3000:
            raise Unreadable("PDF가 3,000쪽을 초과합니다.")
        for number in range(len(book)):
            page = book[number]
            try:
                text = page.get_textpage()
                try:
                    if text.count_chars()>MAX_TEXT:
                        raise Unreadable("페이지 본문이 처리 한도를 초과합니다.")
                    yield "",number+1,0,text.get_text_bounded().replace("\r\n","\n")
                finally:
                    text.close()
            finally:
                page.close()


def render_pdf(raw, number, expected_pages=None):
    import pypdfium2 as pdfium
    with pdfium.PdfDocument(raw) as book:
        if expected_pages is not None and len(book)!=expected_pages:
            raise Unreadable("슬라이드 수가 원본과 달라 시각 미리보기를 표시할 수 없습니다.")
        page=book[number-1]
        try:
            longest=max(page.get_size())
            if not math.isfinite(longest) or longest<=0:
                raise Unreadable("PDF 페이지 크기를 읽을 수 없습니다.")
            bitmap=page.render(scale=min(2,1400/longest))
            try:
                out=BytesIO()
                bitmap.to_pil().save(out,format="PNG")
                return out.getvalue()
            finally:
                bitmap.close()
        finally:
            page.close()


def raster(raw, render=False, masks=None):
    from PIL import Image, ImageDraw, ImageOps
    with Image.open(BytesIO(raw), formats=["PNG","JPEG","WEBP"]) as image:
        if image.width*image.height > 36_000_000 or getattr(image,"n_frames",1) != 1:
            raise Unreadable("3,600만 화소 이하의 정지 이미지를 선택하세요.")
        image.load()
        if not render:
            return {"parts":[["",1,0,""]],"note":""}
        pixels = ImageOps.exif_transpose(image).convert("RGBA")
        limit=960 if masks is not None else 2400
        pixels.thumbnail((limit,limit))
        clean = Image.new("RGB",pixels.size,"white")
        clean.paste(pixels,mask=pixels.getchannel("A"))
        out = BytesIO()
        if masks is None:
            clean.save(out,format="PNG")
        else:
            draw=ImageDraw.Draw(clean)
            for left,top,right,bottom in masks:
                draw.rectangle((int(left*clean.width),int(top*clean.height),
                                math.ceil(right*clean.width)-1,math.ceil(bottom*clean.height)-1),fill="#302d36")
            clean.save(out,format="JPEG",quality=88)
        return out.getvalue()


def docx_parts(raw):
    from defusedxml import ElementTree as xml
    from posixpath import normpath
    ns="{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    strict="{http://purl.oclc.org/ooxml/wordprocessingml/main}"
    with ZipFile(BytesIO(raw)) as book:
        rels=xml.fromstring(book.read("_rels/.rels"))
        target=next(r.attrib["Target"] for r in rels if r.get("Type","").endswith("/officeDocument")
                    and r.get("TargetMode")!="External")
        root=xml.fromstring(book.read(normpath(target.lstrip("/"))))
    if root.tag==strict+"document":
        ns=strict
    body=root.find(ns+"body")
    if body is None:
        raise Unreadable("Word 본문을 찾을 수 없습니다.")
    number=0
    current=[]
    def walk(node):
        nonlocal number, current
        name=node.tag.removeprefix(ns)
        if name in ("del","moveFrom","txbxContent"):
            return
        if name=="p":
            number+=1
            current=[]
        if name=="t":
            current.append(node.text or "")
        elif name in {"tab","br","cr"}:
            current.append("\t" if name=="tab" else "\n")
        for child in node:
            yield from walk(child)
        if name=="p":
            yield "",number,0,"".join(current)
    yield from walk(body)


def doc_parts(raw):
    if not raw.startswith(OLE):
        raise Unreadable("Word 바이너리 파일을 읽을 수 없습니다.")
    with NamedTemporaryFile() as doc:
        doc.write(raw)
        doc.flush()
        output=subprocess.run(["catdoc","-w","-d","utf-8",doc.name],capture_output=True,timeout=12,check=True)
    body=output.stdout.decode("utf-8").strip("\x00\n")
    if body.startswith("This file is encrypted") or body.startswith("Encrypted document"):
        raise Unreadable("암호로 보호된 Word 문서입니다.")
    for n,paragraph in enumerate(body.splitlines(),1):
        yield "",n,0,paragraph


def display(value):
    if value is None:
        return ""
    if isinstance(value,bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value,date):
        return value.isoformat()
    return str(value)


def xlsx_parts(raw):
    from openpyxl import load_workbook
    formulas=load_workbook(BytesIO(raw),read_only=True,data_only=False,keep_links=False)
    cached=load_workbook(BytesIO(raw),read_only=True,data_only=True,keep_links=False)
    try:
        for sheet in formulas.worksheets:
            values=cached[sheet.title]
            sheet.reset_dimensions()
            values.reset_dimensions()
            for row,results in zip(sheet.rows,values.rows,strict=True):
                for cell,result in zip(row,results,strict=True):
                    if cell.value is None:
                        continue
                    value=cell.value
                    if cell.data_type=="f":
                        expression=value if isinstance(value,str) else getattr(value,"text","")
                        value="\n".join(filter(None,[display(result.value),expression]))
                    yield sheet.title,cell.row,cell.column,display(value)
    finally:
        formulas.close()
        cached.close()


def xls_parts(raw):
    import xlrd
    with xlrd.open_workbook(file_contents=raw,on_demand=True,ragged_rows=True) as book:
        for i,name in enumerate(book.sheet_names()):
            sheet=book.sheet_by_index(i)
            for r in range(sheet.nrows):
                for c,cell in enumerate(sheet.row(r)):
                    if cell.ctype in (xlrd.XL_CELL_EMPTY,xlrd.XL_CELL_BLANK):
                        continue
                    value=cell.value
                    if cell.ctype==xlrd.XL_CELL_DATE:
                        value=xlrd.xldate_as_datetime(value,book.datemode)
                    elif cell.ctype==xlrd.XL_CELL_BOOLEAN:
                        value=bool(value)
                    elif cell.ctype==xlrd.XL_CELL_NUMBER and value.is_integer():
                        value=int(value)
                    elif cell.ctype==xlrd.XL_CELL_ERROR:
                        value=xlrd.error_text_from_code.get(value,"#ERROR")
                    yield name,r+1,c+1,display(value)
            book.unload_sheet(i)


def extract(kind,raw):
    if kind in {"DOCX","XLSX","PPTX","HWPX"}:
        check_package(raw)
    parts=[]
    size=0
    parsers={"PDF":pdf_parts,"DOCX":docx_parts,"XLSX":xlsx_parts,"DOC":doc_parts,"XLS":xls_parts,
             "PPTX":pptx_parts,"HWPX":hwpx_parts}
    for section,row,col,value in parsers[kind](raw):
        text=value.replace("\x00","")
        if not text.strip():
            if kind not in {"PDF","PPTX"}:
                continue
            text=""
        size+=len(text)+len(section)+1
        if size>MAX_TEXT or len(parts)>=MAX_PARTS:
            raise Unreadable("추출할 본문 또는 위치 개수가 처리 한도를 초과합니다.")
        parts.append((section,row,col,text))
    empty=sum(not part[3] for part in parts)
    if empty==len(parts):
        note="검색할 텍스트가 없습니다. 이미지 판독을 허용하면 스캔 페이지를 검색할 수 있습니다." if kind=="PDF" else "검색할 본문이 없습니다."
    elif empty and kind=="PDF":
        note=f"텍스트가 없는 PDF {empty}쪽은 이미지 판독을 허용하면 검색할 수 있습니다."
    elif kind=="DOC":
        note="구형 Word는 텍스트 변환 문단을 표시합니다. 복잡한 표와 서식은 원본에서 확인하세요."
    else:
        note=""
    return {"parts":parts,"note":note}


def main():
    resource.setrlimit(resource.RLIMIT_AS,(768*1024**2,768*1024**2))
    resource.setrlimit(resource.RLIMIT_CPU,(22,24))
    limit=(64 if sys.argv[1]=="SLIDE" else 20)*1024**2
    raw=sys.stdin.buffer.read(limit+1)
    try:
        if len(raw)>limit:
            raise Unreadable("파일 크기 한도를 초과합니다.")
        if sys.argv[1]=="TASTE":
            sys.stdout.buffer.write(raster(raw,True,json.loads(sys.argv[2])))
        elif len(sys.argv)>=3:
            sys.stdout.buffer.write(raster(raw,True) if sys.argv[1]=="IMAGE" else render_pdf(raw,int(sys.argv[2]),int(sys.argv[3]) if len(sys.argv)==4 else None))
        else:
            with redirect_stdout(sys.stderr):
                if sys.argv[1].startswith("BOOKMARK_"):
                    from .links import bookmark_entries
                    from .errors import ArchiveError
                    try:
                        reply=bookmark_entries("input."+sys.argv[1].split("_",1)[1],raw)
                    except ArchiveError as err:
                        raise Unreadable(str(err)) from None
                else:
                    reply=raster(raw) if sys.argv[1]=="IMAGE" else extract(sys.argv[1],raw)
            sys.stdout.buffer.write(json.dumps(reply,ensure_ascii=False).encode())
    except Exception as err:
        # Parser diagnostics can contain filenames or input data. Only controlled text crosses this boundary.
        note=str(err) if isinstance(err,Unreadable) else "암호 보호, 손상 또는 지원하지 않는 문서 구조로 본문을 읽을 수 없습니다."
        sys.stderr.write("\nARCHIVE: "+note)
        return 1
    return 0


if __name__=="__main__":
    sys.exit(main())
