// Input lab report: what the recorder saw, one column per run.
//   npm run input-report -- <run> [<run> …] [--events] [--codes] [--local]
// Without a run, lists the runs. --events prints each event in order, --codes the code words of /see.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { summarize } from '../src/input-lab.mjs';
import { seeCodes } from '../src/input-lab-pages.mjs';

const { values: args, positionals: runs } = parseArgs({
  allowPositionals: true, options: { events: { type: 'boolean', default: false }, codes: { type: 'boolean', default: false }, local: { type: 'boolean', default: false } },
});
if (runs.some((r) => !/^[a-z0-9-]{1,40}$/.test(r))) {
  console.error('run ids use a-z, 0-9 and -');
  process.exit(1);
}
const d1 = (sql) => JSON.parse(execFileSync('npx', [
  'wrangler', 'd1', 'execute', 'attribution-now-hits', args.local ? '--local' : '--remote', '--json', '--command', sql,
], { cwd: join(dirname(fileURLToPath(import.meta.url)), '..'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })).flatMap((r) => r.results || []);

if (!runs.length) {
  console.table(d1('SELECT run, min(ts) AS first, max(ts) AS last, count(DISTINCT view) AS page_views FROM input_lab GROUP BY run ORDER BY first'));
} else {
  const rows = d1(`SELECT run, page, view, seq, body FROM input_lab WHERE run IN (${runs.map((r) => `'${r}'`).join(', ')}) ORDER BY ts, seq`);
  runs.forEach((run) => {
    const mine = rows.filter((r) => r.run === run);
    console.log(`\n== ${run}: ${mine.length} posts`);
    if (args.codes) console.table(seeCodes(run));
    if (!mine.length) return;
    console.dir(summarize(mine), { depth: 4, maxArrayLength: 60, breakLength: 160 });
    if (args.events) mine.forEach((r) => JSON.parse(r.body).events.forEach((e) => console.log(r.page, JSON.stringify(e))));
  });
}
