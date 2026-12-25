// Tokenizer and parser with Excel's operator precedence

const ERRORS = /^#(NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|SPILL!|CALC!|GETTING_DATA)/i;
const CELL = /^\$?([A-Za-z]{1,3})\$?(\d+)$/;
const COL = /^\$?([A-Za-z]{1,3})$/;

export class FormulaError extends Error {
  constructor(message, position) {
    super(message);
    this.name = 'FormulaError';
    this.position = position;
  }
}

const bare = s => s.replace(/\$/g, '').toUpperCase();
const rowFixed = s => /\$\d+$/.test(s);

function tokenize(src) {
  const lead = /^\s*=?/.exec(src)[0].length, s = src.slice(lead), toks = [];
  let i = 0;
  const err = msg => { throw new FormulaError(msg, lead + i); };
  const push = (t, v, len, extra) => { toks.push({ t, v, pos: lead + i, ...extra }); i += len; };
  while (i < s.length) {
    const c = s[i], rest = s.slice(i);
    if (/\s/.test(c)) { i++; continue; }
    if (c === '"') {
      const m = /^"((?:[^"]|"")*)"/.exec(rest);
      if (!m) err('A text value is missing its closing double quote (").');
      push('str', m[1].replace(/""/g, '"'), m[0].length);
      continue;
    }
    let m;
    if ((m = ERRORS.exec(rest))) { push('err', m[0].toUpperCase(), m[0].length); continue; }
    if ((m = /^(<=|>=|<>|[-+*/^&=<>%])/.exec(rest))) { push('op', m[0], m[0].length); continue; }
    if ('(){},;'.includes(c)) { push(c, c, 1); continue; }
    // structured references: Sales[Amount], Sales[@Amount], [@[Unit Price]]
    if ((m = /^([\p{L}_][\p{L}\d_.]*)?\[(@)?(?:\[([^[\]]+)\]|([^[\]@]+))\]/u.exec(rest))) {
      push('name', (m[3] || m[4]).trim(), m[0].length, { table: m[1] || null, row: !!m[2], column: !m[2] });
      continue;
    }
    // sheet prefix: 'My Sheet'!A1 or Sheet1!A1
    let sheet = null, at = 0;
    if ((m = /^'((?:[^']|'')+)'!/.exec(rest)) || (m = /^([\p{L}_][\p{L}\d_.]*)!/u.exec(rest))) { sheet = m[1].replace(/''/g, "'"); at = m[0].length; }
    const r2 = rest.slice(at);
    if ((m = /^\$?\d+:\$?\d+/.exec(r2))) { push('ref', null, at + m[0].length, { sheet, a: m[0].replace(/\$/g, ''), b: null, rows: true }); continue; }
    if (!sheet && (m = /^(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?/i.exec(r2))) { push('num', Number(m[0]), m[0].length); continue; }
    if ((m = /^[\p{L}_\\$][\p{L}\d_.$]*/u.exec(r2))) {
      const w = m[0], after = r2.slice(w.length);
      if (!sheet && /^\s*\(/.test(after)) { push('fn', w.replace(/^(_xlfn\.|_xlws\.)+/i, '').toUpperCase(), w.length); continue; }
      if (CELL.test(w)) {
        const r = /^:(\$?[A-Za-z]{1,3}\$?\d+)(?![\w(])/.exec(after);
        push('ref', null, at + w.length + (r ? r[0].length : 0), {
          sheet, a: bare(w), b: r ? bare(r[1]) : null, fixed: /^\$[A-Za-z]+\$/.test(w), running: !!r && rowFixed(w) !== rowFixed(r[1]),
        });
        continue;
      }
      const r = COL.test(w) && /^:(\$?[A-Za-z]{1,3})(?![\w(])/.exec(after);
      if (r) { push('ref', null, at + w.length + r[0].length, { sheet, a: bare(w), b: bare(r[1]), cols: true }); continue; }
      if (!sheet && /^(TRUE|FALSE)$/i.test(w)) { push('bool', /^t/i.test(w), w.length); continue; }
      push('name', w, at + w.length, { sheet });
      continue;
    }
    err(`Unexpected character “${c}”.`);
  }
  return toks;
}

// Excel precedence: negation > % > ^ > * / > + - > & > comparison
const BIN = { '=': 5, '<>': 5, '<': 5, '>': 5, '<=': 5, '>=': 5, '&': 10, '+': 15, '-': 15, '*': 20, '/': 20, '^': 30 };

export function parse(src) {
  const toks = tokenize(String(src));
  if (!toks.length) throw new FormulaError('Enter a formula, for example =IF(A2>10, "High", "Low").', 0);
  let k = 0;
  const peek = () => toks[k], next = () => toks[k++];
  const fail = (msg, t) => { throw new FormulaError(msg, t ? t.pos : src.length); };
  function primary() {
    const t = next();
    if (!t) fail('The formula ends too early: an operand is missing.');
    if (t.t === 'op' && (t.v === '-' || t.v === '+')) return { t: 'un', op: t.v, e: expr(40) };
    if (t.t === 'num' || t.t === 'str' || t.t === 'bool' || t.t === 'err') return { t: t.t, v: t.v };
    if (t.t === 'ref' || t.t === 'name') { const { pos, ...n } = t; return n; }
    if (t.t === '(') {
      const e = expr(0), c = next();
      if (!c || c.t !== ')') fail(`Expected a closing parenthesis${c ? ` but found “${c.v ?? c.a}”` : ' before the end of the formula'}.`, c);
      return e;
    }
    if (t.t === '{') {
      const rows = [[]];
      for (;;) {
        rows[rows.length - 1].push(primary());
        const s = next();
        if (!s) fail('The array constant is missing its closing }.');
        if (s.t === '}') break;
        if (s.t === ';') rows.push([]);
        else if (s.t !== ',') fail('Array constants may only contain values separated by , and ;', s);
      }
      return { t: 'array', rows };
    }
    if (t.t === 'fn') {
      next(); // the opening parenthesis is guaranteed by the tokenizer
      const args = [];
      if (peek() && peek().t === ')') { next(); return { t: 'call', name: t.v, args }; }
      for (;;) {
        const p = peek();
        args.push(p && (p.t === ',' || p.t === ';' || p.t === ')') ? { t: 'empty' } : expr(0));
        const s = next();
        if (!s) fail(`${t.v}( is missing its closing parenthesis.`);
        if (s.t === ')') break;
        if (s.t !== ',' && s.t !== ';') fail(`Expected , or ) in ${t.v}( but found “${s.v ?? s.a}”.`, s);
      }
      return { t: 'call', name: t.v, args };
    }
    fail(`Unexpected “${t.v}”.`, t);
  }
  function expr(min) {
    let left = primary();
    for (;;) {
      const t = peek();
      if (!t || t.t !== 'op') break;
      if (t.v === '%') { if (35 < min) break; next(); left = { t: 'pct', e: left }; continue; }
      const p = BIN[t.v];
      if (p === undefined || p < min) break;
      next();
      left = { t: 'bin', op: t.v, l: left, r: expr(p + 1) };
    }
    return left;
  }
  const ast = expr(0);
  if (k < toks.length) fail(`Unexpected “${toks[k].v ?? toks[k].a}”. Check for a missing operator or an extra parenthesis.`, toks[k]);
  return markLists(expandLet(ast, new Map()));
}

const mapChildren = (n, f) => {
  if (n.t === 'bin') return { ...n, l: f(n.l), r: f(n.r) };
  if (n.t === 'un' || n.t === 'pct') return { ...n, e: f(n.e) };
  if (n.t === 'call') return { ...n, args: n.args.map(f) };
  if (n.t === 'array') return { ...n, rows: n.rows.map(r => r.map(f)) };
  return n;
};
export const children = n => (n.t === 'bin' ? [n.l, n.r] : n.t === 'un' || n.t === 'pct' ? [n.e] : n.t === 'call' ? n.args : n.t === 'array' ? n.rows.flat() : []);
export const some = (n, test) => test(n) || children(n).some(c => some(c, test));

// LET(x, 1, y, x + 1, x * y) is written out as one expression
function expandLet(n, scope) {
  if (n.t === 'name' && !n.sheet && !n.table && !n.row && !n.column && scope.has(n.v.toLowerCase())) return scope.get(n.v.toLowerCase());
  if (n.t === 'call' && n.name === 'LET' && n.args.length % 2 === 1 && n.args.length > 2) {
    const inner = new Map(scope);
    for (let i = 0; i + 1 < n.args.length; i += 2) {
      if (n.args[i].t !== 'name') return n;
      inner.set(n.args[i].v.toLowerCase(), expandLet(n.args[i + 1], inner));
    }
    return expandLet(n.args[n.args.length - 1], inner);
  }
  return mapChildren(n, c => expandLet(c, scope));
}

export const isList = n => (n.t === 'ref' && !!(n.b || n.rows)) || (n.t === 'name' && !!n.column) || n.t === 'array';

// SUMPRODUCT((Region="North")*Amount): named ranges in there are lists, not single values
function markLists(n) {
  if (n.t === 'call' && n.name === 'SUMPRODUCT' && !n.args.some(a => some(a, isList))) {
    const mark = x => (x.t === 'name' && !x.row ? { ...x, column: true } : mapChildren(x, mark));
    return { ...n, args: n.args.map(mark) };
  }
  return mapChildren(n, markLists);
}

/* References */

export const refKey = n => {
  if (n.t === 'name') return n.table || n.row || (n.column && n.table) ? `${n.table || ''}[${n.row ? '@' : ''}${n.v}]` : (n.sheet ? n.sheet + '!' : '') + n.v;
  return (n.sheet ? `${/^[\w.]+$/.test(n.sheet) ? n.sheet : `'${n.sheet}'`}!` : '') + n.a + (n.b ? ':' + n.b : '');
};
export const colOf = s => (/^[A-Z]+/.exec(s) || [''])[0];
export const rowOf = s => +(/\d+$/.exec(s) || [0])[0];
export function refShape(n) {
  if (n.t === 'name') return n.column ? '1d' : 'cell';
  if (n.t === 'array') return n.rows.length > 1 && n.rows[0].length > 1 ? '2d' : '1d';
  if (n.rows) { const [a, b] = n.a.split(':'); return a === b ? '1d' : '2d'; }
  if (!n.b) return 'cell';
  if (n.cols) return n.a === n.b ? '1d' : '2d';
  return colOf(n.a) === colOf(n.b) || rowOf(n.a) === rowOf(n.b) ? '1d' : '2d';
}
export function collectRefs(ast) {
  const out = new Map();
  (function walk(n) {
    if ((n.t === 'ref' || n.t === 'name') && !out.has(refKey(n))) out.set(refKey(n), n);
    children(n).forEach(walk);
  })(ast);
  return out;
}
export const ident = (s, lower) => {
  let r = String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '');
  if (lower) r = r.toLowerCase();
  if (!r) r = 'value';
  return /^\d/.test(r) ? '_' + r : r;
};
export function defaultName(n, lang) {
  const low = lang !== 'js';
  if (n.t === 'name') return ident(n.column && n.table && lang !== 'sql' ? `${n.table}_${n.v}` : n.v, low);
  if (lang === 'sql') {
    if (n.rows) return 'col_a';
    const [a, b] = [colOf(n.a), n.b ? colOf(n.b) : colOf(n.a)];
    const name = 'col_' + a.toLowerCase();
    return a === b ? name : `${name} … col_${b.toLowerCase()}`;
  }
  const sheet = n.sheet ? ident(n.sheet, low) + '_' : '';
  const body = n.rows ? `row${n.a.replace(':', '_')}` : n.cols && n.a === n.b ? (low ? `col_${n.a}` : `col${n.a}`) : n.a + (n.b ? '_' + n.b : '');
  return sheet + (low ? body.toLowerCase() : body);
}
