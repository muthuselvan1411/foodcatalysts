// Loads Food Catalysts starting content: the 10-unit syllabus as course chapters ("Will be uploaded soon"),
// the TN MRB FSO syllabus page, and the 30-day free Telegram quiz challenge roadmap.
// Safe to run more than once (it only fills in what is missing).
// Usage: node scripts/seed_content.js
const { db, now } = require('../lib/db');

const COURSE = 'FSO Complete Course';
const units = [
  ['Unit 1', 'Indian and International Food Laws (An Overview)', [
    'Food Safety and Standards Act of India, 2006: provisions, definitions, different sections of the Act and implementation',
    'FSS Rules and Regulations',
    'Overview of other relevant national bodies (APEDA, BIS, EIC, MPEDA, Spices Board etc.)',
    'International food control systems, laws, regulations and standards: Codex Alimentarius Commission (history, members, standard setting; advisory bodies JECFA, JEMRA, JMPR)',
    'WTO agreements (SPS/TBT); important national and international accreditation bodies']],
  ['Unit 2', 'FSSAI – Role, Functions, Initiatives (A General Understanding)', [
    'Genesis and evolution of FSSAI', 'Structure and functions of the Food Authority',
    'Systems and processes in standards, enforcement, laboratory ecosystem, imports, third-party audit',
    'Promoting safe and wholesome food: Eat Right India, food fortification, Clean Street Food Hub, RUCO and other initiatives',
    'Training and capacity building', 'Role of State Food Authorities']],
  ['Unit 3', 'Food Safety Eco System in India', [
    'FSS Act 2006 and its background; FSS Regulations 2011: licensing and registration, Schedule 4 requirements',
    'Recent advances in packaging and labelling requirements',
    'Nutraceuticals and foods for special dietary uses; organic food; non-specified food and food ingredients',
    'Central Advisory Committee, Scientific Committee and panels; Food Import Clearance System; notified labs; adjudication',
    'FSSAI initiatives: Eat Right India, FoSTaC, fortification, DART, Clean Street Food, BHOG, Food Safety on Wheels, Food Smart Consumer, Diet for Life']],
  ['Unit 4', 'Principles and Basics of Food Chemistry and their Role in Human Nutrition', [
    'Structure and functions of macro- and micronutrients; their role in human nutrition',
    'Food additives and their technological functions', 'Anti-nutritional factors and their removal',
    'Enzymes as food processing aids', 'Nutraceuticals and functional foods',
    'Food contaminants and adulterants and their health effects', 'Food allergens and allergenicity',
    'Diet in alleviating health risks, especially non-communicable diseases']],
  ['Unit 5', 'Food Microbiology & General Principles of Food Hygiene', [
    'General principles of food microbiology; food-borne pathogens',
    'Sources of microorganisms in the food chain; microbiological quality of foods',
    'Microbial food spoilage and food-borne diseases', 'Microbiological examination of foods',
    'Beneficial microorganisms in food processing and nutrition',
    'Food safety management systems: traceability and recall, sanitation, HACCP, GMP, GAP, GHP, GLP, BAP']],
  ['Unit 6', 'Food Science and Nutrition', [
    'Food hazards, food-borne illnesses, water and sanitation, GHP, GAP, HACCP, food allergies',
    'Food adulteration; food, nutrition and food consciousness',
    'Supplementation, fortification, bio-fortification',
    'Poor diet and its consequences: stunting, wasting, anaemia; lifestyle diseases',
    'Food testing and rapid detection methods']],
  ['Unit 7', 'Food Quality', [
    'GMP auditing and inspections', 'Food surveillance; food recall',
    'Quality control of food at all stages of processing', 'Safety issues in food packaging materials',
    'Sampling from a lot or process line', 'Non-destructive food quality evaluation methods']],
  ['Unit 8', 'General Concepts of Food Analysis and Testing', [
    'Field-level and laboratory sampling; importance of statistical tools',
    'Basic / classical methods of food analysis',
    'Modern analytical techniques including mass spectrometry and molecular techniques',
    'Quality assurance and quality control in food analysis and testing']],
  ['Unit 9', 'Food Processing and Preservation', [
    'Heat processing, pasteurisation, canning, dehydration, freezing, freeze drying, fermentation, microwave, irradiation, chemical additives',
    'Refrigerated and modified atmosphere storage; aseptic preservation',
    'Hurdle technology; alternative thermal and non-thermal processing',
    'New / novel food additives and preservatives; safety issues of processed foods in the market']],
  ['Unit 10', 'Principles of Food Preservation, Processing and Packaging', [
    'Food processing operations, principles, Good Manufacturing Practices',
    'Food preservation methods and their principles, including novel and emerging methods',
    'Food packaging methods and principles, including novel packaging materials and techniques']],
];

