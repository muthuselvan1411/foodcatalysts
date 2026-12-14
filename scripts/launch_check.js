// Launch check from the command line (same list as Admin → Overview → Launch check).
//   node scripts/launch_check.js          (uses .env and the data folder, like the site)
// Exit code 1 when something must be fixed before launch.
const { launchCheck } = require('../lib/launch-check');
const found = launchCheck();
const must = found.filter(x => x.level === 'block'), warn = found.filter(x => x.level === 'warn');
for (const [title, list] of [['MUST FIX before launch', must], ['Check', warn]]) {
  if (!list.length) continue;
  console.log(`\n${title} (${list.length}):`);
  for (const x of list) console.log(` - [${x.area}] ${x.text}${x.fix ? `\n     → ${x.fix}` : ''}`);
}
console.log(must.length ? `\n${must.length} thing(s) must be fixed before launch.` : '\nNo blocking problems found.');
process.exitCode = must.length ? 1 : 0;
