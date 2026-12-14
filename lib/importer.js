// Imports a test from an Excel file, a CSV file or pasted text.
// Sheet "Test":      two columns (Field | Value): Title, Exam, Year, Kind, Duration (min), Marks per question,
//                    Negative mark, Free (yes/no), Published (yes/no), Description, Instructions
// Sheet "Questions" (and CSV files), first row = column names. Names are not case-sensitive, and "_" counts as a space:
//   Section (or Unit) | Topic | Question | Option A … Option E (or option_a …) | Answer (or Correct answer)
//   | Marks | Negative | Explanation | Source | Difficulty
// Only Question, Option A, Option B and Answer are required.
const ExcelJS = require('exceljs');
const { db, now, resolveExamSlug } = require('./db');

const cellText = v => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map(t => t.text).join('');
    if (v.text) return String(v.text);
    if (v.result !== undefined) return String(v.result);
  }
  return String(v);
};

// column names: "Option_A", " option a ", "OPTION A" → "option a"; then other names for the same column
const ALIASES = { unit: 'section', 'unit name': 'section', 'section name': 'section', 'subject': 'section', 'question text': 'question', 'questions': 'question',
  'correct answer': 'answer', 'correct option': 'answer', 'answer key': 'answer', 'ans': 'answer', 'key': 'answer',
  'mark': 'marks', 'negative mark': 'negative', 'negative marks': 'negative', 'negative marking': 'negative', 'neg': 'negative',
  'solution': 'explanation', 'explanation solution': 'explanation', 'reference': 'source', 'level': 'difficulty', 'difficulty level': 'difficulty' };
for (const l of 'abcde') { ALIASES['option' + l] = 'option ' + l; ALIASES['opt ' + l] = 'option ' + l; ALIASES[l] = 'option ' + l; }
const normHead = h => { const k = String(h || '').replace(/^﻿/, '').trim().toLowerCase().replace(/[_\s]+/g, ' ').replace(/[.:*]+$/, ''); return ALIASES[k] || k; };
const REQUIRED = ['question', 'option a', 'option b', 'answer'];

// "B", "b", "(B)", "Option B", "B." → B; "A,C" → A,C; "2" → B; the full text of an option → its letter; X = question deleted
function parseAnswer(raw, opts) {
  const s = String(raw || '').trim();
  if (!s) return '';
  let m = s.match(/^(?:option\s*)?\(?\s*([A-EXa-ex](?:\s*[,/]\s*[A-Ea-e])*)\s*\)?\.?$/i);
  if (m) return m[1].toUpperCase().replace(/\s+/g, '');
  const hit = Object.entries(opts).find(([, t]) => t && t.trim().toLowerCase() === s.toLowerCase());
  if (hit) return hit[0].toUpperCase();
  if (/^[1-5]$/.test(s)) return 'ABCDE'[Number(s) - 1];
  return s.toUpperCase();   // saveTest reports it as a wrong answer
}
const num = v => (v === '' || v === undefined || v === null || Number.isNaN(Number(v)) ? null : Number(v));

// one question from a row, given a getter by column name
function rowToQuestion(g) {
  const o = { a: g('option a'), b: g('option b'), c: g('option c'), d: g('option d'), e: g('option e') };
  return { section: g('section'), topic: g('topic'), text: g('question'), ...o, answer: parseAnswer(g('answer'), o),
    marks: num(g('marks')), neg: num(g('negative')), explanation: g('explanation'), source: g('source'), difficulty: g('difficulty') };
}

async function importWorkbook(file, replaceTestId, formMeta = {}) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const meta = {};
  const ts = wb.worksheets.find(w => w.name.trim().toLowerCase() === 'test');
  if (ts) ts.eachRow(row => { const k = cellText(row.getCell(1).value).trim().toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' '); if (k && k !== 'field') meta[k] = cellText(row.getCell(2).value).trim(); });
  for (const [k, v] of Object.entries(formMeta)) if (v !== undefined && v !== '') meta[k] = String(v);   // the admin form overrides the Test sheet
  // the "Questions" sheet, or else the first sheet whose first row has a "Question" column
  const headOf = w => { const h = []; w.getRow(1).eachCell((c, i) => { h[i] = normHead(cellText(c.value)); }); return h; };
  const qs = wb.worksheets.find(w => w.name.trim().toLowerCase() === 'questions') || wb.worksheets.find(w => headOf(w).includes('question'));
  if (!qs) throw new Error('No "Questions" sheet found.');
  const head = headOf(qs);
  for (const n of REQUIRED) if (!head.includes(n)) throw new Error(`Column "${n}" is missing in the Questions sheet. Found: ${head.filter(Boolean).join(', ')}.`);
  const rows = [];
  qs.eachRow((row, i) => {
    if (i === 1) return;
    const g = n => { const c = head.indexOf(n); return c < 0 ? '' : cellText(row.getCell(c).value).trim(); };
    if (!g('question')) return;
    const q = rowToQuestion(g);
    if (!q.answer) throw new Error(`Row ${i}: answer is empty.`);
    q.row = i;
    rows.push(q);
  });
  return saveTest(meta, rows, replaceTestId);
}