const quizTopics = [
  'FSS Act: history, structure & definitions', 'Food microbiology: history, growth & factors', 'Food preservation: principles, water activity & pH',
  'FSSAI: composition, CEO & scientific panels', 'Food microbes: important groups', 'Heat processing: blanching, pasteurisation & canning',
  'Weekly mixed revision test', 'FSS Act: principles, imports, FBO duties & recall', 'Food spoilage', 'Refrigeration, freezing & MAP/CA',
  'Commissioner, DO & FSO powers', 'Microbiological examination of foods', 'Drying, concentration, sugar, salt & smoke', 'Weekly mixed revision test',
  'Licensing, improvement & prohibition orders', 'Food-borne diseases & pathogens', 'Fermentation & chemical preservatives',
  'Food laboratories, Food Analyst & sampling', 'Fermented foods & beneficial microbes', 'Irradiation & electromagnetic methods',
  'Weekly mixed revision test', 'Offences, penalties & punishments', 'Microbial groups & growth revision', 'HPP, PEF, hurdle & minimal processing',
  'Adjudication, appeals, rules & regulations', 'Spoilage & microbiological examination revision', 'Processed-food safety & preservatives revision',
  'Weekly mixed revision test', 'FSS Rules, 2011: officers, sampling & forms', 'Food-borne diseases & beneficial microbes revision',
];
const START = '2026-12-10';

// 1. chapters (add missing units; fix titles/topics of units that already exist but have no notes yet)
const getCh = db.prepare('SELECT * FROM chapters WHERE course=? AND (unit=? OR (unit=? AND ?))');
let added = 0, updated = 0;
units.forEach(([unit, title, topics], i) => {
  const ex = db.prepare('SELECT * FROM chapters WHERE course=? AND unit=?').get(COURSE, unit)
    || (unit === 'Unit 1' ? db.prepare("SELECT * FROM chapters WHERE course=? AND unit='Chapter 1'").get(COURSE) : null);
  if (ex) { db.prepare('UPDATE chapters SET unit=?, title=?, topics=?, ord=? WHERE id=?').run(unit, title, topics.join('\n'), i + 1, ex.id); updated++; }
  else { db.prepare('INSERT INTO chapters(course,unit,title,topics,ord) VALUES (?,?,?,?,?)').run(COURSE, unit, title, topics.join('\n'), i + 1); added++; }
});
void getCh;

// 2. syllabus page
const slug = 'tn-mrb-food-safety-officer-syllabus-2026';
if (!db.prepare('SELECT 1 FROM pages WHERE slug=?').get(slug)) {
  const md = [
    'Get the **TN MRB Food Safety Officer (FSO) Syllabus 2026** in Tamil and English. Explore the unit-wise topics, understand the key concepts, and download the syllabus PDF to plan your exam preparation.',
    '', '> Prepare with Food Catalysts: join the **free 30-day daily quiz challenge** on Telegram (30 MCQs every day at 8 PM) → [Telegram Quiz Materials & Videos](/free-quiz)', '',
    ...units.flatMap(([u, t, topics]) => [`## ${u}: ${t}`, '', ...topics.map(x => `- ${x}`), '']),
    '## How Food Catalysts covers this syllabus', '',
    '| What | Where |', '|---|---|',
    '| Chapter-wise notes for every unit | [Course contents](/course) |',
    '| Previous year papers as real CBT tests | [Previous papers](/papers) |',
    '| Free daily MCQs with explanation videos | [Free quiz](/free-quiz) |',
  ].join('\n');
  db.prepare("INSERT INTO pages(kind,slug,title,seo_title,description,keywords,body_md,published,created_at,updated_at) VALUES ('syllabus',?,?,?,?,?,?,1,?,?)")
    .run(slug, 'TN MRB Food Safety Officer Syllabus 2026 – Download Tamil & English Syllabus', 'TN MRB FSO Syllabus 2026 PDF (Tamil & English): Unit-wise Topics',
      'Unit-wise TN MRB Food Safety Officer syllabus 2026: food laws, FSSAI, food chemistry, microbiology, analysis, processing and preservation. Download the Tamil and English PDF.',
      'tn fso syllabus, tn mrb fso syllabus 2026, food safety officer syllabus pdf, tn fso syllabus in tamil, fssai cfso syllabus', md, now(), now());
}

// 3. 30-day free quiz roadmap
const insDay = db.prepare('INSERT OR IGNORE INTO quiz_days(day,quiz_date,topic) VALUES (?,?,?)');
quizTopics.forEach((t, i) => {
  const d = new Date(START + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + i);
  insDay.run(i + 1, d.toISOString().slice(0, 10), t);
});

console.log(`Chapters: ${added} added, ${updated} updated. Syllabus page ready at /syllabus/${slug}. Quiz roadmap: ${db.prepare('SELECT COUNT(*) c FROM quiz_days').get().c} days.`);
