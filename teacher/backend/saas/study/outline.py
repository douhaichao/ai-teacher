"""Read one bounded PDF input. Optional owner preview of one page. No files or network."""
import base64, json, re, sys
try:
    import pymupdf as pdf
except ImportError:
    sys.exit(3)

selected = int(sys.argv[1]) if len(sys.argv)==2 else None
limit = (64 if selected else 6) * 1024 * 1024
data = sys.stdin.buffer.read(limit + 1)
if len(data) > limit or not data.startswith(b"%PDF-"):
    sys.exit(2)
try:
    with pdf.open(stream=data, filetype="pdf") as doc:
        if doc.needs_pass or not 1 <= len(doc) <= (1500 if selected else 180) or doc.is_repaired:
            sys.exit(2)
        if selected:
            if not 1 <= selected <= len(doc):
                sys.exit(2)
            page=doc[selected-1]
            if min(page.rect.width,page.rect.height)<1:
                sys.exit(2)
            scale=min(2.0,1200/max(page.rect.width,page.rect.height))
            pix=page.get_pixmap(matrix=pdf.Matrix(scale,scale),alpha=False)
            lines=[' '.join(v.split()) for v in page.get_text('text',flags=0,sort=True).splitlines() if v.strip()]
            view=dict(page=selected,pages=len(doc),preview=base64.b64encode(pix.tobytes('png')).decode('ascii'),
                figures=bool(page.get_images() or page.get_drawings()),images=bool(page.get_images()),
                lines=[line if len(line)<=360 else '' for line in lines[:160]])
            print(json.dumps(view,ensure_ascii=True))
            sys.exit(0)
        pages = []
        for number, page in enumerate(doc, 1):
            parts = page.get_text("text", flags=0).splitlines()
            lines = [re.sub(r"\s+", " ", x).strip() for x in parts if x.strip()]
            heading = next((x for x in lines if re.search(r"第.{1,6}(课|章|单元|节)|^Unit\s+\d",x,re.I)), None)
            title = heading or next((x for x in lines if len(x)>2), "")
            pages.append(dict(page=number, title=title[:70], uncertain=not heading or "�" in title))
        print(json.dumps(pages, ensure_ascii=True))
except Exception:
    sys.exit(2)
