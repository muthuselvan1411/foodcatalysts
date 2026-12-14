"""Turns a Food Catalysts PYQ paper (parsed JSON + explanation file) into the platform's Excel test template.

Usage:
  python3 pyq_to_excel.py parsed/meg25.json expl2/meg25.py notes.json meg25 "Meghalaya PSC FSO 2025" "Meghalaya FSO" 2025 out.xlsx [duration_min] [neg_mark]

Disputed keys use Food Catalysts' suggested answer; cancelled questions get answer X (marks to everyone).
"""
import json, re, sys, runpy
from openpyxl import Workbook

src, expl, notes_file, key, title, exam, year, out = sys.argv[1:9]
duration = int(sys.argv[9]) if len(sys.argv) > 9 else 120
neg = float(sys.argv[10]) if len(sys.argv) > 10 else 0.25

qs = json.load(open(src))
E = runpy.run_path(expl).get('E', {})
notes = json.load(open(notes_file)).get(key, {})

def plain(md):
    """Markdown -> readable plain text (tables become 'a | b' lines)."""
    lines = []
    for ln in md.split('\n'):
        if re.match(r'^\s*\|?\s*:?-{2,}', ln):
            continue
        ln = ln.strip()
        if ln.startswith('|'):
            ln = ' | '.join(c.strip() for c in ln.strip('|').split('|'))
        ln = re.sub(r'\*\*(.+?)\*\*', r'\1', ln)
        ln = re.sub(r'(?<!\w)\*(.+?)\*(?!\w)', r'\1', ln)
        ln = re.sub(r'^- ', '• ', ln)
        lines.append(ln)
    return re.sub(r'\n{3,}', '\n\n', '\n'.join(lines)).strip()

wb = Workbook()
t = wb.active; t.title = 'Test'
for row in [('Title', title), ('Exam', exam), ('Year', int(year)), ('Kind', 'pyq'), ('Duration (min)', duration), ('Marks per question', 1),
            ('Negative mark', neg), ('Free', 'no'), ('Published', 'yes'),
            ('Instructions', 'Previous year paper in real exam mode. Answers follow the Food Catalysts verified key.')]:
    t.append(row)
q = wb.create_sheet('Questions')
q.append(['Section', 'Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Option E', 'Answer', 'Marks', 'Negative', 'Explanation'])
for item in qs:
    n = item['n']; o = item['o'] if isinstance(item['o'], dict) else {}
    ans = item['a']
    nt = notes.get(str(n))
    if nt and nt[0] == 'x' and len(nt) > 2 and re.fullmatch(r'[A-E]', str(nt[2]).strip()):
        ans = str(nt[2]).strip()
    if nt and nt[0] == 'c':
        ans = 'X'
    e = E.get(n) or E.get(str(n))
    if isinstance(e, tuple):
        e = plain(e[0]) + ('\n\n' + plain(e[1]) if len(e) > 1 and e[1] else '')
    elif e:
        e = plain(e)
    q.append(['', item['q'], o.get('A', ''), o.get('B', ''), o.get('C', ''), o.get('D', ''), o.get('E', ''), ans if re.fullmatch(r'[A-EX]', ans or '') else 'X', '', '', e or ''])
wb.save(out)
print('wrote', out, len(qs), 'questions')
