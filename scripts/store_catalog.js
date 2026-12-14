// The starting shop catalogue. It is loaded once, the first time the site starts.
// After that, change products, prices, offers and coupons in Admin → Store (no code needed).
// Prices are SAMPLE prices in rupees, only so the buying flow can be tried out. Replace them before launch.

const BOOKS = [
  // slug, unit, chapter label, title, topics
  ['ch1-v1', 1, 'Chapter 1', 'Chapter 1 · Vol 1: Food Safety and Standards Act and Rules', 'FSS Act 2006 and FSS Rules 2011'],
  ['ch1-v2', 1, 'Chapter 1', 'Chapter 1 · Vol 2: National Bodies and International Food Laws', 'APEDA, BIS, EIC, MPEDA, Spices Board; Codex, WTO SPS/TBT, accreditation bodies'],
  ['ch2-v1', 2, 'Chapter 2', 'Chapter 2: FSSAI – Role, Functions and Initiatives', 'Genesis, structure, functions, Food Authority, initiatives'],
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [`ch3-v${n}`, 3, 'Chapter 3', `Chapter 3 · Vol ${n}: Food Safety and Standards Regulations (Part ${n} of 9)`, 'FSS Regulations, regulation by regulation']),
  ['ch4-v1', 4, 'Chapter 4', 'Chapter 4 · Vol 1: Macro and Micronutrients', 'Carbohydrates, proteins, fats, vitamins, minerals, water'],
  ['ch4-v2', 4, 'Chapter 4', 'Chapter 4 · Vol 2: Food Additives', 'Classes of additives, limits, regulations'],
  ['ch4-v3', 4, 'Chapter 4', 'Chapter 4 · Vol 3: Other Food Chemistry Topics', 'Anti-nutritional factors, allergens, enzymes, nutraceuticals'],
  ['ch5', 5, 'Chapter 5', 'Chapter 5: Food Microbiology', 'Pathogens, spoilage, food-borne diseases, microbiological examination, beneficial microbes'],
  ['ch6', 6, 'Chapter 6', 'Chapter 6: Food Science and Nutrition', 'Supplementation, fortification, malnutrition, lifestyle diseases'],
  ['ch7', 7, 'Chapter 7', 'Chapter 7: Food Quality', 'GMP auditing, surveillance, recall, quality control, packaging safety, sampling'],
  ['ch8', 8, 'Chapter 8', 'Chapter 8: Food Analysis and Testing', 'Sampling and statistics, classical and modern methods, QA/QC'],
  ['ch9', 9, 'Chapter 9', 'Chapter 9: Food Preservation', 'Thermal and non-thermal preservation, hurdle technology, storage'],
  ['ch10-v1', 10, 'Chapter 10', 'Chapter 10 · Vol 1: Food Processing', 'Meat, dairy, cereals and pulses, oilseeds, fruits and vegetables, spices'],
  ['ch10-v2', 10, 'Chapter 10', 'Chapter 10 · Vol 2: Food Packaging', 'Packaging materials, safety and regulations'],
];

const UNITS = [
  [1, 'Indian and International Food Laws', 4, 999],
  [2, 'FSSAI – Role, Functions and Initiatives', 3, 999],
  [3, 'Food Safety Eco System in India (FSS Regulations)', '≈22', 2999],
  [4, 'Food Chemistry and Nutrition', 6, 1299],
  [5, 'Food Microbiology and Hygiene', 5, 1299],
  [6, 'Food Science and Nutrition', '__', 999],
  [7, 'Food Quality', 3, 999],
  [8, 'Food Analysis and Testing', 5, 999],
  [9, 'Food Processing and Preservation', 4, 999],
  [10, 'Preservation, Processing and Packaging', 1, 999],
];