const yes = v => /^(y|yes|true|1|on)$/i.test(String(v || ''));

// meta keys (lower-case): title, exam, year, kind, duration (min), marks per question, negative mark, instructions, free, published, description
function saveTest(meta, rows, replaceTestId) {
  if (!rows.length) throw new Error('No questions found.');
  for (const [i, q] of rows.entries()) {
    const where = q.row ? `Row ${q.row}` : `Question ${i + 1}`;
    if (!q.a || !q.b) throw new Error(`${where}: at least options A and B are needed.`);
    if (!/^[A-EX]([,/][A-E])*$/.test(q.answer)) throw new Error(`${where}: answer "${q.answer}" is not A, B, C, D, E (or X for deleted).`);
    for (const l of q.answer.split(/[,/]/)) if (l !== 'X' && !q[l.toLowerCase()]) throw new Error(`${where}: the answer is ${l}, but option ${l} is empty.`);
  }
  return db.transaction(() => {
    let testId = replaceTestId;
    const fields = [meta['title'] || 'Untitled test', meta['exam'] || null, meta['year'] ? Number(meta['year']) : null, (meta['kind'] || 'pyq').toLowerCase(),
      Number(meta['duration (min)'] || meta['duration'] || 120), Number(meta['marks per question'] || 1), Number(meta['negative mark'] ?? 0.25),
      meta['instructions'] || null, yes(meta['free']) ? 1 : 0, yes(meta['published']) ? 1 : 0, meta['description'] || null];
    if (testId) {
      if (db.prepare('SELECT COUNT(*) c FROM attempts WHERE test_id=?').get(testId).c) throw new Error('This test already has attempts; import it as a new test instead.');
      db.prepare('UPDATE tests SET title=?,exam=?,year=?,kind=?,duration_min=?,marks_per_q=?,neg_mark=?,instructions=?,free=?,published=?,description=? WHERE id=?').run(...fields, testId);
      db.prepare('DELETE FROM questions WHERE test_id=?').run(testId);
      db.prepare('DELETE FROM sections WHERE test_id=?').run(testId);
    } else {
      testId = db.prepare('INSERT INTO tests(title,exam,year,kind,duration_min,marks_per_q,neg_mark,instructions,free,published,description,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(...fields, now()).lastInsertRowid;
    }
    db.prepare('UPDATE tests SET exam_slug=? WHERE id=?').run(resolveExamSlug(meta['exam_slug'] || meta['exam']) , testId);
    const secIds = {};
    let so = 0, qo = 0;
    const insQ = db.prepare('INSERT INTO questions(test_id,section_id,ord,text,opt_a,opt_b,opt_c,opt_d,opt_e,answer,marks,neg,explanation,topic,source,difficulty) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    for (const q of rows) {
      let sid = null;
      if (q.section) {
        if (!secIds[q.section]) secIds[q.section] = db.prepare('INSERT INTO sections(test_id,name,ord) VALUES (?,?,?)').run(testId, q.section, ++so).lastInsertRowid;
        sid = secIds[q.section];
      }
      insQ.run(testId, sid, ++qo, q.text, q.a || null, q.b || null, q.c || null, q.d || null, q.e || null, q.answer, q.marks, q.neg, q.explanation || null,
        q.topic || null, q.source || null, q.difficulty || null);
    }
    return { testId: Number(testId), questions: rows.length, sections: Object.keys(secIds).length };
  })();
}

// --- CSV (same columns as the Excel "Questions" sheet) ---
function parseCsv(text) {
  const out = []; let row = [], cur = '', q = false;
  // Excel in some regions saves CSV with ";" between columns
  const first = text.split(/\r?\n/, 1)[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); out.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return out.filter(r => r.some(x => x.trim()));
}
function rowsFromTable(table) {
  if (!table.length) throw new Error('The file is empty.');
  const head = table[0].map(normHead);
  for (const n of REQUIRED) if (!head.includes(n)) throw new Error(`Column "${n}" is missing. Found: ${head.filter(Boolean).join(', ')}.`);
  const out = [];
  table.slice(1).forEach((r, i) => {
    const g = n => { const c = head.indexOf(n); return c < 0 ? '' : (r[c] || '').trim(); };
    if (!g('question')) return;
    const q = rowToQuestion(g);
    if (!q.answer) throw new Error(`Row ${i + 2}: answer is empty.`);
    q.row = i + 2;
    out.push(q);
  });
  return out;
}
function importCsv(text, meta, replaceId) { return saveTest(meta, rowsFromTable(parseCsv(text.replace(/^﻿/, ''))), replaceId); }

// --- pasted text, like a Telegram / Word MCQ list ---
//   1. Question text            (also "Q1.", "Q.1", "1)")
//   A) option   (also "A.", "(A)", "a)")
//   Answer: B   (also "Ans: (B)", "Correct answer - B")
//   Explanation: ...  (optional, may run over several lines)
//   Topic: / Source: / Difficulty: ...   (optional, for the question above)
//   Section: Food Laws   (optional line; applies to the questions after it; "Unit:" works too)
function parseText(text) {
  const rows = []; let q = null, mode = null, section = '';
  const push = () => { if (q) { q.text = q.text.trim(); q.explanation = q.explanation.trim(); rows.push(q); } };
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    let m;
    if ((m = line.match(/^(?:section|unit)\s*[:\-]\s*(.+)$/i))) { section = m[1].trim(); continue; }
    if ((m = line.match(/^(?:q\.?\s*)?(\d{1,3})\s*[.)\]:]\s*(.+)$/i)) && (!q || mode !== 'q' || q.a)) {
      push(); q = { section, topic: '', source: '', difficulty: '', text: m[2], a: '', b: '', c: '', d: '', e: '', answer: '', marks: null, neg: null, explanation: '' }; mode = 'q'; continue;
    }
    if (!q) continue;
    if ((m = line.match(/^\(?([A-Ea-e])\s*[).:\]]\s*(.+)$/)) && mode !== 'exp') { q[m[1].toLowerCase()] = m[2].trim(); mode = 'opt'; continue; }
    if ((m = line.match(/^(?:correct\s+)?(?:answer|ans|key)\s*[:\-.]?\s*\(?([A-Ea-e])\)?/i))) { q.answer = m[1].toUpperCase(); mode = 'ans'; continue; }
    if ((m = line.match(/^(topic|source|difficulty)\s*[:\-]\s*(.+)$/i))) { q[m[1].toLowerCase()] = m[2].trim(); continue; }
    if ((m = line.match(/^(?:explanation|exp|solution)\s*[:\-.]\s*(.*)$/i))) { q.explanation = m[1]; mode = 'exp'; continue; }
    if (mode === 'exp') q.explanation += '\n' + line;
    else if (mode === 'q') q.text += '\n' + line;
  }
  push();
  rows.forEach((r, i) => { if (!r.answer) throw new Error(`Question ${i + 1} ("${r.text.slice(0, 40)}…") has no "Answer:" line.`); });
  return rows;
}
function importText(text, meta, replaceId) { return saveTest(meta, parseText(text), replaceId); }

