// Shared by the test runner: sheet lookup, comparison with Excel, and one executor per language.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA, PRODUCTS, TIERS, FIRST } from './sheet.mjs';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHEETS = { Data: DATA, Products: PRODUCTS, Tiers: TIERS };
export const serial = s => Date.parse(s + 'T00:00:00Z') / 864e5 + 25569;
const colNo = c => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
const at = (sheet, col, row) => {
  const r = SHEETS[sheet][row - 2], v = r ? r[col] : null;
  return v === undefined ? null : v;
};

// Value of a reference (C2, $C$2:$C$8, Products!A2:C6) when the formula is filled down to `row`
export function lookup(input, row, src) {
  const sheet = input.sheet || 'Data', shift = row - FIRST;
  const split = (c, fixed) => {
    const [, a, n] = /^([A-Z]+)(\d+)$/.exec(c);
    return [colNo(a), +n + (fixed('$' + a + '$' + n) ? 0 : shift)];
  };
  const [c1, r1] = split(input.a, abs => !!input.b && src.includes(abs + ':'));
  if (!input.b) return at(sheet, c1, r1);
  const [c2, r2] = split(input.b, abs => src.includes(':' + abs)), rows = [];
  for (let r = r1; r <= r2; r++) {
    const line = [];
    for (let c = c1; c <= c2; c++) line.push(at(sheet, c, r));
    rows.push(line);
  }
  return c1 === c2 ? rows.map(r => r[0]) : input.a.replace(/\D/g, '') === input.b.replace(/\D/g, '') ? rows[0] : rows;
}

export function same(got, want, tol = 1e-9) {
  if (got && got.d) got = serial(got.d) + (got.t || 0);
  if (typeof want === 'number' && typeof got === 'string') got = /^\d{4}-\d\d-\d\d/.test(got) ? serial(got.slice(0, 10)) : got.trim() !== '' && !isNaN(got) ? Number(got) : got; // SQL drivers return dates and decimals as text
  if (want && want.error) return got === null || !!(got && got.error);
  if (got && got.error) return false;
  if (got === null || got === undefined || got === '') return want === null || want === '' || want === 0;
  if (typeof want === 'boolean') return got === want || got === +want;
  if (typeof want === 'number') return typeof got === 'number' && Math.abs(got - want) <= tol * Math.max(1, Math.abs(want));
  return got === want;
}

const asDate = v => (Array.isArray(v) ? v.map(asDate) : v && v.d ? new Date(v.d + 'T00:00:00') : v);
const p2 = n => String(n).padStart(2, '0');
export function runJs(jobs) {
  return jobs.map(j => {
    let fn;
    try { fn = new Function(j.code + '\nreturn calculate;')(); } catch (e) { return j.calls.map(() => ({ error: 'SYNTAX ' + e.message })); }
    return j.calls.map(args => {
      try {
        const v = fn(...args.map(asDate));
        if (v instanceof Date) return isNaN(v) ? { error: 'Invalid Date' } : { d: `${v.getFullYear()}-${p2(v.getMonth() + 1)}-${p2(v.getDate())}`, t: (v.getHours() * 60 + v.getMinutes()) / 1440 };
        if (typeof v === 'number' && !Number.isFinite(v)) return { error: String(v) };
        return v === undefined ? null : v;
      } catch (e) { return { error: e.message }; }
    });
  });
}

// Sends the jobs to a child process as JSON on stdin and reads JSON back
export const viaStdin = (cmd, args, data) => new Promise((ok, bad) => {
  const p = spawn(cmd, args);
  let out = '', err = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => { out += d; });
  p.stderr.on('data', d => { err += d; });
  p.on('error', bad);
  p.on('close', () => { try { ok(JSON.parse(out)); } catch { bad(new Error(`${cmd}: ${(err || out).slice(0, 2000)}`)); } });
  p.stdin.end(JSON.stringify(data));
});
export const runPy = (jobs, bin = 'python') => viaStdin(bin, ['-X', 'utf8', path.join(HERE, 'run.py')], jobs);
export const runPhp = (jobs, bin = 'php', args = []) => viaStdin(bin, [...args, path.join(HERE, 'run.php')], jobs);
