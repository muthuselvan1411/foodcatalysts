// A free 10-question sample chapter mock (Unit 5, Food Microbiology), so "Take a free mock" works from day one.
// TN MRB pattern: ½ mark per question, no negative marking.
const { db, now } = require('../lib/db');

const Q = [
  ['The minimum water activity (aw) needed for the growth of most spoilage bacteria is about', ['0.80', '0.88', '0.91', '0.75'], 'C', 'Most bacteria need aw of about 0.91 or more. Most yeasts grow down to about 0.88, most moulds to about 0.80, and halophilic bacteria to about 0.75.'],
  ['The temperature range called the "danger zone" for bacterial growth in food is', ['0 °C to 4 °C', '5 °C to 60 °C', '60 °C to 100 °C', '−18 °C to 0 °C'], 'B', 'Between 5 °C and 60 °C pathogens multiply quickly, so hot food is held above 60 °C and cold food below 5 °C.'],
  ['Botulism is caused by', ['Clostridium perfringens', 'Clostridium botulinum', 'Bacillus cereus', 'Staphylococcus aureus'], 'B', 'Clostridium botulinum produces a neurotoxin, mainly in low-acid canned foods processed without enough heat.'],
  ['The emetic (vomiting) toxin of Bacillus cereus is', ['Cereulide', 'Enterotoxin B', 'Tetrodotoxin', 'Patulin'], 'A', 'Cereulide is a heat-stable toxin, typically formed in cooked rice held warm; the diarrhoeal type is caused by heat-labile enterotoxins.'],
  ['Which pathogen can grow at refrigeration temperature?', ['Salmonella Typhi', 'Listeria monocytogenes', 'Shigella dysenteriae', 'Vibrio cholerae'], 'B', 'Listeria monocytogenes is psychrotrophic: it multiplies slowly even at about 4 °C, which makes ready-to-eat chilled foods risky.'],
  ['Staphylococcal food poisoning is caused by', ['Infection with bacterial spores', 'A preformed heat-stable enterotoxin', 'A mycotoxin', 'Histamine'], 'B', 'It is an intoxication: the toxin is formed in the food before eating and survives cooking, so symptoms start within a few hours.'],
  ['The HTST method of milk pasteurisation uses', ['63 °C for 30 seconds', '72 °C for 15 seconds', '135 °C for 2 seconds', '100 °C for 15 minutes'], 'B', 'HTST = High Temperature Short Time: about 72 °C (71.7 °C) for 15 seconds. The holding (LTLT) method is 63 °C for 30 minutes; UHT is about 135 °C for 1–2 seconds.'],
  ['Aflatoxins are produced mainly by', ['Penicillium expansum', 'Aspergillus flavus', 'Fusarium graminearum', 'Claviceps purpurea'], 'B', 'Aspergillus flavus and A. parasiticus produce aflatoxins in groundnuts, maize and other stored crops. Patulin comes from Penicillium expansum; ergot alkaloids from Claviceps.'],
  ['Scombroid fish poisoning is caused by', ['Ciguatoxin', 'Saxitoxin', 'Histamine', 'Tetrodotoxin'], 'C', 'Bacteria convert histidine in fish such as tuna and mackerel into histamine when the fish is not kept cold.'],
  ['The D-value of a micro-organism is', ['The time needed to kill all micro-organisms', 'The time at a given temperature to reduce the population by 90%', 'The temperature change that changes the D-value ten-fold', 'The time spores take to germinate'], 'B', 'D-value = decimal reduction time: one log (90%) reduction at a stated temperature. The temperature change for a ten-fold change in D is the z-value.'],
];

module.exports = function seedSampleMock() {
  if (db.prepare("SELECT 1 FROM tests WHERE series IS NOT NULL").get()) return;
  db.transaction(() => {
    const t = Number(db.prepare(`INSERT INTO tests(title,exam,year,kind,duration_min,marks_per_q,neg_mark,instructions,free,published,created_at,description,series,unit_no)
      VALUES (?,?,?,?,?,?,?,?,1,1,?,?,?,?)`).run('Unit 5 · Chapter Mock 1: Food Microbiology (free sample)', 'TN MRB FSO', 2027, 'mock', 10, 0.5, 0,
      'This free sample follows the TN MRB pattern: ½ mark per question and no negative marking. The full chapter mocks have 100 questions each.', now(),
      'Free sample chapter mock on Food Microbiology: 10 questions, ½ mark each, no negative marking, with rank and full solutions.', 'chapter', 5).lastInsertRowid);
    const s = Number(db.prepare('INSERT INTO sections(test_id,name,ord) VALUES (?,?,1)').run(t, '5 · Food Microbiology').lastInsertRowid);
    const ins = db.prepare('INSERT INTO questions(test_id,section_id,ord,text,opt_a,opt_b,opt_c,opt_d,answer,explanation) VALUES (?,?,?,?,?,?,?,?,?,?)');
    Q.forEach(([q, o, a, x], i) => ins.run(t, s, i + 1, q, o[0], o[1], o[2], o[3], a, x));
  })();
};
