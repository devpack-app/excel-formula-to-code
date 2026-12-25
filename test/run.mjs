// Runs the generated code and compares every result with what Excel calculated (test/expected.json).
//
//   node test/run.mjs                 JavaScript, plus Python and PHP when they are installed
//   node test/run.mjs --only js,py
//   PHP_BIN=/path/to/php PHP_ARGS="-d extension=mbstring" node test/run.mjs --only php
//   MYSQL_DSN / PGLITE / SQLSERVER_DSN         see sql.mjs
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { convert, parse } from '../index.js';
import { collectRefs } from '../src/parser.js';
import { CASES } from './cases.mjs';
import { HERE, lookup, runJs, runPhp, runPy, same } from './lib.mjs';
import { runSql } from './sql.mjs';
import { KNOWN, mixedColumn } from './known.mjs';

const expected = new Map(JSON.parse(fs.readFileSync(path.join(HERE, 'expected.json'), 'utf8')).results.map(r => [r.f, r.v]));
const args = process.argv.slice(2), verbose = args.includes('-v');
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const PHP = process.env.PHP_BIN || 'php', PHP_ARGS = (process.env.PHP_ARGS || '').split(' ').filter(Boolean);
const PYTHON = process.env.PYTHON_BIN || 'python';
const has = (bin, a) => spawnSync(bin, a).status === 0;

const RUNNERS = {
  js: { run: async jobs => runJs(jobs), on: () => true },
  py: { run: jobs => runPy(jobs, PYTHON), on: () => has(PYTHON, ['--version']) },
  php: { run: jobs => runPhp(jobs, PHP, PHP_ARGS), on: () => has(PHP, ['-r', 'exit(PHP_VERSION_ID >= 70400 ? 0 : 1);']) },
  mysql: { run: jobs => runSql('mysql', jobs), on: () => !!process.env.MYSQL_DSN, sql: true },
  postgresql: { run: jobs => runSql('postgresql', jobs), on: () => !!process.env.PGLITE, sql: true },
  sqlserver: { run: jobs => runSql('sqlserver', jobs), on: () => !!process.env.SQLSERVER_DSN, sql: true },
};

async function check(name) {
  const r = RUNNERS[name];
  if (only ? !only.includes(name) : !r.on()) return `${name}: skipped`;
  const jobs = [], skipped = [], wrong = [], known = [], noted = [];
  for (const { f } of CASES) {
    const refs = [...collectRefs(parse(f))];
    // E and L hold dates; Excel ignores case, so the comparison with Excel does too
    const result = convert(f, { to: r.sql ? 'sql' : name, dialect: r.sql ? name : 'mysql', dates: ['E', 'L'], ignoreCase: true });
    if (result.unsupported.length) { skipped.push(f); continue; }
    const nodes = new Map(refs.map(([k, n]) => [k, n]));
    const calls = r.sql ? [] : expected.get(f).map((_, i) => result.inputs.map(x => lookup(nodes.get(x.ref), 2 + i, f)));
    jobs.push({ f, code: result.code, calls });
  }
  const results = await r.run(jobs);
  let values = 0;
  results.forEach((got, j) => {
    const { f, code } = jobs[j], want = expected.get(f);
    const tooOld = r.sql && got[0] && got[0].error && /is not a recognized built-in function|usage of the option NEXT/.exec(got[0].error);
    if (tooOld) { noted.push(`${f}  ${got[0].error.split('\r')[0]}`); return; }
    const row = want.findIndex((v, i) => !same(got.length === 1 ? got[0] : got[i], v, r.sql ? 2e-4 : 1e-9));
    values += want.length;
    if (row < 0) return;
    const line = `${f}\n      row ${row + 2}: got ${JSON.stringify(got.length === 1 ? got[0] : got[row])}, Excel says ${JSON.stringify(want[row])}`;
    const why = (KNOWN[name] || {})[f] || (r.sql ? mixedColumn(f) : undefined);
    if (why) known.push(`${f}  (${why})  got ${JSON.stringify(got.length === 1 ? got[0] : got[row])}, Excel ${JSON.stringify(want[row])}`); else wrong.push(line + (verbose ? '\n' + code : ''));
  });
  const run = jobs.length - noted.length;
  let out = `${name}: ${run - wrong.length - known.length} of ${run} formulas match Excel (${values} values checked), ${wrong.length} wrong, ${known.length} known differences, ${skipped.length} not translated`;
  if (noted.length) out += `, ${noted.length} the test server is too old for`;
  if (wrong.length) { out += '\n    ' + wrong.join('\n    '); process.exitCode = 1; }
  if (args.includes('--list')) out += `\n  known: ${known.join('\n    ')}\n  not translated: ${skipped.join('\n    ')}\n  server: ${noted.join('\n    ')}`;
  return out;
}

// Every language runs in its own process, so they can all run at once
(await Promise.all(Object.keys(RUNNERS).map(name => check(name).catch(e => { process.exitCode = 1; return `${name}: ${e.stack}`; })))).forEach(s => console.log(s));