// ---------------------------------------------------------------- question templates
// Columns in the owner's order. Three correct sample rows (TN MRB pattern: ½ mark each, no negative marking).
const TEMPLATE_COLUMNS = ['Section', 'Topic', 'Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Option E', 'Answer', 'Marks', 'Negative', 'Explanation', 'Source', 'Difficulty'];
const TEMPLATE_ROWS = [
  ['Food Laws', 'FSS Act 2006: officers', 'Under the Food Safety and Standards Act, 2006, which section deals with the appointment of the Food Safety Officer?',
    'Section 36', 'Section 37', 'Section 38', 'Section 45', '', 'B', 0.5, 0,
    'Section 37: the Commissioner of Food Safety appoints Food Safety Officers. Section 36 covers the Designated Officer, Section 38 the powers of the Food Safety Officer and Section 45 the Food Analyst.',
    'FSS Act, 2006', 'Easy'],
  ['Food Chemistry', 'Water activity', 'What is the water activity (aw) of pure water?', '0', '0.5', '1.0', '100', '', 'C', 0.5, 0,
    'Water activity is the vapour pressure of the food divided by the vapour pressure of pure water at the same temperature, so pure water has aw = 1.0. Most bacteria need aw above about 0.91.',
    'Food Catalysts practice set', 'Easy'],
  ['Food Microbiology', 'Food-borne pathogens', 'Which organism causes botulism?', 'Staphylococcus aureus', 'Clostridium botulinum', 'Bacillus cereus', 'Salmonella Typhi', '', 'B', 0.5, 0,
    'Botulism is caused by the neurotoxin of Clostridium botulinum, an anaerobic spore-forming bacterium. Poorly processed low-acid canned foods are the classic source.',
    'Food Catalysts practice set', 'Medium'],
];
const TEMPLATE_TEST = [['Title', 'Sample Mock Test 1'], ['Exam', 'TN MRB FSO'], ['Year', 2026], ['Kind', 'mock'], ['Duration (min)', 120], ['Marks per question', 0.5],
  ['Negative mark', 0], ['Free', 'no'], ['Published', 'yes'],
  ['Description', 'Full-length mock test in the TN MRB Food Safety Officer pattern, with an explanation for every question.'],
  ['Instructions', 'Each question carries ½ mark. There is no negative marking. You have 2 hours.']];
