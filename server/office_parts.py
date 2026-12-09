"""Read slide and paragraph positions from package ordering, independent of ZIP entry names."""
from io import BytesIO
import posixpath
from urllib.parse import unquote, urlsplit
from zipfile import ZipFile

from defusedxml import ElementTree as xml


def package_path(owner, href):
    uri = urlsplit(href)
    if uri.scheme or uri.netloc:
        raise ValueError("invalid package path")
    name = posixpath.normpath(posixpath.join(posixpath.dirname(owner), unquote(uri.path))).lstrip("/")
    if name == ".." or name.startswith("../"):
        raise ValueError("invalid package path")
    return name


def relationships(book, owner, kind):
    folder, name = posixpath.split(owner)
    part = posixpath.join(folder, "_rels", name+".rels")
    return {r.attrib["Id"]:package_path(owner,r.attrib["Target"]) for r in xml.fromstring(book.read(part))
            if r.get("Type","").endswith("/"+kind) and r.get("TargetMode")!="External"}


def local(tag):
    return tag.rsplit("}",1)[-1]


def shape_tree(node):
    # An AlternateContent element describes one shape in two representations.
    if local(node.tag) == "AlternateContent":
        branch = next((e for e in node if local(e.tag)=="Choice"), None)
        if branch is None:
            branch = next(iter(node), None)
        if branch is not None:
            yield from shape_tree(branch)
        return
    if local(node.tag)=="extLst":
        return
    yield node
    for child in node:
        yield from shape_tree(child)


def pptx_parts(raw):
    with ZipFile(BytesIO(raw)) as book:
        main, = relationships(book, "", "officeDocument").values()
        slides = relationships(book, main, "slide")
        root = xml.fromstring(book.read(main))
        sequence = root.find("{*}sldIdLst")
        if sequence is None:
            return
        for number, slide_id in enumerate(sequence,1):
            ref = next(value for key,value in slide_id.attrib.items() if key.endswith("}id"))
            slide = xml.fromstring(book.read(slides[ref]))
            tree = slide.find("{*}cSld/{*}spTree")
            if tree is None:
                raise ValueError("missing slide shapes")
            lines = []
            for node in shape_tree(tree):
                if node.tag not in ("{http://schemas.openxmlformats.org/drawingml/2006/main}p",
                                    "{http://purl.oclc.org/ooxml/drawingml/main}p"):
                    continue
                segments = []
                for run in node:
                    if local(run.tag)=="br":
                        segments.append("\n")
                    elif local(run.tag) in ("r","fld"):
                        segments.append(run.findtext("{*}t", default=""))
                lines.append("".join(segments))
            yield "",number,0,"\n".join(lines)


HP = "{http://www.hancom.co.kr/hwpml/2011/paragraph}"
OMITTED = {HP+n for n in ("header","footer","footNote","endNote","memo","secPr")}
TEXT_CONTROLS = {HP+"tab":"\t", HP+"lineBreak":"\n", HP+"nbSpace":"\u00a0", HP+"fwSpace":"\u3000"}


def body_paragraphs(node):
    if node.tag in OMITTED:
        return
    if node.tag==HP+"p":
        yield node
    for child in node:
        yield from body_paragraphs(child)


def paragraph_text(paragraph):
    def walk(node):
        if node.tag in OMITTED or node.tag==HP+"p":
            return
        if node.tag==HP+"t":
            yield node.text or ""
            for child in node:
                yield from walk(child)
                yield child.tail or ""
        elif node.tag in TEXT_CONTROLS:
            yield TEXT_CONTROLS[node.tag]
        else:
            for child in node:
                yield from walk(child)
    return "".join(piece for child in paragraph for piece in walk(child))


def hwpx_parts(raw):
    with ZipFile(BytesIO(raw)) as book:
        container = xml.fromstring(book.read("META-INF/container.xml"))
        main = next(r.attrib["full-path"] for r in container.findall(".//{*}rootfile")
                    if r.get("media-type")=="application/hwpml-package+xml" or r.get("full-path","").endswith(".hpf"))
        main = package_path("",main)
        document = xml.fromstring(book.read(main))
        manifest = {item.attrib["id"]:item.attrib["href"] for item in document.findall("{*}manifest/{*}item")}
        spine = document.find("{*}spine")
        if spine is None:
            raise ValueError("missing reading order")
        entries = set(book.namelist())
        number = 0
        for ref in spine.findall("{*}itemref"):
            href = manifest[ref.attrib["idref"]]
            name = package_path("",href)
            if name not in entries:
                name = package_path(main,href)
            section = xml.fromstring(book.read(name))
            if section.tag != "{http://www.hancom.co.kr/hwpml/2011/section}sec":
                continue
            for paragraph in body_paragraphs(section):
                number += 1
                yield "",number,0,paragraph_text(paragraph)
