"""Build a local visual editor from a merged A4 catalogue HTML."""
import argparse
from hashlib import sha256
from html import escape
from html.parser import HTMLParser
from pathlib import Path


class CatalogueMarkup(HTMLParser):
    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.line_offsets = [0] + [i + 1 for i, char in enumerate(source) if char == "\n"]
        self.insertions = []
        self.head_end = []
        self.body_end = []
        self.pages = 0
        self.already_editor = False
        self.feed(source)
        self.close()

    def absolute_offset(self):
        line, col = self.getpos()
        return self.line_offsets[line - 1] + col

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        classes = (fields.get("class") or "").split()
        if tag == "section" and "sheet" in classes and "sku-index" not in classes:
            self.pages += 1
        if "data-catalog-editor-runtime" in fields:
            self.already_editor = True
        if tag == "img" and "loading" not in fields:
            self.insertions.append((self.absolute_offset() + 4, ' loading="lazy" data-editor-loading=""'))

    def handle_endtag(self, tag):
        if tag == "head":
            self.head_end.append(self.absolute_offset())
        if tag == "body":
            self.body_end.append(self.absolute_offset())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--html", required=True, type=Path, help="merged A4 catalogue HTML")
    parser.add_argument("--out", type=Path, help="editor HTML next to its source (default: <name>-Editor.html)")
    parser.add_argument("--margins-mm", type=float, nargs=4, metavar=("TOP", "RIGHT", "BOTTOM", "LEFT"),
                        default=(20, 15, 22, 18), help="global guide insets in millimetres")
    args = parser.parse_args()

    source = args.html.resolve()
    out = (args.out or source.with_name(source.stem + "-Editor.html")).resolve()
    if out == source or out.parent != source.parent:
        parser.error("output must be a different HTML file next to the source so relative assets still work")
    if out.suffix.lower() not in {".html", ".htm"}:
        parser.error("output must be an HTML file")
    top, right, bottom, left = args.margins_mm
    if not (0 <= top < 148.5 and 0 <= bottom < 148.5 and 0 <= left < 105 and 0 <= right < 105):
        parser.error("each guide inset must be at least 0 and less than half the relevant paper dimension")

    raw = source.read_bytes()
    html = raw.decode("utf-8-sig")
    index = CatalogueMarkup(html)
    if index.already_editor or not index.pages or len(index.head_end) != 1 or len(index.body_end) != 1:
        parser.error("use a merged catalogue with one head and body and at least one section.sheet")
    runtime = Path(__file__).with_name("catalog_editor")
    css = (runtime / "editor.css").read_text(encoding="utf-8")
    js = (runtime / "editor.js").read_text(encoding="utf-8")
    revision = sha256(raw).hexdigest()[:16]
    export_name = escape(source.stem + "-Edited.html", quote=True)
    insets = ",".join(map(str, (top, right, bottom, left)))
    index.insertions += [
        (index.head_end[0], f'<style data-editor-only>\n{css}\n</style>\n'),
        (index.body_end[0], f'<script data-editor-only data-catalog-editor-runtime '
         f'data-revision="{revision}" data-export-name="{export_name}" data-margins="{insets}">\n{js}\n</script>\n'),
    ]
    pieces, previous = [], 0
    for offset, markup in sorted(index.insertions):
        pieces.extend((html[previous:offset], markup))
        previous = offset
    pieces.append(html[previous:])
    out.write_text("".join(pieces), encoding="utf-8")
    print(f"OK {out} ({index.pages} pages)")


if __name__ == "__main__":
    main()
