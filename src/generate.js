// Code generation for JavaScript, Python and PHP. SQL lives in sql.js because it works on columns instead of values.
import { children, collectRefs, defaultName, ident, isList, refKey, refShape, some } from './parser.js';
import { HELPERS } from './helpers.js';

export const P = { ATOM: 20, POW: 16, UN: 15, MUL: 13, ADD: 12, CONCAT: 11, CMP: 9, NOT: 7, AND: 6, OR: 5, TERN: 3 };
export const COMPARE = new Set(['=', '<>', '<', '>', '<=', '>=']);

const quote = (s, extra) => "'" + s.replace(/[\\'\n\r\t]/g, c => ({ '\\': '\\\\', "'": "\\'", '\n': '\\n', '\r': '\\r', '\t': '\\t' }[c])) + "'" + (extra || '');
const phpQuote = s => (/[\n\r\t]/.test(s) ? '"' + s.replace(/[\\"$\n\r\t]/g, c => ({ '\n': '\\n', '\r': '\\r', '\t': '\\t' }[c] || '\\' + c)) + '"' : "'" + s.replace(/\\(?=\\|'|$)/g, '\\\\').replace(/'/g, "\\'") + "'");
const LANG = {
  js: { str: quote, t: 'true', f: 'false', nul: 'null', eq: '===', ne: '!==', and: '&&', or: '||' },
  py: { str: quote, t: 'True', f: 'False', nul: 'None', eq: '==', ne: '!=', and: 'and', or: 'or' },
  php: { str: phpQuote, t: 'true', f: 'false', nul: 'null', eq: '==', ne: '!=', and: '&&', or: '||' },
};
const words = s => new Set(s.split(' '));
const RESERVED = {
  js: words('await break case catch class const continue debugger default delete do else enum export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while with yield arguments eval undefined NaN Infinity Math Number String Boolean Date Array Error RegExp Object isNaN'),
  py: words('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with abs bool bytes callable chr date datetime dict enumerate filter float format int isinstance len list map max min next object print range re round set sorted str sum tuple type zip math statistics calendar timedelta random Decimal Number'),
  php: words('this'),
};

// Functions whose arguments are single values, so a range inside them means "do this for every row".
const EACH = words('IF IFS SWITCH CHOOSE NOT IFERROR IFNA ISBLANK ISNUMBER ISTEXT ISERROR ISERR ISNA ISEVEN ISODD ROUND ROUNDUP ROUNDDOWN TRUNC QUOTIENT INT ABS SIGN SQRT EXP LN LOG LOG10 POWER MOD CEILING FLOOR CEILING.MATH FLOOR.MATH PMT LEFT RIGHT MID LEN UPPER LOWER PROPER TRIM SUBSTITUTE REPLACE FIND SEARCH REPT VALUE EXACT TEXT CHAR YEAR MONTH DAY DATE EDATE EOMONTH DAYS DATEDIF WEEKDAY');
export function takesValue(name, i) {
  if (EACH.has(name)) return true;
  switch (name) {
    case 'VLOOKUP': case 'XLOOKUP': case 'MATCH': case 'RANK': case 'RANK.EQ': return i === 0;
    case 'INDEX': return i > 0;
    case 'SUMIF': case 'COUNTIF': case 'AVERAGEIF': return i === 1;
    case 'COUNTIFS': return i % 2 === 1;
    case 'SUMIFS': case 'AVERAGEIFS': case 'MAXIFS': case 'MINIFS': return i > 0 && i % 2 === 0;
    default: return false;
  }
}
// Does this expression produce a list of values (like B2:B9="North")?
export const givesList = n => isList(n) || (n.t === 'call' ? n.args.some((a, i) => takesValue(n.name, i) && givesList(a)) : n.t !== 'array' && children(n).some(givesList));

/* Dates. Cells have no type, so a reference counts as a date when the formula uses it as one or the caller says so. */
const DATE_ARGS = { YEAR: [0], MONTH: [0], DAY: [0], WEEKDAY: [0], EDATE: [0], EOMONTH: [0], DAYS: [0, 1], DATEDIF: [0, 1] };
const isDateFormat = f => /[ymd]/i.test(f) && /^(yyyy|yy|m{1,4}|d{1,4}|[-/., ])+$/i.test(f);
export function findDates(ast, declared) {
  const dates = new Set();
  const listed = new Set((declared || []).map(s => String(s).replace(/\$/g, '').toLowerCase()));
  for (const [key, n] of collectRefs(ast)) {
    const col = n.t === 'ref' && !n.rows ? key.replace(/^(.*!)?([A-Z]+)\d*(:.*)?$/, '$1$2') : key;
    if (listed.has(key.toLowerCase()) || listed.has(col.toLowerCase())) dates.add(key);
  }
  const isRef = n => n.t === 'ref' || n.t === 'name';
  const add = n => isRef(n) && !dates.has(refKey(n)) && !!dates.add(refKey(n));
  const test = n => isDate(n, dates);
  for (let changed = true; changed;) {
    changed = false;
    some(ast, n => {
      if (n.t === 'call' && DATE_ARGS[n.name]) DATE_ARGS[n.name].forEach(i => { if (n.args[i] && add(n.args[i])) changed = true; });
      if (n.t === 'call' && n.name === 'TEXT' && n.args[1] && n.args[1].t === 'str' && isDateFormat(n.args[1].v) && add(n.args[0])) changed = true;
      if (n.t === 'bin' && (COMPARE.has(n.op) || n.op === '-') && test(n.l) && add(n.r)) changed = true;
      if (n.t === 'bin' && COMPARE.has(n.op) && test(n.r) && add(n.l)) changed = true;
      if (n.t === 'bin' && n.op === '-' && test(n.r) && add(n.l)) changed = true;
      return false;
    });
  }
  return dates;
}
export function isDate(n, dates) {
  if (n.t === 'ref' || n.t === 'name') return dates.has(refKey(n));
  if (n.t === 'call') {
    if (['DATE', 'TODAY', 'NOW', 'EDATE', 'EOMONTH'].includes(n.name)) return true;
    if (['MAX', 'MIN', 'MAXIFS', 'MINIFS', 'LARGE', 'SMALL'].includes(n.name)) return !!n.args[0] && isDate(n.args[0], dates);
    if (n.name === 'IF' && n.args.length === 3) return isDate(n.args[1], dates) && isDate(n.args[2], dates);
    return false;
  }
  if (n.t === 'bin') return n.op === '+' ? isDate(n.l, dates) !== isDate(n.r, dates) : n.op === '-' && isDate(n.l, dates) && !isDate(n.r, dates);
  return false;
}

/* Text that both generators understand */

// "#,##0.00", "0%", "$0.00", "00000"
export function numberFormat(f) {
  const m = /^([$€£])?(#,##0|0+|#)(?:\.(0+))?(%)?(?:"([^"]*)")?$/.exec(f || '');
  if (!m) return null;
  return { prefix: m[1] || '', group: m[2][1] === ',', digits: /^0+$/.test(m[2]) ? m[2].length : 1, decimals: m[3] ? m[3].length : 0, suffix: (m[4] || '') + (m[5] || '') };
}
export { isDateFormat };

// Criteria such as ">=1/31/2024" compare with a date. Returns the ISO date, or null.
export function criteriaDate(text) {
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text), y, mo, d;
  if (m) [, y, mo, d] = m;
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text))) [, mo, d, y] = m;
  else return null;
  const date = new Date(Date.UTC(+y, mo - 1, +d));
  return date.getUTCMonth() === mo - 1 ? date.toISOString().slice(0, 10) : null;
}
export const US_DATE_NOTE = 'Dates in criteria text such as ">=1/31/2024" are read as month/day/year.';

export function generate(ast, opts) {
  const lang = opts.lang, L = LANG[lang], js = lang === 'js', py = lang === 'py', php = lang === 'php';
  const pick = (a, b, c) => (js ? a : py ? b : c);
  const need = [], imports = new Set(), warns = new Set(), unsupported = new Set(), inputs = [];
  const dates = findDates(ast, opts.dates);

  /* ----- building blocks ----- */
  const A = (c, p = P.ATOM, extra) => ({ c, p, ...extra });
  const S = (c, p = P.ATOM) => A(c, p, { s: true }); // text
  const N = (c, p = P.ATOM) => A(c, p, { n: true }); // number
  const I = (c, p = P.ATOM) => A(c, p, { n: true, i: true }); // whole number
  const B = (c, p = P.ATOM) => A(c, p, { b: true }); // TRUE/FALSE
  const D = (c, p = P.ATOM) => A(c, p, { d: true }); // date
  const w = (x, p) => (x.p < p ? `(${x.c})` : x.c);
  const imp = m => imports.add(m);
  const use = h => {
    if (need.includes(h)) return h;
    HELPERS[lang][h][0].forEach(use);
    if (!need.includes(h)) need.push(h);
    return h;
  };
  const code = x => (typeof x === 'string' ? x : x.c);
  const call = (name, ...xs) => `${name}(${xs.filter(x => x !== undefined).map(code).join(', ')})`;
  const help = (name, ...xs) => call(use(name), ...xs);
  const bool = v => B(v ? L.t : L.f);
  const thunk = x => pick(`() => ${/^\{/.test(x.c) ? `(${x.c})` : x.c}`, `lambda: ${x.c}`, `fn() => ${x.c}`);
  const isSimple = n => ['num', 'str', 'bool', 'empty'].includes(n.t);

  const text = x => (x.s ? x : S(help(pick('toText', 'to_text', 'to_text'), x)));
  const num = x => (x.s ? N(help(pick('toNumber', 'to_number', 'to_number'), x)) : x.d ? N(help(pick('toSerial', 'to_serial', 'to_serial'), x)) : x);
  const int = x => (x.i || js ? x : py ? I(`int(${x.c})`) : I(`(int) ${w(x, P.UN)}`, P.UN));
  const truth = x => (x.b ? x : B(pick(`Boolean(${x.c})`, `bool(${x.c})`, `(bool) ${w(x, P.UN)}`), php ? P.UN : P.ATOM));
  const minus1 = x => {
    if (/^\d+$/.test(x.c)) return I(String(+x.c - 1));
    if (x.p === P.ADD && / \+ 1$/.test(x.c)) return A(x.c.slice(0, -4), P.ADD, { n: true, i: x.i });
    return A(`${w(x, P.ADD)} - 1`, P.ADD, { n: true, i: x.i });
  };
  const ternary = (c, a, b) => {
    const same = { s: a.s && b.s, n: a.n && b.n, i: a.i && b.i, b: a.b && b.b, d: a.d && b.d };
    if (py) return A(`${w(a, P.TERN + 1)} if ${w(c, P.TERN + 1)} else ${w(b, P.TERN)}`, P.TERN, same);
    const inner = php ? P.TERN + 1 : P.TERN;
    return A(`${w(c, P.TERN + 1)} ? ${w(a, inner)} : ${w(b, inner)}`, P.TERN, same);
  };

  /* ----- references ----- */
  const taken = new Map();
  let locals = null; // inside a per-row expression: Map(refKey -> code of the current value)
  function refName(n) {
    const key = refKey(n);
    let input = inputs.find(x => x.ref === key);
    if (!input) {
      const custom = String((opts.names || {})[key] || '').trim();
      let name = custom ? ident(custom) : defaultName(n, lang);
      const clash = x => RESERVED[lang].has(x) || (!php && HELPERS[lang][x]);
      while (clash(name)) name += '_';
      for (let i = 2, base = name; taken.has(name); i++) name = base + '_' + i;
      taken.set(name, key);
      input = { ref: key, name, kind: { cell: 'cell', '1d': 'list', '2d': 'table' }[refShape(n)] };
      inputs.push(input);
    }
    return (php ? '$' : '') + input.name;
  }
  const is2d = n => (n.t === 'ref' && refShape(n) === '2d') || (n.t === 'array' && n.rows.length > 1 && n.rows[0].length > 1);
  const flatList = n => {
    const x = listCode(n);
    if (!is2d(n)) return x;
    return pick(`${x}.flat()`, `[v for row in ${x} for v in row]`, `array_merge(...${x})`);
  };

  // A list-valued expression: a range as it is, or one value per row, e.g. B2_B9.map(v => v === 'North')
  function listCode(n) {
    if (isList(n)) {
      const outer = locals;
      locals = null;
      const list = gen(n).c;
      locals = outer;
      return list;
    }
    const bases = new Map();
    (function walk(x) {
      if (isList(x)) bases.set(x.t === 'array' ? JSON.stringify(x) : refKey(x), x);
      else if (x.t === 'call') x.args.forEach((a, i) => takesValue(x.name, i) && walk(a));
      else children(x).forEach(walk);
    })(n);
    const list = [...bases];
    if (list.some(([, x]) => is2d(x))) { unsupported.add('array math on several columns'); return gen(list[0][1]).c; }
    const outer = locals, first = gen(list[0][1]).c;
    locals = new Map();
    const v = php ? '$v' : 'v', i = php ? '$i' : 'i', single = list.length === 1;
    for (const [key, x] of list) {
      const keep = locals; locals = null;
      const base = gen(x).c; locals = keep;
      locals.set(key, { c: single ? v : `${base}[${i}]`, d: isDate(x, dates) });
    }
    const body = gen(n);
    locals = outer;
    if (single) return pick(`${first}.map(v => ${body.c})`, `[${body.c} for v in ${first}]`, `array_map(fn($v) => ${body.c}, ${first})`);
    return pick(`${first}.map((_, i) => ${body.c})`, `[${body.c} for i in range(len(${first}))]`, `array_map(fn($i) => ${body.c}, array_keys(${first}))`);
  }

  /* ----- operators ----- */
  function concat(xs) {
    const parts = xs.map(text);
    if (php) return S(parts.map(x => w(x, P.CONCAT + 2)).join(' . '), P.CONCAT);
    return S(parts.map((x, i) => w(x, i ? P.ADD + 1 : P.ADD)).join(' + '), P.ADD);
  }
  const isBlankText = n => n.t === 'str' && n.v === '';
  function blankTest(x, equal) {
    if (x.s) return B(`${w(x, P.CMP + 1)} ${equal ? L.eq : L.ne} ''`, P.CMP);
    if (py) return B(`${w(x, P.CMP + 1)} ${equal ? 'in' : 'not in'} (None, '')`, P.CMP);
    return B(`(${w(x, P.CMP + 1)} ?? '') ${equal ? '===' : '!=='} ''`, P.CMP);
  }
  function equals(x, y, equal = true) {
    if (x.d && y.d) {
      if (js) return B(`Number(${x.c}) ${equal ? '===' : '!=='} Number(${y.c})`, P.CMP);
      if (py) return B(`${num(x).c} ${equal ? '==' : '!='} ${num(y).c}`, P.CMP);
    }
    const typed = z => z.n || z.b || z.d || (z.lit !== undefined && !/\p{L}/u.test(z.lit));
    if (opts.ignoreCase ? !(typed(x) && typed(y)) && (php || (!typed(x) && !typed(y))) : !typed(x) && !typed(y)) {
      if (opts.ignoreCase) {
        const c = help(pick('sameValue', 'same_value', 'same_value'), x, y);
        return equal ? B(c) : B(pick(`!${c}`, `not ${c}`, `!${c}`), py ? P.NOT : P.UN);
      }
      if (x.s || y.s) warns.add('Excel ignores case when it compares text ("North" = "north"), the generated comparison does not. Turn on ignoreCase if your data mixes cases.');
    }
    return B(`${w(x, P.CMP + 1)} ${equal ? L.eq : L.ne} ${w(y, P.CMP + 1)}`, P.CMP);
  }
  function compare(op, l, r) {
    if (op === '=' || op === '<>') {
      if (isBlankText(r)) return blankTest(gen(l), op === '=');
      if (isBlankText(l)) return blankTest(gen(r), op === '=');
      return equals(gen(l), gen(r), op === '=');
    }
    let x = gen(l), y = gen(r);
    if (x.d !== y.d || (py && x.d)) { x = num(x); y = num(y); }
    return B(`${w(x, P.CMP + 1)} ${op} ${w(y, P.CMP + 1)}`, P.CMP);
  }
  function math(op, x, y) {
    if ((op === '+' || op === '-') && (x.d || y.d)) {
      if (x.d && y.d && op === '-') return N(`${num(x).c} - ${num(y).c}`, P.ADD);
      if (x.d !== y.d && (x.d || op === '+')) {
        const [date, days] = x.d ? [x, num(y)] : [y, num(x)];
        const amount = op === '-' ? neg(days) : days;
        if (py) { imp('from datetime import timedelta'); return D(`${w(date, P.ADD)} ${op} timedelta(days=${days.c})`, P.ADD); }
        return D(help(pick('addDays', '', 'add_days'), date, amount));
      }
    }
    x = num(x); y = num(y);
    if (op === '^') return N(`${w(x, P.POW + 1)} ** ${w(y, P.POW)}`, P.POW);
    const p = op === '+' || op === '-' ? P.ADD : P.MUL;
    return A(`${w(x, p)} ${op} ${w(y, p + 1)}`, p, { n: true, i: op !== '/' && x.i && y.i });
  }
  // JavaScript rejects -x ** 2, so powers are always parenthesized too
  const neg = x => A(`-${x.c.startsWith('-') || x.p < P.UN || x.p === P.POW ? `(${x.c})` : x.c}`, P.UN, { n: true, i: x.i });

  /* ----- lists and aggregates ----- */
  const all = n => n.map(x => (givesList(x) ? listCode(x) : gen(x).c)).join(', ');
  const plain = n => n.every(x => !givesList(x) && x.t !== 'ref' && x.t !== 'name');
  const numbers = n => `${use('numbers')}(${all(n)})`;
  const agg = (jsName, pyCode, phpCode) => n => {
    if (js) return N(`${use(jsName)}(${all(n)})`);
    return N(py ? pyCode(n) : phpCode(n));
  };
  function minmax(fn, n) {
    const isD = n.some(x => isDate(x, dates));
    const R = isD ? D : N;
    if (!n.some(givesList) && !n.some(x => x.t === 'name') && !isD) {
      const xs = n.map(x => num(gen(x)));
      return xs.length === 1 ? xs[0] : N(call(js ? 'Math.' + fn : fn, ...xs));
    }
    if (js) return R(`${use(fn)}(${all(n)})`);
    return R(py ? `${fn}(${numbers(n)}, default=0)` : `${fn}(${numbers(n)} ?: [0])`);
  }
  function logical(op, n) {
    const xs = n.map(x => {
      if (!givesList(x)) return truth(gen(x));
      const and = op === 'and', l = flatList(x);
      if (js) return B(isList(x) ? `${l}.${and ? "every(v => v == null || typeof v === 'string' || v)" : "some(v => typeof v !== 'string' && v)"}` : `${l}.${and ? 'every' : 'some'}(Boolean)`);
      if (py) return B(isList(x) ? `${and ? 'all' : 'any'}(v for v in ${l} if isinstance(v, (bool, int, float)))` : `${and ? 'all' : 'any'}(${l})`);
      const values = isList(x) ? `array_filter(${l}, fn($v) => $v !== null && !is_string($v))` : l;
      return B(`${and ? '!' : ''}in_array(${and ? 'false' : 'true'}, array_map('boolval', ${values}), true)`, and ? P.UN : P.ATOM);
    });
    if (xs.length === 1) return xs[0];
    const p = op === 'and' ? P.AND : P.OR;
    return B(xs.map(x => w(x, p + 1)).join(` ${L[op]} `), p);
  }

  /* ----- text ----- */
  // SEARCH/FIND inside ISNUMBER or ISERROR is a "contains" test
  function contains(n) {
    if (n.t !== 'call' || (n.name !== 'SEARCH' && n.name !== 'FIND') || n.args.length !== 2) return null;
    const any = n.name === 'SEARCH';
    if (any && (n.args[0].t !== 'str' || /[*?~]/.test(n.args[0].v))) return null;
    if (n.args.some(givesList) && !locals) return null;
    const hay = text(gen(n.args[1])), needle = any ? S(L.str(n.args[0].v.toLowerCase())) : text(gen(n.args[0]));
    const h = any ? pick(`${w(hay, P.ATOM)}.toLowerCase()`, `${w(hay, P.ATOM)}.lower()`, hay.c) : w(hay, P.ATOM);
    if (js) return B(`${h}.includes(${needle.c})`);
    if (py) return B(`${w(needle, P.CMP + 1)} in ${h}`, P.CMP);
    return B(`${any ? 'mb_stripos' : 'mb_strpos'}(${hay.c}, ${needle.c}) !== false`, P.CMP);
  }
  const not = x => (py ? B(`not ${w(x, P.NOT)}`, P.NOT) : B(`!${w(x, P.UN)}`, P.UN));
  const slice = (x, from, to) => S(`${w(x, P.ATOM)}${js ? `.slice(${from}${to === undefined ? '' : `, ${to}`})` : `[${from === '0' ? '' : from}:${to === undefined ? '' : to}]`}`);
  const isInt = x => /^\d+$/.test(x.c);
  const position = (a, any) => {
    const [needle, hay] = [text(a[0]), text(a[1])];
    return I(help(any ? 'search' : 'find', needle, hay, a[2] && a[2].c !== '' ? a[2] : undefined));
  };

  /* ----- dates ----- */
  const PHP_DATE = { yyyy: 'Y', yy: 'y', mmmm: 'F', mmm: 'M', mm: 'm', m: 'n', dddd: 'l', ddd: 'D', dd: 'd', d: 'j' };
  const datePart = (x, jsCode, pyCode, phpCode) => (js ? I(`${w(x, P.ATOM)}${jsCode}`) : py ? I(`${w(x, P.ATOM)}.${pyCode}`) : I(`(int) ${w(x, P.ATOM)}->format('${phpCode}')`, P.UN));
  const phpDate = args => D(`(new \\DateTime())->setDate(${args.map(code).join(', ')})->setTime(0, 0)`);
  function makeDate(y, m, d) {
    if (js) return D(`new Date(${y.c}, ${minus1(m).c}, ${d.c})`);
    if (php) return phpDate([int(y), int(m), int(d)]);
    const [ys, ms, ds] = [y, m, d].map(x => (isInt(x) ? +x.c : NaN));
    if (ys > 0 && ms >= 1 && ms <= 12 && ds >= 1 && ds <= new Date(ys, ms, 0).getDate()) { imp('from datetime import date'); return D(`date(${ys}, ${ms}, ${ds})`); }
    return D(help('make_date', y, m, d));
  }

  /* ----- criteria (SUMIF and friends) ----- */
  function criteria(n) {
    if (n.t === 'str') {
      const [, op, value] = /^(<=|>=|<>|<|>|=)?([^]*)$/.exec(n.v), iso = criteriaDate(value.trim());
      if (iso) {
        if (value.includes('/')) warns.add(US_DATE_NOTE);
        const [y, m, d] = iso.split('-').map(Number);
        return concat([S(L.str(op || '=')), makeDate(I(String(y)), I(String(m)), I(String(d)))]);
      }
    }
    return gen(n);
  }
  function conditional(names, n, from) {
    const args = n.map((x, i) => ((i - from) % 2 === 1 ? criteria(x).c : flatList(x)));
    return names.startsWith('count') ? I(help(names, ...args)) : A(help(names, ...args), P.ATOM, isDate(n[0], dates) ? { d: true } : { n: true });
  }
  const snake = s => (js ? s : s.replace(/[A-Z]/g, c => '_' + c.toLowerCase()));
  function lookupFlag(x) {
    if (!x) return undefined;
    if (/^(0|false|False)?$/.test(x.c)) return bool(false);
    return /^(1|true|True)$/.test(x.c) ? bool(true) : truth(x);
  }
  const arg = (a, i) => (a[i] && a[i].c !== '' ? a[i] : undefined);
  const fallback = n => (n === undefined ? S("''") : n.t === 'empty' ? I('0') : isSimple(n) ? gen(n) : A(thunk(gen(n))));
  const rounder = (jsName, pyName) => a => {
    const d = arg(a, 1);
    return A(help(pick(jsName, pyName, pyName), num(a[0]), d && d.c !== '0' ? d : undefined), P.ATOM, { n: true, i: !d && !php });
  };
  const fn1 = (jsName, pyName, phpName, whole) => a => {
    if (py && pyName.startsWith('math.')) imp('math');
    return (whole ? I : N)(call(pick(jsName, pyName, phpName), num(a[0])));
  };
  const stepped = (kind, abs) => a => {
    const step = arg(a, 1);
    if (!step || step.c === '1') { if (py) imp('math'); return I(call(js ? `Math.${kind}` : py ? `math.${kind}` : kind, num(a[0]))); }
    const s = abs ? (isInt(step) ? step : N(call(pick('Math.abs', 'abs', 'abs'), step))) : step;
    return N(help(kind === 'ceil' ? 'ceiling' : php ? 'floor_to' : 'floor', num(a[0]), s));
  };
  const errorTest = (jsName, a) => B(`${use(snake(jsName))}(${thunk(a[0])})`);

  const F = {
    SUM(a, n) {
      if (plain(n)) return a.map(num).reduce((x, y) => math('+', x, y));
      return agg('sum', m => `sum(${numbers(m)})`, m => `array_sum(${numbers(m)})`)(n);
    },
    PRODUCT(a, n) {
      if (plain(n)) return a.map(num).reduce((x, y) => math('*', x, y));
      return agg('product', m => (imp('math'), `math.prod(${numbers(m)})`), m => `array_product(${numbers(m)})`)(n);
    },
    MIN: (a, n) => minmax('min', n),
    MAX: (a, n) => minmax('max', n),
    AVERAGE: (a, n) => agg('average', m => (imp('statistics'), `statistics.mean(${numbers(m)})`), m => `${use('average')}(${all(m)})`)(n),
    MEDIAN: (a, n) => agg('median', m => (imp('statistics'), `statistics.median(${numbers(m)})`), m => `${use('median')}(${all(m)})`)(n),
    COUNT: (a, n) => I(pick(`${numbers(n)}.length`, `len(${numbers(n)})`, `count(${numbers(n)})`)),
    COUNTA: (a, n) => { const l = `${use('filled')}(${all(n)})`; return I(pick(`${l}.length`, `len(${l})`, `count(${l})`)); },
    COUNTBLANK(a, n) {
      if (js) return I(`${use('countBlank')}(${all(n)})`);
      return I(py ? `sum(v in (None, '') for v in ${use('flat')}(${all(n)}))` : `count(array_filter(${use('flat')}(${all(n)}), fn($v) => $v === null || $v === ''))`);
    },
    'VAR.S': (a, n) => spread(n, 'variance', true, false),
    'VAR.P': (a, n) => spread(n, 'pvariance', false, false),
    'STDEV.S': (a, n) => spread(n, 'stdev', true, true),
    'STDEV.P': (a, n) => spread(n, 'pstdev', false, true),
    LARGE: (a, n) => nth(n, a, 'large'),
    SMALL: (a, n) => nth(n, a, 'small'),
    RANK(a, n) {
      const up = n[2] && !(n[2].t === 'num' && n[2].v === 0) && n[2].t !== 'empty', l = `${use('numbers')}(${listCode(n[1])})`;
      const v = php ? '$value' : 'value', test = `${v} ${up ? '<' : '>'} ${w(a[0], P.CMP + 1)}`;
      return I(pick(`${l}.filter(value => ${test}).length + 1`, `sum(${test} for value in ${l}) + 1`, `count(array_filter(${l}, fn($value) => ${test})) + 1`), P.ADD);
    },
    ROUND: a => rounder('round', 'excel_round')(a),
    ROUNDUP: a => rounder('roundUp', 'round_up')(a),
    ROUNDDOWN: a => rounder('roundDown', 'round_down')(a),
    TRUNC: a => (arg(a, 1) ? F.ROUNDDOWN(a) : php ? I(`(int) ${w(num(a[0]), P.UN)}`, P.UN) : fn1('Math.trunc', 'math.trunc', '', true)(a)),
    QUOTIENT: a => F.TRUNC([math('/', a[0], a[1])]),
    INT: fn1('Math.floor', 'math.floor', 'floor', true),
    ABS: fn1('Math.abs', 'abs', 'abs'),
    SIGN: a => (py ? I(`(${num(a[0]).c} > 0) - (${num(a[0]).c} < 0)`, P.ADD) : php ? I(`${w(num(a[0]), P.CMP + 1)} <=> 0`, P.CMP) : I(call('Math.sign', num(a[0])))),
    SQRT: fn1('Math.sqrt', 'math.sqrt', 'sqrt'),
    EXP: fn1('Math.exp', 'math.exp', 'exp'),
    LN: fn1('Math.log', 'math.log', 'log'),
    LOG10: fn1('Math.log10', 'math.log10', 'log10'),
    LOG(a) {
      const base = arg(a, 1);
      if (!base || base.c === '10') return F.LOG10(a);
      if (base.c === '2' && !php) return fn1('Math.log2', 'math.log2', '')(a);
      if (js) return N(`Math.log(${num(a[0]).c}) / Math.log(${base.c})`, P.MUL);
      if (py) imp('math');
      return N(call(py ? 'math.log' : 'log', num(a[0]), base));
    },
    POWER: a => math('^', a[0], a[1]),
    PI: () => (py && imp('math'), N(pick('Math.PI', 'math.pi', 'M_PI'))),
    MOD(a) {
      const [x, y] = [num(a[0]), num(a[1])];
      return py ? A(`${w(x, P.MUL)} % ${w(y, P.MUL + 1)}`, P.MUL, { n: true, i: x.i && y.i }) : A(help(js ? 'mod' : 'excel_mod', x, y), P.ATOM, { n: true, i: x.i && y.i && js });
    },
    CEILING: stepped('ceil'),
    FLOOR: stepped('floor'),
    'CEILING.MATH': stepped('ceil', true),
    'FLOOR.MATH': stepped('floor', true),
    PMT(a) {
      if (a.length < 3) return null;
      const future = arg(a, 3), atStart = arg(a, 4), zero = I('0');
      return N(help('pmt', num(a[0]), num(a[1]), arg(a, 2) ? num(a[2]) : zero, future ? num(future) : atStart && zero, atStart));
    },
    ISEVEN: a => parity(a[0], '==='),
    ISODD: a => parity(a[0], '!=='),
    RAND: () => (py && imp('random'), N(pick('Math.random()', 'random.random()', 'mt_rand() / mt_getrandmax()'), php ? P.MUL : P.ATOM)),
    RANDBETWEEN(a) {
      const [lo, hi] = a.map(num);
      if (js) return I(`Math.floor(Math.random() * (${w(hi, P.ADD)} - ${w(lo, P.ADD + 1)} + 1)) + ${w(lo, P.ADD + 1)}`, P.ADD);
      if (py) imp('random');
      return I(call(py ? 'random.randint' : 'random_int', int(lo), int(hi)));
    },

    IF(a, n) {
      const value = i => (n[i].t === 'empty' ? I('0') : a[i]);
      return ternary(a[0], a.length > 1 ? value(1) : bool(true), a.length > 2 ? value(2) : bool(false));
    },
    IFS(a, n) {
      let out = A(L.nul);
      for (let i = a.length - 2; i >= 0; i -= 2) out = n[i].t === 'bool' && n[i].v ? a[i + 1] : ternary(a[i], a[i + 1], out);
      return out;
    },
    SWITCH(a, n) {
      const rest = a.slice(1), odd = rest.length % 2 === 1;
      let out = odd ? rest[rest.length - 1] : A(L.nul);
      for (let i = rest.length - (odd ? 3 : 2); i >= 0; i -= 2) out = ternary(n[0].t === 'bool' && n[0].v ? truth(rest[i]) : equals(a[0], rest[i]), rest[i + 1], out);
      return out;
    },
    CHOOSE(a, n) {
      if (n[0].t === 'num') return a[Math.trunc(n[0].v)] || null;
      const same = k => a.slice(1).every(x => x[k]);
      return A(`[${a.slice(1).map(code).join(', ')}][${int(minus1(num(a[0]))).c}]`, P.ATOM, { s: same('s'), n: same('n') });
    },
    AND: (a, n) => logical('and', n),
    OR: (a, n) => logical('or', n),
    NOT: a => not(a[0]),
    XOR(a) {
      const xs = a.map(truth);
      if (php) return xs.reduce((x, y) => B(`${w(x, P.CMP + 1)} !== ${w(y, P.CMP + 1)}`, P.CMP));
      return xs.reduce((x, y) => B(`${w(x, P.CMP + 1)} ${js ? '!==' : '!='} ${w(y, P.CMP + 1)}`, P.CMP));
    },
    TRUE: () => bool(true),
    FALSE: () => bool(false),
    IFERROR: (a, n) => A(`${use(snake('ifError'))}(${thunk(a[0])}, ${fallback(n[1]).c})`),
    IFNA: (a, n) => A(`${use(js ? 'ifNA' : 'if_na')}(${thunk(a[0])}, ${fallback(n[1]).c})`),
    ISERROR(a, n) { const c = contains(n[0]); return c ? not(c) : errorTest('isError', a); },
    ISNA: a => B(`${use(js ? 'isNA' : 'is_na')}(${thunk(a[0])})`),
    ISBLANK: a => blankTest(a[0], true),
    ISNUMBER(a, n) {
      const c = contains(n[0]);
      if (c) return c;
      if (a[0].n || a[0].d) return not(errorTest('isError', a));
      return typeTest(a, n, `typeof ${w(a[0], P.UN)} === 'number'`, x => `isinstance(${x}, (int, float)) and not isinstance(${x}, bool)`, x => `is_int(${x}) || is_float(${x})`);
    },
    ISTEXT: (a, n) => typeTest(a, n, `typeof ${w(a[0], P.UN)} === 'string'`, x => `isinstance(${x}, str)`, x => `is_string(${x})`),

    CONCATENATE: a => concat(a),
    CONCAT: (a, n) => (n.some(givesList) ? joinText(S("''"), n, false) : concat(a)),
    TEXTJOIN: (a, n) => joinText(text(a[0]), n.slice(2), !(n[1].t === 'bool' && !n[1].v) && !(n[1].t === 'num' && !n[1].v) && n[1].t !== 'empty'),
    LEFT(a) {
      const k = int(arg(a, 1) || I('1')), x = text(a[0]);
      return php ? S(`mb_substr(${x.c}, 0, ${k.c})`) : slice(x, '0', k.c);
    },
    RIGHT(a) {
      const k = arg(a, 1) || I('1'), x = text(a[0]);
      if (!isInt(k) || k.c === '0') return S(help('right', x, php ? int(k) : k));
      return php ? S(`mb_substr(${x.c}, -${k.c})`) : slice(x, '-' + k.c);
    },
    MID(a) {
      const x = text(a[0]), from = int(minus1(num(a[1]))), size = int(num(a[2]));
      if (php) return S(`mb_substr(${x.c}, ${from.c}, ${size.c})`);
      if (isInt(from) && isInt(size)) return slice(x, from.c, String(+from.c + +size.c));
      return slice(slice(x, from.c), '0', size.c);
    },
    LEN: a => { const x = text(a[0]); return I(pick(`${w(x, P.ATOM)}.length`, `len(${x.c})`, `mb_strlen(${x.c})`)); },
    UPPER: a => { const x = text(a[0]); return S(pick(`${w(x, P.ATOM)}.toUpperCase()`, `${w(x, P.ATOM)}.upper()`, `mb_strtoupper(${x.c})`)); },
    LOWER: a => { const x = text(a[0]); return S(pick(`${w(x, P.ATOM)}.toLowerCase()`, `${w(x, P.ATOM)}.lower()`, `mb_strtolower(${x.c})`)); },
    PROPER: a => (py ? S(`${w(text(a[0]), P.ATOM)}.title()`) : S(help('proper', text(a[0])))),
    TRIM: a => S(help(php ? 'excel_trim' : 'trim', text(a[0]))),
    SUBSTITUTE(a) {
      const [x, from, to] = a.slice(0, 3).map(text), k = arg(a, 3);
      if (k) return S(help(js ? 'substituteNth' : 'substitute_nth', x, from, to, int(k)));
      if (php) return S(`str_replace(${from.c}, ${to.c}, ${x.c})`);
      // a replacement containing $ is special to JavaScript, so pass anything that may hold one as a function
      if (js) return S(`${w(x, P.ATOM)}.replaceAll(${from.c}, ${a[2].lit !== undefined && !a[2].lit.includes('$') ? to.c : `() => ${to.c}`})`);
      return S(`${w(x, P.ATOM)}.replace(${from.c}, ${to.c})`);
    },
    REPLACE(a) {
      const x = text(a[0]), from = int(minus1(num(a[1]))), size = int(num(a[2]));
      const end = isInt(from) && isInt(size) ? I(String(+from.c + +size.c)) : I(`${w(from, P.ADD)} + ${w(size, P.ADD + 1)}`, P.ADD);
      if (php) return concat([S(`mb_substr(${x.c}, 0, ${from.c})`), a[3], S(`mb_substr(${x.c}, ${end.c})`)]);
      return concat([slice(x, '0', from.c), a[3], slice(x, end.c)]);
    },
    FIND: a => position(a, false),
    SEARCH: a => position(a, true),
    REPT(a) {
      const x = text(a[0]), k = int(num(a[1]));
      return js ? S(`${w(x, P.ATOM)}.repeat(${k.c})`) : py ? S(`${w(x, P.MUL)} * ${w(k, P.MUL + 1)}`, P.MUL) : S(`str_repeat(${x.c}, ${k.c})`);
    },
    VALUE: a => N(help(js ? 'toNumber' : 'to_number', a[0])),
    EXACT: a => { const [x, y] = [text(a[0]), text(a[1])]; return B(`${w(x, P.CMP + 1)} ${py ? '==' : '==='} ${w(y, P.CMP + 1)}`, P.CMP); },
    CHAR(a, n) {
      if (n[0].t === 'num' && n[0].v > 0 && n[0].v < 128) { const c = String.fromCharCode(n[0].v); return A(L.str(c), P.ATOM, { s: true, lit: c }); }
      return S(call(pick('String.fromCharCode', 'chr', 'mb_chr'), int(a[0])));
    },
    TEXT(a, n) {
      const f = n[1] && n[1].t === 'str' ? n[1].v : null, nf = numberFormat(f);
      if (nf) {
        const x = num(a[0]), { decimals, group, prefix, suffix, digits } = nf;
        if (js) {
          const o = [group && 'group: true', prefix && `prefix: ${L.str(prefix)}`, suffix && `suffix: ${L.str(suffix)}`, digits > 1 && `digits: ${digits}`].filter(Boolean);
          return S(help('formatNumber', x, String(decimals), o.length ? `{ ${o.join(', ')} }` : undefined));
        }
        if (py) return S(help('format_number', x, String(decimals), ...[group && 'group=True', prefix && `prefix=${L.str(prefix)}`, suffix && `suffix=${L.str(suffix)}`, digits > 1 && `digits=${digits}`].filter(Boolean)));
        const o = [group ? 'true' : 'false', L.str(prefix), L.str(suffix), String(digits)], def = ['false', "''", "''", '1'];
        while (o.length && o[o.length - 1] === def[o.length - 1]) o.pop();
        return S(help('format_number', x, String(decimals), ...o));
      }
      if (f && isDateFormat(f)) {
        const lower = f.toLowerCase();
        if (php) return S(`${w(a[0], P.ATOM)}->format(${L.str(lower.replace(/yyyy|yy|m{1,4}|d{1,4}/g, p => PHP_DATE[p]))})`);
        return S(help(js ? 'formatDate' : 'format_date', a[0], L.str(lower)));
      }
      warns.add('TEXT() understands number formats like "0.00", "#,##0", "0%", "$#,##0.00" and date formats like "yyyy-mm-dd". Other formats are not translated.');
      return null;
    },

    TODAY: () => (py && imp('from datetime import date'), D(pick('new Date(new Date().setHours(0, 0, 0, 0))', 'date.today()', "new \\DateTime('today')"), php ? P.UN : P.ATOM)),
    NOW: () => (py && imp('from datetime import datetime'), D(pick('new Date()', 'datetime.now()', 'new \\DateTime()'), php ? P.UN : P.ATOM)),
    YEAR: a => datePart(a[0], '.getFullYear()', 'year', 'Y'),
    MONTH: a => (js ? I(`${w(a[0], P.ATOM)}.getMonth() + 1`, P.ADD) : datePart(a[0], '', 'month', 'n')),
    DAY: a => datePart(a[0], '.getDate()', 'day', 'j'),
    DATE: a => makeDate(...a.map(num)),
    EDATE: a => D(help(js ? 'addMonths' : 'add_months', a[0], int(num(a[1])))),
    EOMONTH(a) {
      const k = num(a[1]), step = (x, by) => (x.c === '0' ? by : math('+', by, x));
      const next = math('+', F.MONTH(a), I('1'));
      return makeDate(F.YEAR(a), js ? I(`${w(a[0], P.ATOM)}.getMonth()${k.c === '0' ? '' : ` + ${w(k, P.ADD + 1)}`} + 1 + 1`, P.ADD) : step(k, next), I('0'));
    },
    DAYS: a => math('-', a[0], a[1]),
    DATEDIF(a, n) {
      const unit = n[2] && n[2].t === 'str' ? n[2].v.toLowerCase() : '';
      if (unit === 'd') return math('-', a[1], a[0]);
      const months = I(help(js ? 'monthsBetween' : 'months_between', a[0], a[1]));
      if (unit === 'm') return months;
      if (unit === 'ym') return I(`${months.c} % 12`, P.MUL);
      return unit === 'y' ? I(pick(`Math.floor(${months.c} / 12)`, `${months.c} // 12`, `intdiv(${months.c}, 12)`), py ? P.MUL : P.ATOM) : null;
    },
    WEEKDAY(a, n) {
      const type = !n[1] ? 1 : n[1].t === 'num' ? n[1].v : 0, x = w(a[0], P.ATOM);
      if (type === 1) return js ? I(`${x}.getDay() + 1`, P.ADD) : py ? I(`${x}.isoweekday() % 7 + 1`, P.ADD) : I(`(int) ${x}->format('w') + 1`, P.ADD);
      if (type === 2) return js ? I(`(${x}.getDay() + 6) % 7 + 1`, P.ADD) : py ? I(`${x}.isoweekday()`) : I(`(int) ${x}->format('N')`, P.UN);
      return type === 3 ? (js ? I(`(${x}.getDay() + 6) % 7`, P.MUL) : py ? I(`${x}.weekday()`) : I(`(int) ${x}->format('N') - 1`, P.ADD)) : null;
    },

    SUMIF: (a, n) => conditional(snake('sumIf'), n, 0),
    COUNTIF: (a, n) => conditional(snake('countIf'), n, 0),
    AVERAGEIF: (a, n) => conditional(snake('averageIf'), n, 0),
    COUNTIFS: (a, n) => conditional(snake('countIfs'), n, 0),
    SUMIFS: (a, n) => conditional(snake('sumIfs'), n, 1),
    AVERAGEIFS: (a, n) => conditional(snake('averageIfs'), n, 1),
    MAXIFS: (a, n) => conditional(snake('maxIfs'), n, 1),
    MINIFS: (a, n) => conditional(snake('minIfs'), n, 1),
    SUMPRODUCT(a, n) {
      if (n.length === 1) return F.SUM(a, n);
      return N(help(snake('sumProduct'), ...n.map(x => (givesList(x) ? listCode(x) : gen(x).c))));
    },
    VLOOKUP: (a, n) => A(help('vlookup', a[0], A(listCode(n[1])), a[2], lookupFlag(a[3]))),
    XLOOKUP(a, n) {
      if (n.slice(4).some(x => x.t !== 'empty' && !(x.t === 'num' && (x.v === 0 || x.v === 1)))) { warns.add('XLOOKUP is translated as an exact match from first to last; its match_mode and search_mode are not.'); return null; }
      if (n[4] && n[4].t === 'num' && n[4].v === 1) { warns.add('XLOOKUP is translated as an exact match from first to last; its match_mode and search_mode are not.'); return null; }
      return A(help('xlookup', a[0], A(flatList(n[1])), A(listCode(n[2])), n[3] && n[3].t !== 'empty' ? fallback(n[3]) : undefined));
    },
    MATCH(a, n) {
      const type = !n[2] ? undefined : n[2].t === 'empty' ? I('0') : a[2];
      return I(help(js ? 'matchPos' : 'match_pos', a[0], A(flatList(n[1])), type));
    },
    INDEX(a, n) {
      // one row: INDEX(A2:E2, 1, 3) and INDEX(A2:E2, 3) both count across
      const across = n[0].t === 'ref' && refShape(n[0]) === '1d' && !n[0].cols && !n[0].rows && n[0].a.replace(/\d/g, '') !== n[0].b.replace(/\d/g, '');
      const [row, col] = [arg(a, 1), arg(a, 2)];
      if (!row && !col) return null;
      const args = across ? [col || row] : [row, refShape(n[0]) === '2d' || n[0].t === 'name' ? col : undefined];
      return args[0] ? A(help(php ? 'index_of' : 'index', A(listCode(n[0])), ...args)) : null;
    },
  };
  F.STDEV = F['STDEV.S']; F.STDEVP = F['STDEV.P']; F.VAR = F['VAR.S']; F.VARP = F['VAR.P']; F['RANK.EQ'] = F.RANK; F.ISERR = F.ISERROR;

  function spread(n, pyName, sample, root) {
    if (n.length > 1) return null;
    if (py) { imp('statistics'); return N(`statistics.${pyName}(${numbers(n)})`); }
    const v = `${use('variance')}(${listCode(n[0])}${sample ? '' : ', false'})`;
    return N(root ? `${js ? 'Math.' : ''}sqrt(${v})` : v);
  }
  function nth(n, a, name) {
    const R = isDate(n[0], dates) ? D : N;
    if (py) return R(`sorted(${numbers([n[0]])}${name === 'large' ? ', reverse=True' : ''})[${int(minus1(a[1])).c}]`);
    return R(help(name, listCode(n[0]), a[1]));
  }
  function parity(x, op) {
    const v = num(x);
    if (py) return B(`int(${v.c}) % 2 ${op === '===' ? '==' : '!='} 0`, P.CMP);
    return B(`${js ? `Math.trunc(${v.c})` : `(int) ${w(v, P.UN)}`} % 2 ${op} 0`, P.CMP);
  }
  // For anything but a plain cell, the tested expression may itself fail, and Excel then says FALSE
  function typeTest(a, n, jsTest, pyTest, phpTest) {
    if (n[0].t === 'ref' || n[0].t === 'name') return B(pick(jsTest, pyTest(a[0].c), phpTest(a[0].c)), js ? P.CMP : / (and|\|\|) /.test(pyTest('') + phpTest('')) ? P.OR : P.ATOM);
    const inner = B(pick(jsTest, pyTest(a[0].c), phpTest(a[0].c)));
    return B(`${use(snake('ifError'))}(${thunk(inner)}, ${L.f})`);
  }
  function joinText(sep, n, skip) {
    const values = all(n);
    if (js) return S(`${skip ? `${use('filled')}(${values})` : `[${values}].flat(Infinity)`}.map(v => ${use('toText')}(v)).join(${sep.c})`);
    const list = `${use(skip ? 'filled' : 'flat')}(${values})`;
    if (py) return S(`${w(sep, P.ATOM)}.join(${use('to_text')}(v) for v in ${list})`);
    return S(`implode(${sep.c}, array_map(fn($v) => ${use('to_text')}($v), ${list}))`);
  }

  function gen(n) {
    if (locals && isList(n)) {
      const local = locals.get(n.t === 'array' ? JSON.stringify(n) : refKey(n));
      if (local) return A(local.c, P.ATOM, { d: local.d });
    }
    switch (n.t) {
      case 'num': return Number.isInteger(n.v) ? I(String(n.v)) : N(String(n.v));
      case 'str': return A(L.str(n.v), P.ATOM, { s: true, lit: n.v });
      case 'bool': return bool(n.v);
      case 'empty': return A('');
      case 'err': warns.add(`The error value ${n.v} is translated as ${L.nul}.`); return A(L.nul);
      case 'ref': case 'name': return A(refName(n), P.ATOM, { d: dates.has(refKey(n)) && !isList(n) });
      case 'pct': return N(`${w(num(gen(n.e)), P.MUL)} / 100`, P.MUL);
      case 'un': {
        // --x turns TRUE/FALSE or text into a number
        if (n.op === '-' && n.e.t === 'un' && n.e.op === '-') {
          const x = gen(n.e.e);
          return x.b ? I(pick(`Number(${x.c})`, `int(${x.c})`, `(int) ${w(x, P.UN)}`), php ? P.UN : P.ATOM) : num(x);
        }
        const x = gen(n.e);
        return n.op === '+' ? x : neg(num(x));
      }
      case 'array': {
        const rows = n.rows.map(r => `[${r.map(x => gen(x).c).join(', ')}]`);
        return A(rows.length === 1 ? rows[0] : n.rows[0].length === 1 ? `[${n.rows.map(r => gen(r[0]).c).join(', ')}]` : `[${rows.join(', ')}]`);
      }
      case 'bin': {
        if (n.op === '&') {
          const parts = [];
          (function flatten(x) { if (x.t === 'bin' && x.op === '&') { flatten(x.l); flatten(x.r); } else parts.push(gen(x)); })(n);
          return concat(parts);
        }
        return COMPARE.has(n.op) ? compare(n.op, n.l, n.r) : math(n.op, gen(n.l), gen(n.r));
      }
      case 'call': {
        const f = F[n.name];
        // functions that take a whole list write that argument themselves
        const args = n.args.map((x, i) => (givesList(x) && !takesValue(n.name, i) ? A('') : gen(x)));
        const res = f ? f(args, n.args) : null;
        if (res) return res;
        unsupported.add(n.name);
        const list = n.args.map((x, i) => (givesList(x) && !locals ? listCode(x) : gen(x).c));
        const name = js ? n.name.toLowerCase().replace(/\.(\w)/g, (m, c) => c.toUpperCase()) : n.name.toLowerCase().replace(/\./g, '_');
        return A(`${name}(${list.join(', ')})`);
      }
    }
    throw new Error('Unsupported expression.');
  }

  const expression = givesList(ast) ? listCode(ast) : gen(ast).c;
  if (givesList(ast)) warns.add('This formula returns one value per row, so the result is a list.');
  // A shorter form can replace a helper after it was asked for: '@' in text instead of search('@', text)
  const called = new Set();
  const keep = h => { if (!called.has(h)) { called.add(h); HELPERS[lang][h][0].forEach(keep); } };
  need.filter(h => new RegExp('\\b' + h + '\\b').test(expression)).forEach(keep);
  const helpers = need.filter(h => called.has(h));
  helpers.forEach(h => (HELPERS[lang][h][2] || []).forEach(imp));
  return { expression, inputs, helpers, imports: [...imports], warnings: [...warns], unsupported: [...unsupported] };
}

export const supported = () => [...EACH, ...words('SUM PRODUCT MIN MAX AVERAGE MEDIAN COUNT COUNTA COUNTBLANK VAR VAR.S VARP VAR.P STDEV STDEV.S STDEVP STDEV.P LARGE SMALL RANK RANK.EQ PI RAND RANDBETWEEN AND OR XOR TRUE FALSE CONCATENATE CONCAT TEXTJOIN TODAY NOW SUMIF SUMIFS COUNTIF COUNTIFS AVERAGEIF AVERAGEIFS MAXIFS MINIFS SUMPRODUCT VLOOKUP XLOOKUP MATCH INDEX LET')].sort();

export function render(g, opts) {
  const { lang } = opts, helpers = g.helpers.map(h => HELPERS[lang][h][1]);
  let fn = ident(String(opts.functionName || '').trim() || 'calculate');
  while (RESERVED[lang].has(fn) || HELPERS[lang][fn] || g.inputs.some(x => x.name === fn)) fn += '_';
  const params = g.inputs.map(x => (lang === 'php' ? '$' : '') + x.name).join(', ');
  const todo = g.unsupported.length ? `${lang === 'py' ? '#' : '//'} TODO: implement ${g.unsupported.join(', ')}\n` : '';
  const bare = opts.mode === 'expression';
  if (lang === 'py') {
    const from = new Map();
    g.imports.filter(i => i.startsWith('from ')).forEach(i => {
      const [, mod, name] = /^from (\S+) import (.+)$/.exec(i);
      if (!from.has(mod)) from.set(mod, new Set());
      name.split(/,\s*/).forEach(x => from.get(mod).add(x));
    });
    const lines = [...g.imports.filter(i => !i.startsWith('from ')).sort().map(i => `import ${i}`), ...[...from].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([m, s]) => `from ${m} import ${[...s].sort().join(', ')}`)];
    return (lines.length ? lines.join('\n') + '\n\n\n' : '') + (helpers.length ? helpers.join('\n\n\n') + '\n\n\n' : '') + todo
      + (bare ? g.expression + '\n' : `def ${fn}(${params}):\n    return ${g.expression}\n`);
  }
  const head = (lang === 'php' ? '<?php\n\n' : '') + (helpers.length ? helpers.join('\n\n') + '\n\n' : '') + todo;
  if (bare) return `${head}${g.expression};\n`;
  return head + (lang === 'php' ? `function ${fn}(${params})\n{\n    return ${g.expression};\n}\n` : `function ${fn}(${params}) {\n  return ${g.expression};\n}\n`);
}