const P = []; // [slug, kind, title, priceRupees, mrpRupees, extra]
P.push(['catalyst-batch-1', 'batch', 'Catalyst Batch 1 – Complete Course', 7999, 14999, {
  tagline: 'Complete TN FSO 2027 course with guest lectures from serving Food Safety Officers',
  badge: 'Best value', color: '#2B1745',
  features_md: 'All classes for Units 1–10\nAll 22 subject books\nPYQ Book (Edition 2) + PYQ Explanation Vol 1–3\n100+ mock tests: topic, chapter and 20 full mocks\nPrivate Telegram doubt group\nLive doubt sessions',
  stats: '80+|classes\n26|books\n100+|mock tests\n6,800+|PYQs',
  includes: ['unit-1', 'unit-2', 'unit-3', 'unit-4', 'unit-5', 'unit-6', 'unit-7', 'unit-8', 'unit-9', 'unit-10', 'material-set', 'test-series', 'pyq-combo'],
}]);
for (const [n, name, classes, price] of UNITS) {
  const books = BOOKS.filter(b => b[1] === n).map(b => b[0]);
  P.push([`unit-${n}`, 'unit', `Unit ${n} Class Pack: ${name}`, price, Math.round(price * 1.7 / 100) * 100 - 1, {
    unit_no: n, upgrade_to: 'catalyst-batch-1', color: '#2F6FB3',
    tagline: `Unit ${n} classes with the matching books and mocks`,
    features_md: `${classes} classes for Unit ${n}\n${books.length} book${books.length > 1 ? 's' : ''} for this unit (included automatically)\nUnit ${n} topic and chapter mocks`,
    stats: `${classes}|classes\n${books.length}|book${books.length > 1 ? 's' : ''}\n5+|mocks`,
    includes: books, items: [['unit_videos', n], ['unit_tests', n]],
  }]);
}
P.push(['material-set', 'materials', 'Complete Study Material Set (22 books)', 3999, 7999, {
  tagline: 'All 22 subject books, Chapters 1–10', badge: 'Most popular', upgrade_to: 'catalyst-batch-1', color: '#1E9E6A',
  features_md: 'All 22 subject books (Chapters 1–10)\nSyllabus-mapped and colour-coded\nPYQs beside every topic\n100+ original MCQs per syllabus point',
  stats: '22|books\n10|chapters\n100+|MCQs per topic', includes: BOOKS.map(b => b[0]),
}]);
for (const [ch, slugs, price, mrp] of [['Chapter 1', ['ch1-v1', 'ch1-v2'], 549, 998], ['Chapter 3', BOOKS.filter(b => b[1] === 3).map(b => b[0]), 1999, 4491], ['Chapter 4', ['ch4-v1', 'ch4-v2', 'ch4-v3'], 749, 1497], ['Chapter 10', ['ch10-v1', 'ch10-v2'], 549, 998]]) {
  const n = ch.split(' ')[1];
  P.push([`ch${n}-set`, 'chapter_set', `${ch}: all ${slugs.length} volumes`, price, mrp, { chapter: ch, unit_no: Number(n), upgrade_to: 'material-set', color: '#1E9E6A', includes: slugs,
    tagline: `Every volume of ${ch} together`, stats: `${slugs.length}|books` }]);
}
for (const [slug, unit, chapter, title, topics] of BOOKS) {
  const big = slug === 'ch5';
  P.push([slug, 'book', title, big ? 399 : 299, big ? 699 : 499, {
    unit_no: unit, chapter, tagline: topics, upgrade_to: BOOKS.filter(b => b[2] === chapter).length > 2 ? `${chapter.replace('Chapter ', 'ch')}-set` : 'material-set', color: '#1E9E6A',
    fbt: 'chapter-mocks,pyq-expl-1',
    stats: big ? '276|pages\n6|syllabus points\n≈1,770|MCQs\n58|PYQ corners' : '[__]|pages\n[__]|MCQs',
    body_md: big ? 'Practice banks in this book: about **844 PYQs**, **270 textbook MCQs** and **657 Food Catalysts MCQs**, plus **58 "PYQ corners"** inside the notes.' : '',
  }]);
}
P.push(['pyq-book', 'pyq', 'PYQ Book – Edition 2 (2026)', 499, 799, {
  tagline: '57 papers, 6,800+ MCQs with official keys', upgrade_to: 'pyq-combo', color: '#2F6FB3', fbt: 'pyq-expl-set,full-mocks',
  features_md: '57 question papers of FSSAI and State FSO exams\n6,800+ MCQs with official answer keys\nEligibility, syllabus, cut-offs and paper-trend analysis',
  stats: '57|papers\n6,800+|MCQs',
}]);
for (const [n, range, pages] of [[1, 'Papers 1–18', 447], [2, 'Papers 19–35', 390], [3, 'Papers 36–57', 660]]) {
  P.push([`pyq-expl-${n}`, 'pyq', `PYQ Explanation Book – Vol ${n} (${range})`, 399, 599, {
    tagline: 'Every question explained, with Know More facts and exam traps', upgrade_to: 'pyq-expl-set', color: '#2F6FB3', fbt: 'pyq-book,full-mocks',
    stats: `${pages}|pages\n${range.replace('Papers ', '')}|papers`, book_match: `Volume ${n}`,
    features_md: 'Every answer explained in paper order\n✔ key verified · (i) key accepted · ⚠ key disputed, with suggested answer\n"Know More" facts, tables and exam traps\nCross-references to subject topics',
  }]);
}
P.push(['pyq-expl-set', 'pyq', 'PYQ Explanation Book – Vol 1, 2 and 3 (set)', 999, 1797, {
  tagline: 'All three explanation volumes', upgrade_to: 'pyq-combo', color: '#2F6FB3', includes: ['pyq-expl-1', 'pyq-expl-2', 'pyq-expl-3'], stats: '3|volumes\n1,497|pages',
}]);
P.push(['pyq-combo', 'pyq_combo', 'PYQ Combo: PYQ Book + Explanation Vol 1–3', 1299, 2596, {
  tagline: 'All 4 PYQ books', badge: 'Save more', upgrade_to: 'catalyst-batch-1', color: '#2F6FB3', includes: ['pyq-book', 'pyq-expl-set'], stats: '4|books\n6,800+|MCQs',
}]);
P.push(['full-mocks', 'mock', 'Full Mock Test Series (20 full mocks)', 799, 1499, {
  tagline: '20 full-portion mocks in the TN MRB exam pattern', upgrade_to: 'test-series', color: '#F2A33A', fbt: 'pyq-combo',
  features_md: '20 full-portion mocks, exam pattern\nTimer, question palette, mark for review\nRank and percentile among Food Catalysts students\nFull solutions with explanations', items: [['test_series', 1]], stats: '20|full mocks\n200|questions each',
}]);
P.push(['chapter-mocks', 'mock', 'Chapter-wise Mock Series (50 mocks)', 999, 1999, {
  tagline: '5 mocks per chapter × 10 chapters, 100 questions each', upgrade_to: 'test-series', color: '#F2A33A', fbt: 'material-set',
  features_md: '50 mocks: 5 per chapter\n100 questions each (5,000 questions)\nTopic-wise strengths and weak areas\nRe-attempt in practice mode', items: [['test_series', 2]], stats: '50|mocks\n5,000|questions',
}]);
P.push(['test-series', 'test_series', 'Complete Test Series (all mocks)', 1499, 3498, {
  tagline: 'Full mocks + chapter mocks + all topic mocks', badge: 'Best for practice', upgrade_to: 'catalyst-batch-1', color: '#F2A33A',
  includes: ['full-mocks', 'chapter-mocks'], items: [['test_series', 3]], stats: '100+|mocks\n9,000+|questions',
}]);

// how each product is shown in the order bump on the checkout page
const BUMPS = { book: ['pyq-expl-set', 40], chapter_set: ['pyq-expl-set', 40], materials: ['test-series', 40], unit: ['pyq-combo', 40], pyq: ['full-mocks', 40], pyq_combo: ['full-mocks', 40], mock: ['pyq-book', 40], test_series: ['pyq-combo', 40] };

const COUPONS = [
  ['TELEGRAM10', 'pct', 10, 0, '2027-01-31', 500, 'Telegram members (demo code)'],
  ['EARLYBIRD500', 'flat', 500, 300000, '2027-01-10', 200, 'Early bird, orders above ₹3,000 (demo code)'],
];

module.exports = { P, BOOKS, UNITS, BUMPS, COUPONS };
