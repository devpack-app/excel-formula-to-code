// Creates the test workbook as tables and runs the generated queries.
//   MYSQL_DSN=127.0.0.1:3306:user:password  (needs PHP with mysqli; uses a database called xl_formula_test)
//   SQLSERVER_DSN=".\SQLEXPRESS"            (Windows sign-in; creates tables in tempdb and drops them at the end)
import path from 'node:path';
import { DATA, PRODUCTS, TIERS } from './sheet.mjs';
import { HERE, viaStdin } from './lib.mjs';

function setup(server) {
  const my = server === 'mysql', real = my ? 'DOUBLE' : 'FLOAT', txt = my ? 'VARCHAR(100)' : 'NVARCHAR(100)';
  const type = { A: txt, B: txt, C: real, D: 'DECIMAL(18, 6)', E: 'DATE', F: my ? 'BOOLEAN' : 'BIT', G: txt, H: txt, I: txt, J: txt, K: real, L: 'DATE' };
  const lit = v => (v === null ? 'NULL' : v.d ? `'${v.d}'` : typeof v === 'string' ? (my ? "'" + v.replace(/\\/g, '\\\\').replace(/'/g, "''") + "'" : "N'" + v.replace(/'/g, "''") + "'") : typeof v === 'boolean' ? String(+v) : String(v));
  const table = (name, types, rows) => [
    `CREATE TABLE ${name} (row_no INT PRIMARY KEY, ${types.map((t, i) => `col_${String.fromCharCode(97 + i)} ${t}`).join(', ')})`,
    ...rows.map((r, i) => `INSERT INTO ${name} VALUES (${[i + 2, ...r.map(lit)].join(', ')})`),
  ];
  // column G mixes types, which a table cannot: it is text here, and TRUE is stored as 'TRUE'
  const data = DATA.map(r => r.map((v, i) => (i === 6 && v !== null ? String(v).toUpperCase() : v)));
  return [
    ...table('my_table', Object.values(type), data),
    ...table('products', [txt, txt, real], PRODUCTS),
    ...table('tiers', [real, real], TIERS),
  ];
}

export async function runSql(server, jobs) {
  const input = { setup: setup(server), tables: ['my_table', 'products', 'tiers'], queries: jobs.map(j => j.code) };
  if (server === 'mysql') return viaStdin(process.env.PHP_BIN || 'php', [...(process.env.PHP_ARGS || '').split(' ').filter(Boolean), path.join(HERE, 'run-mysql.php')], input);
  return viaStdin('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'run-sqlserver.ps1')], input);
}