const HOW_TO = [
  ['How to fill this template'],
  [''],
  ['1. Sheet "Test": the test settings. Change the values in column B only. Kind = mock, pyq, quiz, sectional or subject. Free and Published = yes or no.'],
  ['2. Sheet "Questions": one question per row. Keep the first row (the column names) as it is.'],
  ['3. Required columns: Question, Option A, Option B, Answer. All other columns may be left empty.'],
  ['4. Answer: the letter of the correct option (A, B, C, D or E). "Option B", "(B)" or the full text of the option also work. Write A,C if two options are correct, or X for a deleted question (everyone gets the marks).'],
  ['5. Section (or Unit): questions with the same section are grouped together in the exam. Topic, Source and Difficulty (Easy / Medium / Hard) are saved with each question for analysis.'],
  ['6. Marks and Negative: leave empty to use "Marks per question" and "Negative mark" from the Test sheet. TN MRB pattern: 200 questions, ½ mark each, 2 hours, no negative marking (check the latest notification).'],
  ['7. Explanation: shown to the student after the test. Write it in plain, simple English.'],
  ['8. Delete the 3 sample rows before adding your own questions (or keep them, they are correct).'],
  ['9. Upload in Admin → Courses → Manage → Mock tests, or in Admin → Tests. Column names are not case-sensitive, and option_a works the same as Option A.'],
  [''],
  ['CSV files: use the same columns as the Questions sheet. The test settings are then taken from the upload form.'],
];

async function writeTemplate(file) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Food Catalysts';
  const h = wb.addWorksheet('How to fill');
  HOW_TO.forEach(r => h.addRow(r));
  h.getColumn(1).width = 150; h.getRow(1).font = { bold: true, size: 14, color: { argb: 'FF2B1745' } };
  h.getColumn(1).alignment = { wrapText: true, vertical: 'top' };
  const t = wb.addWorksheet('Test');
  TEMPLATE_TEST.forEach(r => t.addRow(r));
  t.getColumn(1).width = 22; t.getColumn(2).width = 80; t.getColumn(1).font = { bold: true };
  const q = wb.addWorksheet('Questions', { views: [{ state: 'frozen', ySplit: 1 }] });
  q.addRow(TEMPLATE_COLUMNS);
  TEMPLATE_ROWS.forEach(r => q.addRow(r));
  q.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  q.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2B1745' } };
  [16, 22, 60, 22, 22, 22, 22, 12, 9, 8, 10, 60, 24, 12].forEach((w, i) => { q.getColumn(i + 1).width = w; });
  for (let i = 2; i <= TEMPLATE_ROWS.length + 1; i++) q.getRow(i).alignment = { wrapText: true, vertical: 'top' };
  await wb.xlsx.writeFile(file);
}

function templateCsv() {
  const cell = v => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '﻿' + [TEMPLATE_COLUMNS, ...TEMPLATE_ROWS].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';   // BOM so Excel reads ½, – etc.
}

module.exports = { importWorkbook, importCsv, importText, parseText, writeTemplate, templateCsv, TEMPLATE_ROWS };
