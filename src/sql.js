// SQL code generation. A cell is a column of the current row, a range is a column to aggregate,
// and another sheet is another table.
import { colOf, ident, isList, refKey, rowOf, some, collectRefs, children } from './parser.js';
import { COMPARE, P, US_DATE_NOTE, criteriaDate, findDates, givesList, isDate, isDateFormat, numberFormat, takesValue } from './generate.js';

const RESERVED = new Set('add all alter and any as asc between by case check column constraint create cross current_date current_timestamp cube database default delete desc describe distinct drop else end except exists false fetch for foreign from full grant group grouping having in index inner insert int integer intersect interval into is join key keys left like limit lock match natural not null of offset on or order outer over partition percent primary procedure range rank read references release rename repeat replace return right row rows schema select set show system table then to trigger true union unique update usage use user using values view when where window with write year_month'.split(' '));

export function generateSql(ast, opts) {
  const my = opts.dialect === 'mysql', pg = opts.dialect === 'postgresql', ms = opts.dialect === 'sqlserver';
  const by = (a, b, c) => (my ? a : pg ? b : c);
  const warns = new Set(), unsupported = new Set(), inputs = [];
  const dates = findDates(ast, opts.dates), names = opts.names || {};

  const A = (c, p = P.ATOM, extra) => ({ c, p, ...extra });
  const S = (c, p = P.ATOM) => A(c, p, { s: true });
  const N = (c, p = P.ATOM, extra) => A(c, p, { n: true, ...extra });
  const B = (c, p = P.ATOM) => A(c, p, { b: true });
  const D = (c, p = P.ATOM) => A(c, p, { d: true });
  const w = (x, p) => (x.p < p ? `(${x.c})` : x.c);
  const str = s => (my && /[\\\n\r\t]/.test(s)
    ? "'" + s.replace(/[\\'\n\r\t]/g, c => ({ '\\': '\\\\', "'": "''", '\n': '\\n', '\r': '\\r', '\t': '\\t' }[c])) + "'"
    : (ms && /[^\x00-\x7f]/.test(s) ? 'N' : '') + "'" + s.replace(/'/g, "''") + "'");
  const id = s => (/^[A-Za-z_]\w*$/.test(s) && !RESERVED.has(s.toLowerCase()) ? s : my ? '`' + s.replace(/`/g, '``') + '`' : ms ? '[' + s.replace(/]/g, ']]') + ']' : '"' + s.replace(/"/g, '""') + '"');

  /* ----- tables and columns ----- */
  const refs = [...collectRefs(ast).values()].filter(n => n.t !== 'array');
  // ranges in one row (B2:D2) belong to the current row, like single cells
  const inRow = n => n.t === 'ref' && !!n.b && !n.cols && !n.running && rowOf(n.a) === rowOf(n.b);
  const single = n => (n.t === 'ref' ? !n.rows && (!n.b || inRow(n)) : n.t === 'name' && !n.column);
  const own = n => (n.t === 'ref' ? n.sheet : n.table) || null;
  const column = n => n.t !== 'array' && isList(n) && !inRow(n);

  // A named range directly inside an aggregate is a column: SUM(Sales)
  const AGGREGATES = new Set(['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'COUNTBLANK', 'PRODUCT', 'MEDIAN', 'STDEV', 'STDEV.S', 'STDEV.P', 'STDEVP', 'VAR', 'VAR.S', 'VAR.P', 'VARP', 'LARGE', 'SMALL', 'SUMIF', 'COUNTIF', 'AVERAGEIF', 'SUMIFS', 'COUNTIFS', 'AVERAGEIFS', 'MAXIFS', 'MINIFS', 'RANK', 'RANK.EQ']);
  const markNames = n => {
    if (n.t === 'call') {
      const agg = AGGREGATES.has(n.name) && !(['MIN', 'MAX', 'SUM', 'PRODUCT', 'AVERAGE'].includes(n.name) && n.args.length > 1);
      return { ...n, args: n.args.map((a, i) => (agg && a.t === 'name' && !a.row && !takesValue(n.name, i) && !((n.name === 'LARGE' || n.name === 'SMALL') && i === 1) ? { ...a, column: true } : markNames(a))) };
    }
    if (n.t === 'bin') return { ...n, l: markNames(n.l), r: markNames(n.r) };
    return n.t === 'un' || n.t === 'pct' ? { ...n, e: markNames(n.e) } : n;
  };
  ast = markNames(ast);

  const rowTable = refs.filter(n => single(n) && !n.fixed).map(own).find(Boolean);
  const hasRow = some(ast, single);
  const firstTable = refs.map(own).find(Boolean);
  const tableId = s => String(s).split('.').map(id).join('.');
  const asTable = s => (names[s] ? tableId(names[s]) : id(ident(s, true)));
  const main = String(opts.table || '').trim() ? tableId(String(opts.table).trim()) : rowTable ? asTable(rowTable) : !hasRow && firstTable ? asTable(firstTable) : 'my_table';
  const mainOwner = rowTable || (!hasRow && firstTable) || null;
  const tableOf = n => { const o = own(n); return !o || o === mainOwner ? main : asTable(o); };

  // A custom name for one reference counts for its whole column, so renaming B2 also renames B2:B9
  const columnNames = new Map();
  const columnKey = (n, col) => `${own(n) || ''}|${col}`;
  for (const n of refs) {
    const custom = names[refKey(n)];
    if (!custom || n.rows) continue;
    if (n.t === 'name') columnNames.set(columnKey(n, n.v), custom.trim());
    else if (!n.b || colOf(n.a) === colOf(n.b)) columnNames.set(columnKey(n, colOf(n.a)), custom.trim());
  }
  // Two rows of the same column in one formula (A3-A2) cannot both be "the current row"
  const rows = new Map();
  refs.filter(n => n.t === 'ref' && single(n) && !n.fixed && !n.rows).forEach(n => rows.set(rowOf(n.a), (rows.get(rowOf(n.a)) || 0) + 1));
  const thisRow = [...rows].sort((a, b) => b[1] - a[1])[0]?.[0];

  function colName(n, col) {
    const key = columnKey(n, col), letter = (own(n) ? own(n) + '!' : '') + col;
    let name = columnNames.get(key) || names[letter] || names[col];
    if (!name) name = n.t === 'name' ? ident(col, true) : 'col_' + col.toLowerCase();
    let ref = letter;
    if (n.t === 'ref' && single(n) && !n.fixed && rowOf(n.a) !== thisRow) {
      warns.add('This formula reads cells from different rows. SQL has no neighboring cells: use LAG(column) or LEAD(column) OVER (ORDER BY …) for those.');
      name += '_row' + rowOf(n.a); ref += rowOf(n.a);
    }
    if (n.fixed) warns.add(`$${colOf(n.a)}$${rowOf(n.a)} is a fixed cell. Replace ${id(name)} with a value, a query parameter or a join.`);
    if (!inputs.some(x => x.ref === ref)) inputs.push({ ref, name, kind: 'column' });
    return id(name);
  }
  const columnsOf = n => {
    if (n.t === 'name') return [n.v];
    const from = colNo(colOf(n.a)), to = n.b ? colNo(colOf(n.b)) : from, out = [];
    for (let i = from; i <= to; i++) out.push(colLetters(i));
    return out;
  };

  /* ----- scopes: which table a column belongs to at this point of the query ----- */
  let scope = null; // null = the outer row; otherwise { table, alias, outer }
  let guard = 0; // inside IFERROR: an error becomes NULL
  function ref(n, col = n.t === 'name' ? n.v : colOf(n.a)) {
    const c = colName(n, col), extra = { d: dates.has(refKey(n)), cell: true };
    if (column(n) && n.t === 'ref' && !n.cols) warns.add('A range is a whole column here: add a WHERE clause if the table has rows that are not in the range.');
    if (column(n)) return A((scope && scope.outer ? scope.alias + '.' : '') + c, P.ATOM, extra);
    return A((scope && scope.outer ? main + '.' : '') + c, P.ATOM, extra);
  }
  const fail = (what, why) => { unsupported.add(what); if (why) warns.add(why); return A(`${what}(…)`); };

  let plainAggregate = false;
  // Runs `build` inside an aggregate over the table that `nodes` point to
  function aggregate(name, nodes, build) {
    const cols = [];
    nodes.forEach(n => some(n, x => { if (column(x)) cols.push(x); return false; }));
    if (cols.some(x => x.running)) return fail(name, 'A running range such as $C$2:C2 is a window function in SQL: SUM(column) OVER (ORDER BY …).');
    if (cols.some(x => x.rows)) return fail(name, 'Whole-row ranges such as 1:3 have no SQL equivalent.');
    if (scope) return fail(name, 'An aggregate inside another aggregate needs a subquery or a CTE in SQL.');
    const tables = [...new Set(cols.map(tableOf))];
    if (tables.length !== 1) return fail(name, 'This aggregate uses ranges from more than one table. Join them first.');
    const table = tables[0], outer = nodes.some(n => some(n, single));
    if (!hasRow && table === main) {
      plainAggregate = true;
      scope = { table, outer: false };
      const x = build(false); scope = null;
      return x;
    }
    const alias = table === main ? 't' : table;
    scope = { table, alias, outer };
    const x = build(true); scope = null;
    const from = `${table}${outer && table === main ? ' t' : ''}`;
    // SQL Server cannot mix columns of the outer row and of the table inside SUM(...)
    const m = ms && outer && /^(SUM|MIN|MAX|AVG|COUNT)\(([^]*)\)$/.exec(x.c);
    if (m && m[2].includes(main + '.')) return { ...x, c: `(SELECT ${m[1]}(v) FROM (SELECT ${m[2]} AS v FROM ${from}) AS x)`, p: P.ATOM };
    return { ...x, c: `(SELECT ${x.c} FROM ${from}${x.where ? ` WHERE ${x.where}` : ''})`, p: P.ATOM };
  }
  // One value from another row: VLOOKUP, XLOOKUP, INDEX/MATCH
  function lookup(name, table, build) {
    if (scope) return fail(name, 'A lookup inside an aggregate needs a JOIN in SQL.');
    const alias = table === main ? 't' : table;
    scope = { table, alias, outer: true };
    const { select, where, order, exists } = build(); scope = null;
    const from = `FROM ${table}${table === main ? ' t' : ''} WHERE ${where}`;
    if (exists) return B(`EXISTS (SELECT 1 ${from})`);
    warns.add(`If the lookup column has duplicates, SQL can return any of the matching rows, but Excel takes the ${order ? 'last' : 'first'} one. Keep that column unique, or add your row order to the ORDER BY.`);
    return A(`(SELECT ${ms ? 'TOP 1 ' : ''}${select} ${from}${order ? ` ORDER BY ${order}` : ''}${ms ? '' : ' LIMIT 1'})`);
  }

  /* ----- values and conditions ----- */
  const val = x => {
    if (!x.b) return x;
    if (x.lit !== undefined) return N(ms ? String(+x.lit) : x.lit ? 'TRUE' : 'FALSE');
    return my ? x : N(`CASE WHEN ${x.c} THEN 1 ELSE 0 END`);
  };
  const out = x => (x.b && ms ? val(x) : x); // SQL Server cannot return a condition
  const cond = x => {
    if (x.b) return x.lit !== undefined && ms ? B(x.lit ? '1 = 1' : '1 = 0', P.CMP) : x;
    if (my) return x;
    if (pg && x.cell) { warns.add(`PostgreSQL needs a boolean here. If ${x.c} holds numbers, write ${x.c} <> 0.`); return x; }
    return B(`${w(x, P.CMP + 1)} <> 0`, P.CMP);
  };
  const num = x => (x.b ? val(x) : x.s ? toNumber(x) : x);
  // "12%", "$1,000.50" and "(5)" are numbers in Excel
  const parseNumber = s => {
    const m = /^\s*(\()?\s*([-+]?)\s*\$?\s*([\d,]*\.?\d+|[\d,]+\.)\s*(%)?\s*(\))?\s*$/.exec(s);
    if (!m || !!m[1] !== !!m[5]) return null;
    const v = Number(m[3].replace(/,/g, '')) * (m[2] === '-' || m[1] ? -1 : 1);
    return m[4] ? Number((v / 100).toPrecision(15)) : v;
  };
  const toNumber = x => x.lit !== undefined && parseNumber(x.lit) !== null ? N(String(parseNumber(x.lit)), parseNumber(x.lit) < 0 ? P.MUL - 1 : P.ATOM) : N(ms ? `TRY_CAST(REPLACE(${x.c}, ',', '') AS DECIMAL(18, 6))` : `CAST(REPLACE(${x.c}, ',', '') AS DECIMAL(18, 6))`);
  const text = x => (x.b ? S(`CASE WHEN ${x.lit !== undefined ? cond(x).c : x.c} THEN 'TRUE' ELSE 'FALSE' END`) : x);
  const typeText = by('CHAR', 'TEXT', 'NVARCHAR(4000)');
  const isBlank = (x, yes = true) => B(`COALESCE(${x.s ? x.c : `CAST(${x.c} AS ${typeText})`}, '') ${yes ? '=' : '<>'} ''`, P.CMP);
  const concat = xs => {
    const parts = xs.map(x => text(x).c);
    if (parts.length === 1) parts.push("''");
    // MySQL's CONCAT returns NULL when one part is NULL; CONCAT_WS skips it, like Excel does with a blank cell
    return S(my ? (xs.every(x => x.lit !== undefined) ? `CONCAT(${parts.join(', ')})` : `CONCAT_WS('', ${parts.join(', ')})`) : `CONCAT(${parts.join(', ')})`);
  };
  // PostgreSQL wants whole numbers for days, positions and lengths, and does not convert other numbers itself
  const isInt = x => x.i || /^-?\d+$/.test(x.c);
  const int = x => (pg && !isInt(x) ? N(`CAST(${x.c} AS INT)`, P.ATOM, { i: true }) : x);
  const asText = x => (pg && x.n ? S(`CAST(${x.c} AS TEXT)`) : x);
  const whole = n => int(num(gen(n))).c;
  const literal = x => /^\d+(\.\d+)?$/.test(x.c);
  const minus1 = x => (/^\d+$/.test(x.c) ? N(String(+x.c - 1)) : x.p === P.ADD && / \+ 1$/.test(x.c) ? N(x.c.slice(0, -4), P.ADD, { i: x.i }) : N(`${w(x, P.ADD)} - 1`, P.ADD, { i: x.i }));

  function math(op, x, y) {
    if ((x.d || y.d) && (op === '+' || op === '-')) {
      if (x.d && y.d && op === '-') return N(by(`DATEDIFF(${x.c}, ${y.c})`, `${w(x, P.ADD)} - ${w(y, P.ADD + 1)}`, `DATEDIFF(DAY, ${y.c}, ${x.c})`), pg ? P.ADD : P.ATOM);
      if (x.d !== y.d && (x.d || op === '+')) {
        const [date, days] = x.d ? [x, num(y)] : [y, num(x)];
        if (my) return D(`DATE_${op === '+' ? 'ADD' : 'SUB'}(${date.c}, INTERVAL ${w(days, P.ADD)} DAY)`);
        if (ms) return D(`DATEADD(DAY, ${op === '-' ? `-${w(days, P.UN + 1)}` : days.c}, ${date.c})`);
        return D(`${w(date, P.ADD)} ${op} ${w(int(days), P.ADD + 1)}`, P.ADD);
      }
    }
    x = num(x); y = num(y);
    if (op === '^') return N(`POWER(${ms ? `CAST(${x.c} AS FLOAT)` : x.c}, ${y.c})`); // SQL Server keeps the type of x: POWER(2, -1) is 0
    if (op === '/') {
      // x / 0 is NULL in MySQL, but stops the query in PostgreSQL and SQL Server
      const divisor = !my && !(literal(y) && Number(y.c)) ? `NULLIF(${y.c}, 0)` : w(y, P.MUL + 1);
      // PostgreSQL and SQL Server divide integers as integers
      const left = my || /\d\.\d/.test(x.c) ? w(x, P.MUL) : /^\d+$/.test(x.c) ? x.c + '.0' : `1.0 * ${w(x, P.MUL)}`;
      return N(`${left} / ${divisor}`, P.MUL);
    }
    const p = op === '*' ? P.MUL : P.ADD;
    return N(`${w(x, p)} ${op} ${w(y, p + 1)}`, p, { i: isInt(x) && isInt(y) });
  }
  const lower = x => S(`LOWER(${x.c})`);
  function equals(x, y, yes = true) {
    if ((x.s || y.s) && pg && opts.ignoreCase) { x = lower(x); y = lower(y); }
    if (x.b || y.b) { x = val(x); y = val(y); if (pg && x.lit === undefined) { x = x.c === 'TRUE' ? N('1') : x; y = y.c === 'TRUE' && !x.cell ? N('1') : y; } }
    if (pg && !opts.ignoreCase && [x, y].some(z => z.lit !== undefined && /[A-Za-z]/.test(z.lit))) caseNote();
    if (pg && opts.ignoreCase && x.cell && y.cell) warns.add('Two columns are compared as they are, with case. Use LOWER() on both, or a case-insensitive collation, if they hold text that differs in case.');
    return B(`${w(x, P.CMP + 1)} ${yes ? '=' : '<>'} ${w(y, P.CMP + 1)}`, P.CMP);
  }
  const caseNote = () => warns.add('Excel ignores case when it compares text, PostgreSQL does not. Turn on ignoreCase to compare with LOWER() and ILIKE.');
  function compare(op, l, r) {
    if (op === '=' || op === '<>') {
      const blank = n => n.t === 'str' && n.v === '';
      if (blank(r)) return isBlank(gen(l), op === '=');
      if (blank(l)) return isBlank(gen(r), op === '=');
      const [list, one] = r.t === 'array' ? [r, l] : l.t === 'array' ? [l, r] : [];
      if (list) return B(`${w(gen(one), P.CMP + 1)} ${op === '=' ? 'IN' : 'NOT IN'} (${list.rows.flat().map(x => gen(x).c).join(', ')})`, P.CMP);
      return equals(gen(l), gen(r), op === '=');
    }
    let x = num2(gen(l)), y = num2(gen(r));
    if ((x.s || y.s) && pg && opts.ignoreCase) { x = lower(x); y = lower(y); }
    return B(`${w(x, P.CMP + 1)} ${op} ${w(y, P.CMP + 1)}`, P.CMP);
  }
  const num2 = x => (x.b ? val(x) : x);

  /* ----- criteria: ">=1000", "<>closed", "*@example.com", ">="&D2 ----- */
  function criteria(col, n) {
    if (n.t === 'array') {
      const items = n.rows.flat();
      if (items.every(x => x.t === 'num' || (x.t === 'str' && x.v && !/^[<>=]|[*?~]/.test(x.v)))) return B(`${col.c} IN (${items.map(x => gen(x).c).join(', ')})`, P.CMP);
      return B(items.map(x => w(criteria(col, x), P.OR + 1)).join(' OR '), P.OR);
    }
    const parts = [];
    (function flat(x) { if (x.t === 'bin' && x.op === '&') { flat(x.l); flat(x.r); } else parts.push(x); })(n);
    let op = '=';
    if (parts[0].t === 'str') {
      const m = /^(<=|>=|<>|<|>|=)?([^]*)$/.exec(parts[0].v);
      op = m[1] || '=';
      if (m[2] === '' && parts.length > 1) parts.shift(); else parts[0] = { ...parts[0], v: m[2] };
      if (parts.length === 1 && m[2] === '' && parts[0].v === '') return isBlank(col, op !== '<>');
    }
    const orBlank = x => (op === '<>' ? B(`(${x} OR ${col.c} IS NULL)`) : B(x, P.CMP));
    const only = parts.length === 1 ? parts[0] : null;
    if (only && only.t === 'str') {
      const raw = only.v, iso = criteriaDate(raw.trim());
      if (iso) { if (raw.includes('/')) warns.add(US_DATE_NOTE); return orBlank(`${col.c} ${op} '${iso}'`); }
      if (raw.trim() !== '' && !isNaN(raw)) return orBlank(`${col.c} ${op} ${Number(raw)}`);
    }
    if ((op === '=' || op === '<>') && parts.some(x => x.t === 'str' && /[*?~]/.test(x.v))) {
      const likes = parts.map(x => (x.t === 'str' ? S(str(likePattern(x.v))) : gen(x)));
      if (pg && !opts.ignoreCase) caseNote();
      const escape = !my && !pg && parts.some(x => x.t === 'str' && likePattern(x.v).includes('\\')) ? " ESCAPE '\\'" : '';
      return orBlank(`${col.c} ${op === '=' ? '' : 'NOT '}${pg && opts.ignoreCase ? 'ILIKE' : 'LIKE'} ${likes.length > 1 ? concat(likes).c : likes[0].c}${escape}`);
    }
    const value = only ? gen(only) : concat(parts.map(gen));
    if (value.b && value.lit !== undefined) return B(`${col.c} = ${val(value).c}`, P.CMP);
    if (op !== '<>' && op !== '=') return orBlank(value.s && pg && opts.ignoreCase ? `${lower(col).c} ${op} ${lower(value).c}` : `${col.c} ${op} ${w(val(value), P.CMP + 1)}`);
    return orBlank(equals(col, val(value), op !== '<>').c);
  }
  const likePattern = s => s.replace(/~([*?~])|[%_*?\\[]/g, (m, esc) => esc || (m === '*' ? '%' : m === '?' ? '_' : m === '[' && !ms ? m : '\\' + m));
  // (range, criteria) pairs joined with AND
  const pairs = (n, from) => {
    const list = [];
    for (let i = from; i + 1 < n.length; i += 2) list.push(w(criteria(ref(n[i]), n[i + 1]), P.AND + 1));
    return list.join(' AND ');
  };
  const when = (c, x, other) => `CASE WHEN ${c} THEN ${x}${other === undefined ? '' : ` ELSE ${other}`} END`;
  const conditional = (name, n, fn, valueIndex, from) => aggregate(name, n, sub => {
    const value = valueIndex === null ? null : ref(n[valueIndex] || n[0]).c;
    const where = from === null ? criteria(ref(n[0]), n[1]).c : pairs(n, from);
    if (sub) return { ...N(fn === 'COUNT' ? 'COUNT(*)' : fn === 'SUM' ? `COALESCE(SUM(${value}), 0)` : fn === 'AVG' ? avg(value) : `${fn}(${value})`), where };
    return N(fn === 'COUNT' ? `COUNT(${when(where, 1)})` : fn === 'SUM' ? `SUM(${when(where, value, 0)})` : fn === 'AVG' ? avg(when(where, value)) : `${fn}(${when(where, value)})`);
  });
  const avg = c => `AVG(${ms ? '1.0 * ' : ''}${c})`;

  /* ----- aggregates over columns, cells and expressions ----- */
  // Splits SUM(B2:B9, C2, 5) into column parts and values of the current row
  function split(n) {
    const cols = [], cells = [];
    for (const x of n) {
      if (x.t === 'array') cells.push(...x.rows.flat().map(y => ({ node: y })));
      else if (givesList(x) && !inRow(x)) cols.push(x);
      else if (inRow(x)) columnsOf(x).forEach(c => cells.push({ node: x, col: c }));
      else cells.push({ node: x });
    }
    return { cols, cells };
  }
  const cellValue = ({ node, col }) => (col ? ref(node, col) : gen(node));
  const each = (x, f) => (column(x) ? columnsOf(x).map(c => f(ref(x, c))) : [f(gen(x))]);
  const isCell = x => x.cell;
  const zero = x => (isCell(x) ? `COALESCE(${x.c}, 0)` : w(num(x), P.ADD + 1));
  const join = (xs, op, p) => (xs.length === 1 ? N(xs[0]) : N(xs.join(` ${op} `), p));
  const least = (fn, xs) => {
    if (xs.length === 1) return N(xs[0]);
    // SQL Server has LEAST/GREATEST only since 2022
    if (ms) return N(`(SELECT ${fn}(v) FROM (VALUES ${xs.map(x => `(${x})`).join(', ')}) AS x(v))`);
    return N(`${fn === 'MIN' ? 'LEAST' : 'GREATEST'}(${xs.join(', ')})`);
  };

  const only = (name, n, build) => (n.length === 1 && givesList(n[0]) && !inRow(n[0]) && n[0].t !== 'array' && (!column(n[0]) || columnsOf(n[0]).length === 1) ? aggregate(name, n, () => build(num(column(n[0]) ? ref(n[0]) : gen(n[0])).c)) : null);

  const cast = c => `CAST(${c} AS NUMERIC)`;
  const forRound = x => (pg && !literal(x) ? cast(x.c) : w(x, P.ATOM - 20));
  const abs = n => num(gen(n));
  const positionOf = (n, any) => {
    const [needle, hay] = [gen(n[0]), gen(n[1])], start = n[2] && n[2].t !== 'empty' ? gen(n[2]).c : null;
    if (any && (n[0].t !== 'str' || /[*?~]/.test(n[0].v))) return null;
    if (pg) return start ? null : N(any ? `POSITION(${str(n[0].v.toLowerCase())} IN LOWER(${hay.c}))` : `POSITION(${needle.c} IN ${hay.c})`);
    if (!any && !(needle.lit !== undefined && !/\p{L}/u.test(needle.lit))) {
      if (my) warns.add('FIND is case-sensitive, but LOCATE() follows the collation of the column. Add COLLATE utf8mb4_bin if case matters.');
      else return N(`CHARINDEX(${needle.c}, ${hay.c} COLLATE Latin1_General_BIN${start ? ', ' + start : ''})`);
    }
    return N(`${my ? 'LOCATE' : 'CHARINDEX'}(${needle.c}, ${hay.c}${start ? ', ' + start : ''})`);
  };
  const isFind = n => n.t === 'call' && (n.name === 'SEARCH' || n.name === 'FIND');
  const isMatch = n => n.t === 'call' && n.name === 'MATCH' && n.args.length > 2 && (n.args[2].t === 'empty' || (n.args[2].t === 'num' && n.args[2].v === 0)) && column(n.args[1]);
  const matchCondition = n => criteria(ref(n.args[1]), wanted(n.args[0]));
  const wanted = n => (n.t === 'str' && /^[<>=]/.test(n.v) ? { t: 'bin', op: '&', l: { t: 'str', v: '=' }, r: n } : n);
  const errorTest = n => {
    if (isFind(n)) { const p = positionOf(n.args, n.name === 'SEARCH'); return p && B(`COALESCE(${p.c}, 0) = 0`, P.CMP); }
    if (isMatch(n)) return B(`NOT ${lookup('MATCH', tableOf(n.args[1]), () => ({ where: matchCondition(n).c, exists: true })).c}`, P.NOT);
    guard++; const x = val(gen(n)); guard--;
    return B(`${w(x, P.CMP + 1)} IS NULL`, P.CMP);
  };
  const datePart = part => n => N(pg ? `EXTRACT(${part} FROM ${gen(n[0]).c})` : `${part}(${gen(n[0]).c})`);
  const round = (x, d) => N(`ROUND(${forRound(x)}, ${d})`);
  const count = n => (n ? whole(n) : '1');
  const makeDate = ([y, m, d]) => {
    if ([y, m, d].every(x => /^\d+$/.test(x.c)) && +m.c >= 1 && +m.c <= 12 && +d.c >= 1 && +d.c <= new Date(+y.c, +m.c, 0).getDate()) {
      const iso = `'${y.c.padStart(4, '0')}-${m.c.padStart(2, '0')}-${d.c.padStart(2, '0')}'`;
      return D(ms ? `CAST(${iso} AS DATE)` : `DATE ${iso}`);
    }
    // rolls over like Excel: month 13 is January of the next year, day 0 the last day of the month before
    const [mm, dd] = [minus1(m), minus1(d)];
    if (my) return D(`MAKEDATE(${y.c}, 1) + INTERVAL ${w(mm, P.ATOM)} MONTH${dd.c === '0' ? '' : ` + INTERVAL ${w(dd, P.ATOM)} DAY`}`, P.ADD);
    if (pg) return D(`CAST(MAKE_DATE(CAST(${y.c} AS INT), 1, 1) + ${w(mm, P.MUL)} * INTERVAL '1 month'${dd.c === '0' ? '' : ` + ${w(dd, P.MUL)} * INTERVAL '1 day'`} AS DATE)`);
    const months = `DATEADD(MONTH, (${w(y, P.MUL)} - 1900) * 12 + ${w(mm, P.ADD + 1)}, CAST('19000101' AS DATE))`;
    return D(dd.c === '0' ? months : `DATEADD(DAY, ${dd.c}, ${months})`);
  };

  const Q = {
    SUM(n) {
      if (n.length === 1 && n[0].t === 'call' && ['SUMIF', 'COUNTIF', 'SUMIFS', 'COUNTIFS'].includes(n[0].name)) return gen(n[0]); // SUM(COUNTIF(x, {"a","b"}))
      const { cols, cells } = split(n);
      const parts = cells.map(cellValue).map((x, i, l) => (l.length === 1 && !cols.length && !isCell(x) ? num(x).c : zero(x)));
      if (cols.length) { const a = aggregate('SUM', cols, () => join(cols.flatMap(x => each(x, y => `SUM(${num(y).c})`)), '+', P.ADD)); parts.unshift(parts.length ? w(a, P.ADD) : a.c); if (parts.length === 1) return a; }
      return join(parts, '+', P.ADD);
    },
    PRODUCT(n) {
      const { cols, cells } = split(n);
      if (!cols.length) return join(cells.map(cellValue).map(x => w(num(x), P.MUL + 1)), '*', P.MUL);
      warns.add('SQL has no PRODUCT aggregate. EXP(SUM(LN(x))) works for positive numbers only.');
      return only('PRODUCT', n, c => N(`EXP(SUM(${ms ? 'LOG' : 'LN'}(${c})))`));
    },
    MIN: n => minmax('MIN', n),
    MAX: n => minmax('MAX', n),
    AVERAGE(n) {
      const { cols, cells } = split(n);
      if (cols.length && !cells.length) {
        return aggregate('AVERAGE', cols, () => {
          const xs = cols.flatMap(x => each(x, y => num(y).c));
          return xs.length === 1 ? N(avg(xs[0])) : N(`${ms ? '1.0 * ' : ''}(${xs.map(x => `SUM(${x})`).join(' + ')}) / (${xs.map(x => `COUNT(${x})`).join(' + ')})`, P.MUL);
        });
      }
      if (cols.length) return null;
      const xs = cells.map(cellValue), total = xs.map(zero).join(' + ');
      const count = xs.some(isCell) ? `NULLIF(${xs.map(x => (isCell(x) ? `CASE WHEN ${x.c} IS NULL THEN 0 ELSE 1 END` : '1')).join(' + ')}, 0)` : String(xs.length);
      return N(`${my ? '' : '1.0 * '}(${total}) / ${count}`, P.MUL);
    },
    MEDIAN(n) {
      if (pg) return only('MEDIAN', n, c => N(`PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ${c})`));
      warns.add('MEDIAN has no aggregate in MySQL and SQL Server. SQL Server has PERCENTILE_CONT(0.5) as a window function.');
      return null;
    },
    COUNT: n => counted(n, 'COUNT'),
    COUNTA: n => counted(n, 'COUNTA'),
    COUNTBLANK: n => only('COUNTBLANK', n, c => N(`SUM(${when(isBlank(A(c)).c, 1, 0)})`)),
    'STDEV.S': n => only('STDEV', n, c => N(`${by('STDDEV_SAMP', 'STDDEV_SAMP', 'STDEV')}(${c})`)),
    'STDEV.P': n => only('STDEV.P', n, c => N(`${by('STDDEV_POP', 'STDDEV_POP', 'STDEVP')}(${c})`)),
    'VAR.S': n => only('VAR.S', n, c => N(`${by('VAR_SAMP', 'VAR_SAMP', 'VAR')}(${c})`)),
    'VAR.P': n => only('VAR.P', n, c => N(`${by('VAR_POP', 'VAR_POP', 'VARP')}(${c})`)),
    LARGE: n => nth(n, 'DESC'),
    SMALL: n => nth(n, 'ASC'),
    RANK(n) {
      if (!column(n[1])) return null;
      const up = n[2] && n[2].t !== 'empty' && !(n[2].t === 'num' && n[2].v === 0);
      return aggregate('RANK', n.slice(0, 2), sub => {
        const where = `${ref(n[1]).c} ${up ? '<' : '>'} ${w(gen(n[0]), P.CMP + 1)}`;
        return sub ? { ...N('COUNT(*) + 1'), where } : N(`COUNT(${when(where, 1)}) + 1`, P.ADD);
      });
    },
    ROUND: n => round(abs(n[0]), n[1] && n[1].t !== 'empty' ? whole(n[1]) : '0'),
    ROUNDUP: n => toward(n, 'CEILING'),
    ROUNDDOWN: n => toward(n, 'FLOOR'),
    TRUNC: n => toward(n, 'FLOOR'),
    QUOTIENT: n => toward([{ t: 'bin', op: '/', l: n[0], r: n[1] }], 'FLOOR'),
    INT: n => N(`FLOOR(${abs(n[0]).c})`),
    ABS: n => N(`ABS(${abs(n[0]).c})`),
    SIGN: n => N(`SIGN(${abs(n[0]).c})`),
    SQRT: n => positive(n[0], x => `SQRT(${x})`, '>='),
    EXP: n => N(`EXP(${abs(n[0]).c})`),
    LN: n => positive(n[0], x => `${ms ? 'LOG' : 'LN'}(${x})`),
    LOG10: n => positive(n[0], x => `${pg ? 'LOG' : 'LOG10'}(${x})`),
    LOG(n) {
      if (!n[1] || (n[1].t === 'num' && n[1].v === 10)) return Q.LOG10(n);
      const b = abs(n[1]).c, ln = ms ? 'LOG' : 'LN';
      return my ? N(`LOG(${b}, ${abs(n[0]).c})`) : positive(n[0], x => `${ln}(${x}) / ${ln}(${b})`, '>', P.MUL);
    },
    POWER: n => math('^', gen(n[0]), gen(n[1])),
    PI: () => N('PI()'),
    MOD(n) {
      const [x, y] = [abs(n[0]), abs(n[1])], zeroSafe = !my && !(literal(y) && Number(y.c)) ? `NULLIF(${y.c}, 0)` : w(y, P.MUL + 1);
      return N(`${w(x, P.ADD)} - ${w(y, P.MUL)} * FLOOR(${my ? '' : '1.0 * '}${w(x, P.MUL)} / ${zeroSafe})`, P.ADD);
    },
    CEILING: n => stepped('CEILING', n),
    FLOOR: n => stepped('FLOOR', n),
    'CEILING.MATH': n => stepped('CEILING', n, true),
    'FLOOR.MATH': n => stepped('FLOOR', n, true),
    PMT: payment,
    ISEVEN: n => parity(n, '='),
    ISODD: n => parity(n, '<>'),
    RAND: () => N(pg ? 'RANDOM()' : 'RAND()'),
    RANDBETWEEN: n => { const [a, b] = n.map(abs); return N(`FLOOR(${pg ? 'RANDOM()' : 'RAND()'} * (${w(b, P.ADD)} - ${w(a, P.ADD + 1)} + 1)) + ${w(a, P.ADD + 1)}`, P.ADD); },

    IF(n) {
      const value = x => (!x ? out(bool(true)) : x.t === 'empty' ? N('0') : out(gen(x)));
      const tests = [cond(gen(n[0])).c], values = [value(n[1])];
      // nested IFs become extra WHEN branches
      let rest = n[2];
      while (rest && rest.t === 'call' && rest.name === 'IF' && rest.args.length > 1) {
        tests.push(cond(gen(rest.args[0])).c); values.push(value(rest.args[1]));
        rest = rest.args[2];
      }
      if (rest) values.push(value(rest));
      else warns.add('IF without an "else" value gives NULL here, where Excel gives FALSE.');
      const v = sameType(values), s = tests.map((t, i) => `WHEN ${t} THEN ${v[i].c}`).join(' ') + (rest ? ` ELSE ${v[v.length - 1].c}` : '');
      const kinds = [n[1], rest].filter(Boolean).map(x => isDate(x, dates));
      return A(`CASE ${s} END`, P.ATOM, { b: pg && v.every(x => x.b), s: v.every(x => x.s), n: v.every(x => x.n), d: kinds.length === 2 && kinds.every(Boolean) });
    },
    IFS(n) {
      let s = 'CASE';
      const v = sameType(n.filter((_, i) => i % 2).map(x => out(gen(x))));
      for (let i = 0; i + 1 < n.length; i += 2) {
        if (n[i].t === 'bool' && n[i].v) { s += ` ELSE ${v[i / 2].c}`; break; }
        s += ` WHEN ${cond(gen(n[i])).c} THEN ${v[i / 2].c}`;
      }
      return A(s + ' END', P.ATOM, { s: v.every(x => x.s), n: v.every(x => x.n) });
    },
    SWITCH(n) {
      const rest = n.slice(1), odd = rest.length % 2 === 1, asIfs = n[0].t === 'bool' && n[0].v;
      const v = sameType(rest.filter((_, i) => i % 2 || i === rest.length - 1).map(x => out(gen(x))));
      const fold = pg && opts.ignoreCase && !asIfs && rest.some((x, i) => i % 2 === 0 && i + 1 < rest.length && x.t === 'str') ? lower : x => x;
      let s = asIfs ? 'CASE' : `CASE ${fold(out(gen(n[0]))).c}`;
      for (let i = 0; i + 1 < rest.length; i += 2) s += ` WHEN ${asIfs ? cond(gen(rest[i])).c : fold(out(gen(rest[i]))).c} THEN ${v[i / 2].c}`;
      return A(s + (odd ? ` ELSE ${v[v.length - 1].c}` : '') + ' END', P.ATOM, { s: v.every(x => x.s), n: v.every(x => x.n) });
    },
    CHOOSE(n) {
      if (n[0].t === 'num') return n[Math.trunc(n[0].v)] ? gen(n[Math.trunc(n[0].v)]) : null;
      return A(`CASE ${gen(n[0]).c} ${n.slice(1).map((x, i) => `WHEN ${i + 1} THEN ${out(gen(x)).c}`).join(' ')} END`);
    },
    AND: n => logical('AND', n),
    OR: n => logical('OR', n),
    NOT: n => {
      if (n[0].t === 'call' && n[0].name === 'ISNUMBER' && (isFind(n[0].args[0]) || isMatch(n[0].args[0]))) { const e = errorTest(n[0].args[0]); if (e) return e; }
      const x = cond(gen(n[0])); return B(`NOT ${w(x, my && !x.b ? P.ATOM : P.NOT)}`, P.NOT);
    },
    XOR(n) {
      const xs = n.map(x => cond(gen(x)));
      if (my) return B(xs.map(x => w(x, P.CMP)).join(' XOR '), P.OR);
      return B(`(${xs.map(x => `CASE WHEN ${x.c} THEN 1 ELSE 0 END`).join(' + ')}) % 2 = 1`, P.CMP);
    },
    TRUE: () => bool(true),
    FALSE: () => bool(false),
    IFERROR(n) {
      guard++; const x = val(gen(n[0])); guard--;
      warns.add('IFERROR becomes COALESCE: a failed lookup, a missing FIND match and a division by zero are NULL in this query. Both values must have the same type.');
      return either(x, n[1]);
    },
    IFNA(n) {
      return either(val(gen(n[0])), n[1]);
    },
    ISERROR: n => errorTest(n[0]),
    ISNA: n => errorTest(n[0]),
    ISBLANK: n => B(`${w(gen(n[0]), P.CMP + 1)} IS NULL`, P.CMP),
    ISNUMBER(n) {
      if (isFind(n[0])) { const p = positionOf(n[0].args, n[0].name === 'SEARCH'); return p && B(`${p.c} > 0`, P.CMP); }
      if (isMatch(n[0])) return lookup('MATCH', tableOf(n[0].args[1]), () => ({ where: matchCondition(n[0]).c, exists: true }));
      guard++; const x = gen(n[0]); guard--;
      return x.n && !x.cell ? B(`${w(x, P.CMP + 1)} IS NOT NULL`, P.CMP) : null;
    },

    CONCATENATE: n => concat(n.map(gen)),
    CONCAT: n => (n.some(givesList) ? joined(S("''"), n, false) : concat(n.map(gen))),
    TEXTJOIN(n) {
      const skip = !(n[1].t === 'empty' || ((n[1].t === 'bool' || n[1].t === 'num') && !n[1].v));
      return joined(gen(n[0]), n.slice(2), skip);
    },
    LEFT: n => S(`LEFT(${asText(gen(n[0])).c}, ${count(n[1])})`),
    RIGHT: n => S(`RIGHT(${asText(gen(n[0])).c}, ${count(n[1])})`),
    MID: n => S(`SUBSTRING(${asText(gen(n[0])).c}, ${whole(n[1])}, ${whole(n[2])})`),
    LEN(n) {
      if (ms) warns.add('LEN ignores spaces at the end in SQL Server.');
      const x = asText(gen(n[0])).c;
      return N(`COALESCE(${by('CHAR_LENGTH', 'LENGTH', 'LEN')}(${x}), 0)`, P.ATOM, { i: true });
    },
    UPPER: n => S(`UPPER(${gen(n[0]).c})`),
    LOWER: n => S(`LOWER(${gen(n[0]).c})`),
    PROPER: n => (pg ? S(`INITCAP(${gen(n[0]).c})`) : null),
    TRIM(n) {
      warns.add('SQL trims the ends only; Excel TRIM also collapses repeated spaces inside the text.');
      return S(ms ? `LTRIM(RTRIM(${gen(n[0]).c}))` : `TRIM(${gen(n[0]).c})`);
    },
    SUBSTITUTE: n => (n[3] ? null : S(`REPLACE(${n.map(x => asText(gen(x)).c).join(', ')})`)),
    REPLACE(n) {
      const [x, from, size, to] = n.map(gen);
      if (pg) return S(`OVERLAY(${asText(x).c} PLACING ${asText(to).c} FROM ${int(from).c} FOR ${int(size).c})`);
      // INSERT() and STUFF() do nothing when the position is one past the end, Excel appends the text
      const rest = literal(from) && literal(size) ? String(+from.c + +size.c) : `${w(from, P.ADD)} + ${w(size, P.ADD + 1)}`;
      return concat([S(`LEFT(${x.c}, ${minus1(from).c})`), ...(to.lit === '' ? [] : [to]), S(`SUBSTRING(${x.c}, ${rest}${ms ? `, LEN(${x.c})` : ''})`)]);
    },
    // 0 (not found) becomes NULL, so that it behaves like Excel's #VALUE! in everything built on it
    FIND: n => { const p = positionOf(n, false); return p && N(`NULLIF(${p.c}, 0)`, P.ATOM, { i: true }); },
    SEARCH: n => { const p = positionOf(n, true); return p && N(`NULLIF(${p.c}, 0)`, P.ATOM, { i: true }); },
    REPT: n => S(`${ms ? 'REPLICATE' : 'REPEAT'}(${asText(gen(n[0])).c}, ${whole(n[1])})`),
    VALUE(n) {
      if (!ms) warns.add(my ? 'MySQL turns text that is not a number into 0 instead of an error.' : 'PostgreSQL stops the query when the text is not a number.');
      return toNumber(gen(n[0]));
    },
    EXACT(n) {
      const [x, y] = n.map(z => w(gen(z), P.CMP + 1));
      return B(by(`BINARY ${x} = BINARY ${y}`, `${x} = ${y}`, `${x} = ${y} COLLATE Latin1_General_BIN`), P.CMP);
    },
    CHAR(n) {
      if (n[0].t === 'num' && n[0].v > 0 && n[0].v < 128) { const c = String.fromCharCode(n[0].v); return A(str(c), P.ATOM, { s: true, lit: c }); }
      return S(`${pg ? 'CHR' : 'CHAR'}(${whole(n[0])})`);
    },
    TEXT(n) {
      const f = n[1] && n[1].t === 'str' ? n[1].v : null, nf = numberFormat(f);
      if (f && isDateFormat(f)) {
        const lowerF = f.toLowerCase(), x = gen(n[0]).c;
        const map = by({ yyyy: '%Y', yy: '%y', mmmm: '%M', mmm: '%b', mm: '%m', m: '%c', dddd: '%W', ddd: '%a', dd: '%d', d: '%e' },
          { yyyy: 'YYYY', yy: 'YY', mmmm: 'FMMonth', mmm: 'Mon', mm: 'MM', m: 'FMMM', dddd: 'FMDay', ddd: 'Dy', dd: 'DD', d: 'FMDD' },
          { yyyy: 'yyyy', yy: 'yy', mmmm: 'MMMM', mmm: 'MMM', mm: 'MM', m: 'M', dddd: 'dddd', ddd: 'ddd', dd: 'dd', d: 'd' });
        return S(`${by('DATE_FORMAT', 'TO_CHAR', 'FORMAT')}(${x}, ${str(lowerF.replace(/yyyy|yy|m{1,4}|d{1,4}/g, p => map[p]))}${ms ? ", 'en-US'" : ''})`);
      }
      if (!nf) { warns.add('TEXT() understands number formats like "0.00", "#,##0", "0%", "$#,##0.00" and date formats like "yyyy-mm-dd". Other formats are not translated.'); return null; }
      const x = gen(n[0]);
      if (ms) return S(`FORMAT(${x.c}, ${str(f)}, 'en-US')`);
      const { decimals, group, prefix, suffix, digits } = nf, percent = suffix[0] === '%';
      const v = percent ? N(`${w(num(x), P.MUL)} * 100`, P.MUL) : num(x), size = prefix ? N(`ABS(${v.c})`) : v;
      let s;
      if (my) s = group ? `FORMAT(${size.c}, ${decimals})` : digits > 1 ? null : `CAST(CAST(${size.c} AS DECIMAL(65, ${decimals})) AS CHAR)`;
      else s = `TO_CHAR(${size.c}, 'FM${group ? '999,999,999,999,990' : '9'.repeat(Math.max(0, 15 - digits)) + '0'.repeat(digits)}${decimals ? '.' + '0'.repeat(decimals) : ''}')`;
      if (my && digits > 1) {
        if (decimals || prefix) return null;
        const abs0 = `CAST(ABS(ROUND(${v.c})) AS CHAR)`;
        s = `LPAD(${abs0}, GREATEST(${digits}, CHAR_LENGTH(${abs0})), '0')`;
        return S(`CONCAT(${when(`${w(v, P.CMP + 1)} < 0`, "'-'", "''")}, ${s}${suffix ? ', ' + str(suffix) : ''})`);
      }
      if (!prefix && !suffix) return S(s);
      return S(`CONCAT(${[prefix && when(`${w(v, P.CMP + 1)} < 0`, "'-'", "''"), prefix && str(prefix), s, suffix && str(suffix)].filter(Boolean).join(', ')})`);
    },

    TODAY: () => D(ms ? 'CAST(GETDATE() AS DATE)' : 'CURRENT_DATE'),
    NOW: () => D(ms ? 'GETDATE()' : 'CURRENT_TIMESTAMP'),
    YEAR: datePart('YEAR'),
    MONTH: datePart('MONTH'),
    DAY: datePart('DAY'),
    DATE: n => makeDate(n.map(abs)),
    EDATE(n) {
      const [d, k] = [gen(n[0]), abs(n[1])];
      return my ? D(`DATE_ADD(${d.c}, INTERVAL ${w(k, P.ADD)} MONTH)`) : D(pg ? `CAST(${w(d, P.ADD)} + ${w(k, P.MUL)} * INTERVAL '1 month' AS DATE)` : `DATEADD(MONTH, ${k.c}, ${d.c})`);
    },
    EOMONTH(n) {
      const [d, k] = [gen(n[0]), abs(n[1])];
      if (my) return D(k.c === '0' ? `LAST_DAY(${d.c})` : `LAST_DAY(DATE_ADD(${d.c}, INTERVAL ${w(k, P.ADD)} MONTH))`);
      if (pg) return D(`CAST(DATE_TRUNC('month', ${d.c}) + ${k.c === '0' ? '' : `${w(k, P.MUL)} * INTERVAL '1 month' + `}INTERVAL '1 month - 1 day' AS DATE)`);
      return D(`EOMONTH(${d.c}${k.c === '0' ? '' : ', ' + k.c})`);
    },
    DAYS: n => math('-', gen(n[0]), gen(n[1])),
    DATEDIF(n) {
      const unit = n[2] && n[2].t === 'str' ? n[2].v.toLowerCase() : '', [a, b] = [gen(n[0]), gen(n[1])];
      if (unit === 'd') return math('-', b, a);
      if (unit !== 'm' && unit !== 'y') return null;
      if (my) return N(`TIMESTAMPDIFF(${unit === 'm' ? 'MONTH' : 'YEAR'}, ${a.c}, ${b.c})`);
      const years = `EXTRACT(YEAR FROM AGE(${b.c}, ${a.c}))`;
      if (pg) return unit === 'y' ? N(years) : N(`${years} * 12 + EXTRACT(MONTH FROM AGE(${b.c}, ${a.c}))`, P.ADD);
      const months = `DATEDIFF(MONTH, ${a.c}, ${b.c}) - ${when(`DAY(${b.c}) < DAY(${a.c})`, 1, 0)}`;
      return unit === 'm' ? N(months, P.ADD) : N(`(${months}) / 12`, P.MUL);
    },
    WEEKDAY(n) {
      const type = !n[1] ? 1 : n[1].t === 'num' ? n[1].v : 0, d = gen(n[0]).c;
      if (type === 1) return my ? N(`DAYOFWEEK(${d})`) : pg ? N(`EXTRACT(DOW FROM ${d}) + 1`, P.ADD) : N(`(DATEDIFF(DAY, '19000101', ${d}) + 1) % 7 + 1`, P.ADD);
      if (type === 2) return my ? N(`WEEKDAY(${d}) + 1`, P.ADD) : pg ? N(`EXTRACT(ISODOW FROM ${d})`) : N(`DATEDIFF(DAY, '19000101', ${d}) % 7 + 1`, P.ADD);
      return type === 3 ? (my ? N(`WEEKDAY(${d})`) : pg ? N(`EXTRACT(ISODOW FROM ${d}) - 1`, P.ADD) : N(`DATEDIFF(DAY, '19000101', ${d}) % 7`, P.MUL)) : null;
    },

    SUMIF: n => conditional('SUMIF', n, 'SUM', 2, null),
    COUNTIF: n => conditional('COUNTIF', n, 'COUNT', null, null),
    AVERAGEIF: n => conditional('AVERAGEIF', n, 'AVG', 2, null),
    SUMIFS: n => conditional('SUMIFS', n, 'SUM', 0, 1),
    COUNTIFS: n => conditional('COUNTIFS', n, 'COUNT', null, 0),
    AVERAGEIFS: n => conditional('AVERAGEIFS', n, 'AVG', 0, 1),
    MAXIFS: n => conditional('MAXIFS', n, 'MAX', 0, 1),
    MINIFS: n => conditional('MINIFS', n, 'MIN', 0, 1),
    SUMPRODUCT(n) {
      if (n.length === 1) return Q.SUM(n);
      return aggregate('SUMPRODUCT', n, () => N(`SUM(${n.map(x => w(num(gen(x)), P.MUL + 1)).join(' * ')})`));
    },

    VLOOKUP(n) {
      const t = n[1], k = n[2] && n[2].t === 'num' ? n[2].v : 0;
      if (!column(t) || t.t !== 'ref' || t.rows || !k || !columnsOf(t)[k - 1]) return noLookup('VLOOKUP');
      const cols = columnsOf(t), exact = n[3] && (n[3].t === 'empty' || ((n[3].t === 'num' || n[3].t === 'bool') && !n[3].v));
      return lookup('VLOOKUP', tableOf(t), () => {
        const first = ref(t, cols[0]);
        if (exact) return { select: ref(t, cols[k - 1]).c, where: criteria(first, wanted(n[0])).c };
        return { select: ref(t, cols[k - 1]).c, where: `${first.c} <= ${w(gen(n[0]), P.CMP + 1)}`, order: `${first.c} DESC` };
      });
    },
    XLOOKUP(n) {
      if (n.length > 4 || !column(n[1]) || !column(n[2]) || tableOf(n[1]) !== tableOf(n[2])) return noLookup('XLOOKUP');
      const x = lookup('XLOOKUP', tableOf(n[1]), () => ({ select: ref(n[2]).c, where: `${ref(n[1]).c} = ${w(gen(n[0]), P.CMP + 1)}` }));
      if (!n[3] || n[3].t === 'empty') return x;
      if (!my) warns.add('COALESCE needs two values of the same type: cast a numeric result to text if the fallback is text.');
      return either(x, n[3]);
    },
    INDEX(n) {
      if (n.length === 2 && column(n[0]) && isMatch(n[1]) && tableOf(n[0]) === tableOf(n[1].args[1])) return lookup('INDEX', tableOf(n[0]), () => ({ select: ref(n[0]).c, where: matchCondition(n[1]).c }));
      return noLookup('INDEX');
    },
    MATCH: () => noLookup('MATCH'),
  };
  Q.STDEV = Q['STDEV.S']; Q.STDEVP = Q['STDEV.P']; Q.VAR = Q['VAR.S']; Q.VARP = Q['VAR.P']; Q['RANK.EQ'] = Q.RANK; Q.ISERR = Q.ISERROR;

  // One CASE or COALESCE returns one type, so numbers become text when they are mixed with text (MySQL does that itself)
  function sameType(xs) {
    if (my || !xs.some(x => x.s) || !xs.some(x => x.n)) return xs;
    return xs.map(x => (x.n ? S(`CAST(${x.c} AS ${typeText})`) : x));
  }
  function either(x, other) {
    const v = sameType([x, other && other.t !== 'empty' ? out(gen(other)) : N('0')]);
    return A(`COALESCE(${v[0].c}, ${v[1].c})`, P.ATOM, { s: v.every(y => y.s), n: v.every(y => y.n), d: x.d });
  }
  // SQRT(-1) and LN(0) are NULL in MySQL, but stop the query in PostgreSQL and SQL Server
  function positive(n, f, op = '>', p) {
    const x = abs(n);
    return guard && !my && !literal(x) ? N(when(`${w(x, P.CMP + 1)} ${op} 0`, f(x.c))) : N(f(x.c), p);
  }
  const bool = v => ({ ...B(v ? 'TRUE' : 'FALSE'), ...(ms ? { c: v ? '1' : '0' } : {}), lit: v });
  function noLookup(name) {
    warns.add(`${name} is translated when it is an exact match on one column with a fixed result column. For anything else, use a JOIN.`);
    return null;
  }
  function minmax(fn, n) {
    const { cols, cells } = split(n), d = n.some(x => isDate(x, dates));
    const parts = cells.map(cellValue).map(x => num(x).c);
    if (cols.length) {
      const a = aggregate(fn, cols, () => least(fn, cols.flatMap(x => each(x, y => `${fn}(${num(y).c})`))));
      if (!parts.length) return { ...a, d };
      parts.unshift(a.c);
    }
    return { ...least(fn, parts), d };
  }
  function counted(n, kind) {
    const { cols, cells } = split(n);
    if (kind === 'COUNT' && refs.some(x => column(x))) warns.add('COUNT(column) counts every value that is not NULL. Excel COUNT counts numbers and dates only.');
    const parts = cells.map(cellValue).map(x => (isCell(x) ? `CASE WHEN ${x.c} IS NULL THEN 0 ELSE 1 END` : '1'));
    if (!cols.length) return join(parts, '+', P.ADD);
    const a = aggregate(kind, cols, () => join(cols.flatMap(x => each(x, y => `COUNT(${y.c})`)), '+', P.ADD));
    return parts.length ? join([w(a, P.ADD), ...parts], '+', P.ADD) : a;
  }
  function nth(n, order) {
    if (!column(n[0]) || !n[1] || n[1].t !== 'num' || columnsOf(n[0]).length !== 1) return null;
    const table = tableOf(n[0]), c = ref(n[0]).c, k = n[1].v;
    return N(`(SELECT ${c} FROM ${table} WHERE ${c} IS NOT NULL ORDER BY ${c}${order === 'DESC' ? ' DESC' : ''} ${ms ? `OFFSET ${k - 1} ROWS FETCH NEXT 1 ROW ONLY` : `LIMIT 1 OFFSET ${k - 1}`})`);
  }
  function toward(n, fn) {
    const x = abs(n[0]), d = n[1] && n[1].t !== 'empty' ? gen(n[1]) : N('0');
    if (fn === 'FLOOR' && my) return N(`TRUNCATE(${x.c}, ${d.c})`);
    if (fn === 'FLOOR' && pg) return N(`TRUNC(${forRound(x)}, ${int(d).c})`);
    if (fn === 'FLOOR') return N(`ROUND(${x.c}, ${d.c}, 1)`);
    if (d.c === '0') return N(`SIGN(${x.c}) * CEILING(ABS(${x.c}))`, P.MUL);
    if (n[1].t !== 'num') return N(`SIGN(${x.c}) * CEILING(ABS(${x.c}) * POWER(10.0, ${d.c})) / POWER(10.0, ${d.c})`, P.MUL);
    const f = 10 ** d.c;
    return N(`SIGN(${x.c}) * CEILING(ABS(${x.c}) * ${f}) / ${Number.isInteger(f) ? f + '.0' : f}`, P.MUL);
  }
  function stepped(fn, n, positive) {
    const x = abs(n[0]), s = n[1] && n[1].t !== 'empty' ? abs(n[1]) : N('1');
    if (s.c === '1') return N(`${fn}(${x.c})`);
    const step = positive ? (literal(s) ? s : N(`ABS(${/^-[\d.]+$/.test(s.c) ? s.c.slice(1) : s.c})`)) : s;
    return N(`${fn}(${my ? '' : '1.0 * '}${w(x, P.MUL)} / ${w(step, P.MUL + 1)}) * ${w(step, P.MUL + 1)}`, P.MUL);
  }
  // Interest needs floating point all the way: 0.05 / 12 as a DECIMAL is cut to 0.004167
  function real(n) {
    if (n.t === 'pct') return N(`${w(real(n.e), P.MUL)} / 100e0`, P.MUL);
    if (n.t !== 'bin' || !'+-*/'.includes(n.op)) return abs(n);
    const x = real(n.l), y = real(n.r);
    if (n.op !== '/') return math(n.op, x, y);
    return literal(y) && Number(y.c) ? N(`${w(x, P.MUL)} / ${y.c}e0`, P.MUL) : N(`1e0 * ${w(x, P.MUL)} / ${my ? w(y, P.MUL + 1) : `NULLIF(${y.c}, 0)`}`, P.MUL);
  }
  // The value of an argument without references, or null
  const constant = n => {
    if (!n || n.t === 'empty') return 0;
    if (n.t === 'num') return n.v;
    if (n.t === 'bool') return Number(n.v);
    const [x, y] = n.t === 'bin' ? [constant(n.l), constant(n.r)] : n.t === 'un' || n.t === 'pct' ? [constant(n.e), 0] : [null, null];
    if (x === null || y === null) return null;
    if (n.t !== 'bin') return n.t === 'pct' ? x / 100 : n.op === '-' ? -x : x;
    return { '+': x + y, '-': x - y, '*': x * y, '/': x / y }[n.op] ?? null;
  };
  function payment(n) {
    if (n.length < 3) return null;
    const [r0, n0, pv0, fv0, type0] = n.map(constant), rate = real(n[0]), count = abs(n[1]), pv = abs(n[2]);
    const periods = my || n0 ? count : N(`NULLIF(${count.c}, 0)`);
    const fv = fv0 === 0 || !n[3] ? null : abs(n[3]);
    const times = (amount, more) => N(/^-\d[\d.]*$/.test(amount.c) ? `1e0 * ${amount.c.slice(1)}${more}` : `-1e0 * ${w(amount, P.MUL)}${more}`, P.MUL);
    const flat = times(!fv ? pv : pv0 === 0 ? fv : N(`${w(pv, P.ADD)} + ${w(fv, P.ADD + 1)}`, P.ADD), ` / ${w(periods, P.MUL + 1)}`);
    if (r0 === 0) return flat;
    const discount = `POWER(1e0 + ${w(rate, P.ADD + 1)}, -${periods.c.startsWith('-') ? `(${periods.c})` : w(periods, P.UN)})`;
    const later = fv && N(`${w(fv, P.MUL)} * ${discount}`, P.MUL);
    const amount = !fv ? pv : pv0 === 0 ? later : N(`${w(pv, P.ADD)} + ${later.c}`, P.ADD);
    let below = `1 - ${discount}`;
    if (n[4] && type0 !== 0) {
      const type = gen(n[4]), start = `1 + ${w(rate, P.ADD + 1)}`;
      below = `(${below}) * (${type0 !== null ? start : when(type.b ? cond(type).c : `${w(type, P.CMP + 1)} <> 0`, start, 1)})`;
    }
    const loan = times(amount, ` * ${w(rate, P.MUL + 1)} / (${below})`);
    if (r0 !== null && r0 > -1) return loan;
    return N(`CASE WHEN ${w(rate, P.CMP + 1)} = 0 THEN ${flat.c} WHEN ${w(rate, P.CMP + 1)} > -1 THEN ${loan.c} END`);
  }
  function parity(n, op) {
    const x = by(`TRUNCATE(${abs(n[0]).c}, 0)`, `TRUNC(${abs(n[0]).c})`, `CAST(${abs(n[0]).c} AS INT)`);
    return B(`${pg ? `MOD(CAST(${x} AS INT), 2)` : `${x} % 2`} ${op} 0`, P.CMP);
  }
  function logical(op, n) {
    const xs = n.map(x => {
      if (!givesList(x) || (x.t === 'bin' && (x.l.t === 'array' || x.r.t === 'array') && !children(x).some(y => column(y)))) return cond(gen(x));
      if (column(x)) return null;
      return aggregate(op, [x], () => N(`${op === 'AND' ? 'MIN' : 'MAX'}(${when(cond(gen(x)).c, 1, 0)})`));
    });
    if (xs.some(x => !x)) return null;
    const p = op === 'AND' ? P.AND : P.OR, conds = xs.map(x => (x.b ? x : x.cell || my && !/^\(?(SELECT |MIN|MAX)/.test(x.c) ? x : B(`${x.c} = 1`, P.CMP)));
    return conds.length === 1 ? (conds[0].b ? conds[0] : B(`${w(conds[0], P.CMP + 1)} <> 0`, P.CMP)) : B(conds.map(x => w(x, p + 1)).join(` ${op} `), p);
  }
  function joined(sep, n, skip) {
    if (n.some(givesList)) {
      if (n.length > 1 || !column(n[0]) || columnsOf(n[0]).length > 1) return null;
      warns.add('The order of joined rows is not defined in SQL. Add an ORDER BY inside the aggregate if it matters.');
      return aggregate('TEXTJOIN', n, () => {
        const c = ref(n[0]).c, v = skip ? `NULLIF(${c}, '')` : c;
        return S(my ? `GROUP_CONCAT(${v} SEPARATOR ${sep.c})` : `STRING_AGG(${v}, ${sep.c})`);
      });
    }
    const xs = n.map(gen);
    if (skip) return S(`CONCAT_WS(${[sep, ...xs.map(x => (x.cell || x.s ? S(`NULLIF(${x.s ? x.c : `CAST(${x.c} AS ${typeText})`}, '')`) : text(x)))].map(x => x.c).join(', ')})`);
    return concat(xs.flatMap((x, i) => (i ? [sep, x] : [x])));
  }

  function gen(n) {
    switch (n.t) {
      case 'num': return N(String(n.v));
      case 'str': return A(str(n.v), P.ATOM, { s: true, lit: n.v });
      case 'bool': return bool(n.v);
      case 'empty': return A('0');
      case 'err': warns.add(`The error value ${n.v} is translated as NULL.`); return A('NULL');
      case 'ref': case 'name': {
        if (n.rows || (n.t === 'ref' && n.b && columnsOf(n).length > 1)) return fail('range ' + refKey(n), 'A range of several columns only works inside functions such as SUM, MAX or VLOOKUP.');
        if (column(n) && !scope) warns.add('This formula returns one value per row of the range.');
        return ref(n);
      }
      case 'pct': return N(`${w(num(gen(n.e)), P.MUL)} / 100${my ? '' : '.0'}`, P.MUL);
      case 'un': {
        if (n.op === '-' && n.e.t === 'un' && n.e.op === '-') { const x = gen(n.e.e); return x.b ? N(when(x.lit !== undefined ? cond(x).c : x.c, 1, 0)) : num(x); }
        const x = num(gen(n.e));
        return n.op === '+' ? x : N(`-${x.c.startsWith('-') || x.p < P.UN ? `(${x.c})` : x.c}`, ms ? P.MUL - 1 : P.UN); // -7 / 3 is -(7 / 3) in SQL Server
      }
      case 'array': return fail('array constant', 'Array constants {…} only work in comparisons, criteria and aggregates.');
      case 'bin': {
        if (n.op === '&') {
          const parts = [];
          (function flat(x) { if (x.t === 'bin' && x.op === '&') { flat(x.l); flat(x.r); } else parts.push(gen(x)); })(n);
          return concat(parts);
        }
        return COMPARE.has(n.op) ? compare(n.op, n.l, n.r) : math(n.op, gen(n.l), gen(n.r));
      }
      case 'call': {
        const res = Object.hasOwn(Q, n.name) ? Q[n.name](n.args) : null;
        if (res) return res;
        unsupported.add(n.name);
        return A(`${n.name}(${n.args.map(x => (givesList(x) ? refKey(x.t === 'ref' || x.t === 'name' ? x : { t: 'name', v: '…' }) : gen(x).c)).join(', ')})`);
      }
    }
    throw new Error('Unsupported expression.');
  }

  const result = out(gen(ast));
  const source = plainAggregate || hasRow || some(ast, x => column(x) && !/^\(/.test(result.c)) ? main : null;
  return { expression: result.c, table: source, inputs, helpers: [], imports: [], warnings: [...warns], unsupported: [...unsupported] };
}

const colNo = c => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colLetters = i => (i > 0 ? colLetters(Math.floor((i - 1) / 26)) + String.fromCharCode(65 + ((i - 1) % 26)) : '');

export function renderSql(g, opts) {
  const todo = g.unsupported.length ? `-- TODO: translate ${g.unsupported.join(', ')}\n` : '';
  if (opts.mode === 'expression') return `${todo}${g.expression}\n`;
  return `${todo}SELECT\n  ${g.expression} AS result${g.table ? `\nFROM ${g.table}` : ''};\n`;
}
