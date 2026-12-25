// Options, errors, exact output and the command line. The calculation tests are in run.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FormulaError, convert, supportedFunctions } from '../index.js';
import { CASES } from './cases.mjs';

const cli = fileURLToPath(new URL('../cli.js', import.meta.url));
const run = (args, input = '') => { const r = spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8' }); return { out: r.stdout, err: r.stderr, code: r.status }; };
const js = (f, args, options) => new Function(convert(f, options).code + '\nreturn calculate;')()(...args);

test('expressions', () => {
  const f = '=IF(AND(B2>=1000,C2="VIP"),B2*0.9,B2)', ex = o => convert(f, o).expression;
  assert.equal(ex({}), "B2 >= 1000 && C2 === 'VIP' ? B2 * 0.9 : B2");
  assert.equal(ex({ to: 'python' }), "b2 * 0.9 if b2 >= 1000 and c2 == 'VIP' else b2");
  assert.equal(ex({ to: 'php' }), "$b2 >= 1000 && $c2 == 'VIP' ? $b2 * 0.9 : $b2");
  assert.equal(ex({ to: 'sql', names: { B: 'amount', C2: 'tier' } }), "CASE WHEN amount >= 1000 AND tier = 'VIP' THEN amount * 0.9 ELSE amount END");
});

test('names, functionName and table', () => {
  const r = convert('=B2*(1+C2)', { names: { B2: 'price', C2: 'tax rate' }, functionName: 'gross' });
  assert.equal(r.code, 'function gross(price, tax_rate) {\n  return price * (1 + tax_rate);\n}\n');
  assert.deepEqual(r.inputs, [{ ref: 'B2', name: 'price', kind: 'cell' }, { ref: 'C2', name: 'tax_rate', kind: 'cell' }]);
  assert.match(convert('=B2*2', { to: 'sql', table: 'shop.orders' }).code, /FROM shop\.orders;/);
  assert.equal(convert('=B2+C2', { names: { B2: 'class', C2: 'x' } }).inputs[0].name === 'class', false); // reserved word
  const same = convert('=B2+C2', { names: { B2: 'x', C2: 'x' } }).inputs.map(i => i.name);
  assert.equal(new Set(same).size, 2);
});

test('a name cannot inject code', () => {
  for (const to of ['js', 'python', 'php']) assert.match(convert('=B2', { to, names: { B2: 'x){}; evil(' } }).inputs[0].name, /^\w+$/);
  assert.match(convert('=B2', { to: 'sql', dialect: 'postgresql', names: { B2: 'a"; DROP TABLE x' } }).expression, /^"a""; DROP TABLE x"$/);
  assert.equal(convert('="it\'s \\"', { to: 'sql' }).expression, "'it''s \\\\'");
  assert.equal(convert('="it\'s \\"', { to: 'sql', dialect: 'sqlserver' }).expression, "'it''s \\'");
});

test('structured references', () => {
  assert.equal(js('=SUM(Sales[Amount])', [[1, 2, 'x']]), 3);
  assert.equal(js('=[@Price]*[@Qty]', [2, 3]), 6);
  assert.equal(convert('=SUM(Sales[Amount])', { to: 'sql' }).code, 'SELECT\n  SUM(amount) AS result\nFROM sales;\n');
});

test('operator precedence is Excel precedence', () => {
  assert.equal(js('=-2^2', []), 4);
  assert.equal(js('=2^3^2', []), 64);
  assert.equal(js('=50%*4', []), 2);
  assert.equal(js('="a"&1+2', []), 'a3');
});

test('only the helpers, imports and inputs that the code uses', () => {
  for (const to of ['js', 'python', 'php']) {
    assert.doesNotMatch(convert('=ISNUMBER(SEARCH("@",A2))', { to }).code, /(function|def) search/);
    for (const { f } of CASES) {
      const { code, inputs, expression } = convert(f, { to });
      const uses = name => code.match(new RegExp('\\b' + name + '\\b', 'g')).length > 1;
      for (const [, name] of code.matchAll(/^(?:function|def) (\w+)\(/gm)) assert.ok(name === 'calculate' || uses(name), `${to}: ${name} in ${f}`);
      for (const [, names] of code.matchAll(/^(?:from \w+ )?import (.+)$/gm)) for (const name of names.split(', ')) assert.ok(uses(name), `${to}: import ${name} in ${f}`);
      for (const { name } of inputs) assert.match(expression, new RegExp('\\b' + name + '\\b'), `${to}: ${name} in ${f}`);
    }
  }
});

test('ignoreCase', () => {
  assert.equal(js('=A1="north"', ['North']), false);
  assert.equal(js('=A1="north"', ['North'], { ignoreCase: true }), true);
});

test('functions without a translation are reported', () => {
  const r = convert('=XIRR(A1:A5,B1:B5)');
  assert.deepEqual(r.unsupported, ['XIRR']);
  assert.match(r.code, /TODO/);
  assert.ok(!supportedFunctions.includes('XIRR') && supportedFunctions.includes('SUMIFS'));
});

test('errors', () => {
  assert.throws(() => convert('=SUM(A1'), FormulaError);
  assert.throws(() => convert('=IF(A1>,1,2)'), e => e instanceof FormulaError && e.position === 7);
  assert.throws(() => convert(''), FormulaError);
  assert.throws(() => convert('=A1', { to: 'ruby' }), TypeError);
  assert.throws(() => convert('=A1', { to: 'sql', dialect: 'oracle' }), TypeError);
});

test('command line', () => {
  const r = run(['=IF(A1>10,SUM(B1:B5),0)', '--to', 'sql', '-d', 'postgres', '-n', 'A1=qty', '--table', 'orders']);
  assert.equal(r.code, 0);
  assert.match(r.out, /CASE WHEN qty > 10 THEN .*FROM orders;/s);
  assert.equal(run(['--to', 'python', '-e'], 'A1+1\r\n=A1*2\r\n').out, 'a1 + 1\na1 * 2\n');
  assert.equal(run(['=XIRR(A1:A5,B1:B5)']).code, 2);
  const bad = run(['=1+']);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /\^/);
  assert.equal(run(['=A1', '--nope']).code, 1);
  assert.equal(run(['=A1', '--to', 'ruby']).code, 1);
  assert.equal(JSON.parse(run(['=A1', '--json']).out).expression, 'A1');
  assert.match(run(['--help']).out, /Usage/);
});
