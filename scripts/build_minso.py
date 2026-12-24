"""판례정리표.xlsx -> data/민소_판례.json (민소 탭 데이터).

usage: python scripts/build_minso.py [xlsx]
기본 xlsx = ../판례정리표.xlsx (16_patent_attorney_prep 폴더).
D열 카테고리는 셔플 때 같은 카테고리끼리 붙여 내는 데 쓴다.
E열 순서묶음: 같은 값인 행은 셔플해도 표 순서대로 붙어 나온다.
본문 칸의 굵은 글씨/밑줄은 <b>/<u> HTML로 옮긴다. 나머지 글자는 전부 escape.
"""
import html, json, os, sys
import openpyxl
from openpyxl.cell.rich_text import CellRichText, TextBlock

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(REPO, '..', '판례정리표.xlsx')


def seg(text, bold, under):
    t = html.escape(text).replace('\n', '<br>')
    if under:
        t = '<u>' + t + '</u>'
    if bold:
        t = '<b>' + t + '</b>'
    return t


def to_html(v):
    if v is None:
        return ''
    if isinstance(v, CellRichText):
        out = []
        for part in v:
            if isinstance(part, TextBlock):
                f = part.font
                u = f.u not in (None, 'none') if f is not None else False
                out.append(seg(part.text, bool(f is not None and f.b), u))
            else:
                out.append(seg(str(part), False, False))
        return ''.join(out)
    return seg(str(v), False, False)


wb = openpyxl.load_workbook(src, rich_text=True)
ws = wb['표']
items = []
for r in range(2, ws.max_row + 1):
    title = ws.cell(r, 1).value
    body = ws.cell(r, 3).value
    if not title and not body:
        continue
    items.append({
        'id': len(items) + 1,
        '제목': str(title or '').strip(),
        '두문자': str(ws.cell(r, 2).value or '').strip(),
        '본문': to_html(body),
        '카테고리': str(ws.cell(r, 4).value or '').strip(),
        '묶음': str(ws.cell(r, 5).value or '').strip(),
    })

out = os.path.join(REPO, 'data', '민소_판례.json')
with open(out, 'w', encoding='utf-8') as fh:
    json.dump({'항목': items}, fh, ensure_ascii=False, indent=1)
nb = sum(it['본문'].count('<b>') for it in items)
nu = sum(it['본문'].count('<u>') for it in items)
print(f'{len(items)} items -> {out}  (bold {nb}, underline {nu})')
