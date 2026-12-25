// Writes the workbook and the formulas for excel.ps1. With --new, only formulas that expected.json does not have yet.
import fs from 'node:fs';
import { DATA, PRODUCTS, TIERS } from './sheet.mjs';
import { CASES } from './cases.mjs';
import { serial } from './lib.mjs';

const cell = v => (v && v.d ? { serial: serial(v.d) } : v);
const file = new URL('./expected.json', import.meta.url);
const have = process.argv.includes('--new') ? new Set(JSON.parse(fs.readFileSync(file, 'utf8')).results.map(r => r.f)) : new Set();
const list = CASES.filter(c => !have.has(c.f));
console.log(JSON.stringify({
  sheets: [['Data', DATA], ['Products', PRODUCTS], ['Tiers', TIERS]].map(([name, rows]) => ({ name, rows: rows.map(r => r.map(cell)) })),
  formulas: list.map(c => c.excel), keys: list.map(c => c.f),
}));
