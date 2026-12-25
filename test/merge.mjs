// node test/merge.mjs new1.json new2.json ... : adds new Excel results to expected.json, in the order of cases.mjs
import fs from 'node:fs';
import { CASES } from './cases.mjs';

const file = new URL('./expected.json', import.meta.url), all = new Map();
let version;
for (const f of [file, ...process.argv.slice(2)]) {
  if (!fs.existsSync(f)) continue;
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  version = j.version;
  j.results.forEach(r => (r.bad ? console.log('Excel rejected', r.f, r.bad) : all.set(r.f, r)));
}
const results = CASES.filter(c => all.has(c.f)).map(c => JSON.stringify({ f: c.f, ...(c.excel !== c.f && { excel: c.excel }), v: all.get(c.f).v }));
fs.writeFileSync(file, `{"version":"${version}","results":[\n${results.join(',\n')}\n]}\n`);
console.log(results.length, 'of', CASES.length, 'formulas have an Excel result');
