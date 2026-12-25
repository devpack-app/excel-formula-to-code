#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { convert, supportedFunctions } from './index.js';

const HELP = `Convert an Excel formula to JavaScript, Python, PHP or SQL.

Usage
  excel-formula-to-code '=IF(A1>10,SUM(B1:B5),0)' --to python
  excel-formula-to-code --to sql < formulas.txt        one formula per line

Use single quotes in bash and PowerShell, because $A$1 inside double quotes is read as a variable.

Options
  -t, --to <language>      js (default), python, php or sql
  -d, --dialect <name>     mysql (default), postgresql or sqlserver
  -n, --name <ref=name>    name an input or column: --name B2=price --name C2:C9=amounts
      --dates <refs>       cells or columns that hold dates: --dates E,L2
      --table <name>       table name for SQL
      --function <name>    name of the generated function (default: calculate)
  -i, --ignore-case        compare text like Excel does, without case
  -e, --expression         print only the expression, without the function or SELECT
      --json               print code, expression, inputs, warnings and unsupported as JSON
      --list               list the supported Excel functions
  -v, --version
  -h, --help

Notes about differences from Excel go to stderr. The exit code is 1 when a formula
cannot be read and 2 when a function in it could not be translated.
`;

const fail = message => { console.error(message); process.exitCode = 1; };

function main() {
  let args;
  try {
    args = parseArgs({
      allowPositionals: true,
      options: {
        to: { type: 'string', short: 't', default: 'js' }, dialect: { type: 'string', short: 'd' },
        name: { type: 'string', short: 'n', multiple: true, default: [] }, dates: { type: 'string' },
        table: { type: 'string' }, function: { type: 'string' }, 'ignore-case': { type: 'boolean', short: 'i' },
        expression: { type: 'boolean', short: 'e' }, json: { type: 'boolean' }, list: { type: 'boolean' },
        version: { type: 'boolean', short: 'v' }, help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) { return fail(`${e.message}\nRun with --help to see the options.`); }
  const o = args.values;
  if (o.help) return void process.stdout.write(HELP);
  if (o.version) return console.log(JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version);
  if (o.list) return console.log(supportedFunctions.join('\n'));

  let formulas = args.positionals;
  if (!formulas.length) {
    if (process.stdin.isTTY) return void process.stdout.write(HELP);
    formulas = readFileSync(0, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
  }
  const names = {};
  for (const pair of o.name) {
    const i = pair.indexOf('=');
    if (i < 1 || i === pair.length - 1) return fail(`--name needs a reference and a name, like --name B2=price. Got "${pair}".`);
    names[pair.slice(0, i)] = pair.slice(i + 1);
  }
  const options = {
    to: o.to, dialect: o.dialect, names, table: o.table, functionName: o.function,
    ignoreCase: o['ignore-case'], expressionOnly: o.expression, dates: o.dates ? o.dates.split(',').map(s => s.trim()).filter(Boolean) : undefined,
  };
  const all = [];
  for (const formula of formulas) {
    let result;
    try { result = convert(formula, options); } catch (e) {
      fail(e.position === undefined ? e.message : `${formula}\n${' '.repeat(e.position)}^ ${e.message}`);
      if (e instanceof TypeError) return;
      continue;
    }
    if (o.json) { all.push({ formula, ...result }); continue; }
    process.stdout.write(result.code);
    const about = formulas.length > 1 ? `${formula}: ` : '';
    result.warnings.forEach(w => console.error(`note: ${about}${w}`));
    if (result.unsupported.length) { console.error(`not translated: ${about}${result.unsupported.join(', ')}`); process.exitCode ||= 2; }
  }
  if (o.json) console.log(JSON.stringify(all.length === 1 && args.positionals.length ? all[0] : all, null, 2));
}

main();
