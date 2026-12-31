// Helper functions that are emitted with the output, only when a formula needs them.
// Entries are [dependencies, code] or, for Python, [dependencies, code, imports].

const r = String.raw;

export const HELPERS = {
  js: {
    toSerial: [[], r`// Days since 1899-12-30, the number Excel stores for a date
function toSerial(date) {
  return (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()) - Date.UTC(1899, 11, 30)) / 864e5;
}`],
    toText: [['toSerial'], r`// Text the way Excel's & writes it: blank is "", TRUE is upper case, 0.1 + 0.2 is "0.3"
function toText(value) {
  if (value == null) return '';
  if (typeof value === 'number') return String(Number(value.toPrecision(15)));
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return value instanceof Date ? String(toSerial(value)) : String(value);
}`],
    toNumber: [[], r`// Reads text as a number like VALUE(): "1,234.5", "$5", "12%", "(3)"
function toNumber(value) {
  if (value == null) return 0;
  if (typeof value === 'number') return value;
  const text = String(value).trim().replace(/[$,]/g, ''), digits = text.replace(/^\(|\)$|%$/g, '');
  if (typeof value === 'boolean' || digits.trim() === '' || isNaN(digits)) throw new Error('#VALUE!');
  return (Number(digits) * (/^\(.*\)$/.test(text) ? -1 : 1)) / (text.endsWith('%') ? 100 : 1);
}`],
    numbers: [[], r`// Numbers and dates only: Excel skips text, TRUE/FALSE and blanks in ranges
function numbers(...values) {
  return values.flat(Infinity).filter(v => typeof v === 'number' || v instanceof Date);
}`],
    filled: [[], r`function filled(...values) {
  return values.flat(Infinity).filter(v => v != null && v !== '');
}`],
    countBlank: [[], r`function countBlank(...values) {
  return values.flat(Infinity).filter(v => v == null || v === '').length;
}`],
    sum: [['numbers'], r`function sum(...values) {
  return numbers(...values).reduce((total, v) => total + v, 0);
}`],
    product: [['numbers'], r`function product(...values) {
  return numbers(...values).reduce((total, v) => total * v, 1);
}`],
    average: [['numbers', 'sum'], r`function average(...values) {
  return sum(...values) / numbers(...values).length;
}`],
    max: [['numbers'], r`function max(...values) {
  const nums = numbers(...values);
  return nums.length ? nums.reduce((a, b) => (b > a ? b : a)) : 0;
}`],
    min: [['numbers'], r`function min(...values) {
  const nums = numbers(...values);
  return nums.length ? nums.reduce((a, b) => (b < a ? b : a)) : 0;
}`],
    median: [['numbers'], r`function median(...values) {
  const sorted = numbers(...values).sort((a, b) => a - b), middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}`],
    variance: [['numbers', 'average'], r`function variance(values, sample = true) {
  const nums = numbers(values), mean = average(nums);
  return nums.reduce((total, v) => total + (v - mean) ** 2, 0) / (nums.length - (sample ? 1 : 0));
}`],
    large: [['numbers'], r`function large(values, k) {
  const sorted = numbers(values).sort((a, b) => b - a);
  if (k < 1 || k > sorted.length) throw new Error('#NUM!');
  return sorted[k - 1];
}`],
    small: [['numbers'], r`function small(values, k) {
  const sorted = numbers(values).sort((a, b) => a - b);
  if (k < 1 || k > sorted.length) throw new Error('#NUM!');
  return sorted[k - 1];
}`],
    sameValue: [[], r`// Excel's = ignores case
function sameValue(a, b) {
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() === b.toLowerCase();
  return a instanceof Date && b instanceof Date ? Number(a) === Number(b) : a === b;
}`],
    wildcard: [[], r`// Excel wildcards as a regular expression: * is any text, ? one character, ~ escapes them
function wildcard(pattern) {
  return pattern.replace(/~([*?~])|([.*+?^$()|{}[\]\\])/g, (m, escaped, char) =>
    escaped ? '\\' + escaped : char === '*' ? '[^]*' : char === '?' ? '[^]' : '\\' + char);
}`],
    matchesCriteria: [['toText', 'toSerial', 'wildcard'], r`// Excel-style criteria: 5, "North", ">=1000", "<>x", "*@example.com"
function matchesCriteria(value, criteria) {
  const [, op = '=', target] = /^(<=|>=|<>|<|>|=)?([^]*)$/.exec(toText(criteria));
  if (value instanceof Date) value = toSerial(value);
  const blank = value == null || value === '', numeric = target.trim() !== '' && !isNaN(target);
  if (op === '=' || op === '<>') {
    let equal;
    if (target === '') equal = blank;
    else if (numeric) equal = !blank && typeof value !== 'boolean' && (op === '=' || typeof value === 'number') && Number(value) === Number(target);
    else if (typeof value === 'boolean') equal = toText(value) === target.toUpperCase();
    else equal = typeof value === 'string' && new RegExp('^' + wildcard(target) + '$', 'i').test(value);
    return equal === (op === '=');
  }
  if (blank || typeof value !== (numeric ? 'number' : 'string')) return false;
  const a = numeric ? value : value.toLowerCase(), b = numeric ? Number(target) : target.toLowerCase();
  return op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b;
}`],
    where: [['matchesCriteria'], r`// The values whose row meets every (range, criteria) pair
function where(values, ...conditions) {
  return values.filter((_, i) => conditions.every((range, c) => c % 2 === 1 || matchesCriteria(range[i], conditions[c + 1])));
}`],
    sumIf: [['where', 'sum'], r`function sumIf(range, criteria, sumRange = range) {
  return sum(where(sumRange, range, criteria));
}`],
    countIf: [['where'], r`function countIf(range, criteria) {
  return where(range, range, criteria).length;
}`],
    averageIf: [['where', 'average'], r`function averageIf(range, criteria, averageRange = range) {
  return average(where(averageRange, range, criteria));
}`],
    sumIfs: [['where', 'sum'], r`function sumIfs(sumRange, ...conditions) {
  return sum(where(sumRange, ...conditions));
}`],
    countIfs: [['where'], r`function countIfs(...conditions) {
  return where(conditions[0], ...conditions).length;
}`],
    averageIfs: [['where', 'average'], r`function averageIfs(averageRange, ...conditions) {
  return average(where(averageRange, ...conditions));
}`],
    maxIfs: [['where', 'max'], r`function maxIfs(maxRange, ...conditions) {
  return max(where(maxRange, ...conditions));
}`],
    minIfs: [['where', 'min'], r`function minIfs(minRange, ...conditions) {
  return min(where(minRange, ...conditions));
}`],
    sumProduct: [[], r`function sumProduct(...ranges) {
  const lists = ranges.map(range => range.flat());
  return lists[0].reduce((total, _, i) => total + lists.reduce((p, list) => p * (typeof list[i] === 'number' ? list[i] : 0), 1), 0);
}`],
    roundTo: [[], r`// Rounds on 15 significant digits like Excel, so ROUND(1.005, 2) is 1.01
function roundTo(method, value, digits) {
  const shift = (n, by) => {
    const [mantissa, exponent = 0] = String(n).split('e');
    return Number(mantissa + 'e' + (Number(exponent) + by));
  };
  const scaled = Number(shift(Math.abs(value), digits).toPrecision(15));
  return Math.sign(value) * shift(Math[method](scaled), -digits);
}`],
    round: [['roundTo'], r`function round(value, digits = 0) {
  return roundTo('round', value, digits);
}`],
    roundUp: [['roundTo'], r`function roundUp(value, digits = 0) {
  return roundTo('ceil', value, digits);
}`],
    roundDown: [['roundTo'], r`function roundDown(value, digits = 0) {
  return roundTo('floor', value, digits);
}`],
    pmt: [[], r`// Loan payment per period. Like Excel: money you pay is negative, and a zero rate just splits the amount
function pmt(rate, periods, present, future = 0, atStart = 0) {
  if (rate <= -1) throw new Error('#NUM!');
  if (!rate) return -(present + future) / periods;
  const discount = (1 + rate) ** -periods;
  return -(present + future * discount) * rate / ((1 - discount) * (atStart ? 1 + rate : 1));
}`],
    ceiling: [[], r`function ceiling(value, step) {
  return step === 0 ? 0 : Math.ceil(Number((value / step).toPrecision(15))) * step;
}`],
    floor: [[], r`function floor(value, step) {
  return Math.floor(Number((value / step).toPrecision(15))) * step;
}`],
    mod: [[], r`// Excel's MOD takes the sign of the divisor, JavaScript's % the sign of the dividend
function mod(n, divisor) {
  const rest = n % divisor;
  return rest !== 0 && rest < 0 !== divisor < 0 ? rest + divisor : rest;
}`],
    ifError: [[], r`function ifError(compute, fallback) {
  try {
    const value = compute();
    if (value !== undefined && (typeof value !== 'number' || Number.isFinite(value))) return value;
  } catch {}
  return typeof fallback === 'function' ? fallback() : fallback;
}`],
    ifNA: [[], r`function ifNA(compute, fallback) {
  try {
    return compute();
  } catch (error) {
    if (error.message !== '#N/A') throw error;
    return typeof fallback === 'function' ? fallback() : fallback;
  }
}`],
    isError: [[], r`function isError(compute) {
  try {
    const value = compute();
    return value === undefined || (typeof value === 'number' && !Number.isFinite(value));
  } catch {
    return true;
  }
}`],
    isNA: [[], r`function isNA(compute) {
  try {
    compute();
    return false;
  } catch (error) {
    return error.message === '#N/A';
  }
}`],
    right: [[], r`function right(text, count) {
  return count > 0 ? text.slice(-count) : '';
}`],
    proper: [[], r`function proper(text) {
  return text.toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (m, before, letter) => before + letter.toUpperCase());
}`],
    trim: [[], r`// Excel's TRIM also collapses repeated spaces inside the text
function trim(text) {
  return text.replace(/ +/g, ' ').replace(/^ | $/g, '');
}`],
    substituteNth: [[], r`function substituteNth(text, search, replacement, instance) {
  const parts = text.split(search);
  if (search === '' || instance >= parts.length) return text;
  return parts.slice(0, instance).join(search) + replacement + parts.slice(instance).join(search);
}`],
    find: [[], r`function find(needle, text, start = 1) {
  const i = text.indexOf(needle, start - 1);
  if (i < 0) throw new Error('#VALUE!');
  return i + 1;
}`],
    search: [['wildcard'], r`function search(needle, text, start = 1) {
  const i = text.slice(start - 1).search(new RegExp(wildcard(needle), 'i'));
  if (i < 0) throw new Error('#VALUE!');
  return i + start;
}`],
    formatNumber: [['round'], r`function formatNumber(value, decimals, { group = false, prefix = '', suffix = '', digits = 1 } = {}) {
  const number = round(suffix.startsWith('%') ? value * 100 : value, decimals);
  let [whole, fraction] = Math.abs(number).toFixed(decimals).split('.');
  whole = whole.padStart(digits, '0');
  if (group) whole = whole.replace(/\B(?=(\d{3})+$)/g, ',');
  return (number < 0 ? '-' : '') + prefix + whole + (fraction ? '.' + fraction : '') + suffix;
}`],
    formatDate: [[], r`function formatDate(date, pattern) {
  const name = options => date.toLocaleDateString('en-US', options), two = n => String(n).padStart(2, '0');
  const parts = {
    yyyy: date.getFullYear(), yy: two(date.getFullYear() % 100),
    mmmm: name({ month: 'long' }), mmm: name({ month: 'short' }), mm: two(date.getMonth() + 1), m: date.getMonth() + 1,
    dddd: name({ weekday: 'long' }), ddd: name({ weekday: 'short' }), dd: two(date.getDate()), d: date.getDate(),
  };
  return pattern.replace(/yyyy|yy|m{1,4}|d{1,4}/g, part => parts[part]);
}`],
    addDays: [[], r`function addDays(date, days) {
  const whole = Math.floor(days), result = new Date(date);
  result.setDate(result.getDate() + whole);
  result.setTime(result.getTime() + (days - whole) * 864e5);
  return result;
}`],
    addMonths: [[], r`// Keeps the day, or uses the last day of a shorter month (Jan 31 + 1 month = Feb 29)
function addMonths(date, months) {
  const lastDay = new Date(date.getFullYear(), date.getMonth() + months + 1, 0).getDate();
  return new Date(date.getFullYear(), date.getMonth() + months, Math.min(date.getDate(), lastDay));
}`],
    monthsBetween: [[], r`function monthsBetween(start, end) {
  const months = (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth();
  return end.getDate() < start.getDate() ? months - 1 : months;
}`],
    matchesText: [['sameValue', 'wildcard'], r`// Lookup comparison: ignores case, and * ? work as wildcards in text
function matchesText(value, wanted) {
  if (typeof value !== 'string' || typeof wanted !== 'string' || !/[*?~]/.test(wanted)) return sameValue(value, wanted);
  return new RegExp('^' + wildcard(wanted) + '$', 'i').test(value);
}`],
    lowerText: [[], r`function lowerText(value) {
  return typeof value === 'string' ? value.toLowerCase() : value;
}`],
    vlookup: [['matchesText', 'lowerText'], r`function vlookup(value, table, column, approximate = true) {
  let found;
  if (!approximate) found = table.find(row => matchesText(row[0], value));
  else for (const row of table) if (typeof row[0] === typeof value && lowerText(row[0]) <= lowerText(value)) found = row;
  if (!found) throw new Error('#N/A');
  if (column > found.length) throw new Error('#REF!');
  return found[column - 1];
}`],
    xlookup: [['sameValue'], r`function xlookup(value, lookupRange, returnRange, ifNotFound) {
  const i = lookupRange.findIndex(v => sameValue(v, value));
  if (i >= 0) return returnRange[i];
  if (ifNotFound === undefined) throw new Error('#N/A');
  return typeof ifNotFound === 'function' ? ifNotFound() : ifNotFound;
}`],
    matchPos: [['matchesText', 'lowerText'], r`function matchPos(value, range, matchType = 1) {
  let position = 0;
  range.forEach((v, i) => {
    if (matchType === 0) { if (!position && matchesText(v, value)) position = i + 1; }
    else if (typeof v === typeof value && (matchType > 0 ? lowerText(v) <= lowerText(value) : lowerText(v) >= lowerText(value))) position = i + 1;
  });
  if (!position) throw new Error('#N/A');
  return position;
}`],
    index: [[], r`function index(range, row, column = 1) {
  const value = Array.isArray(range[0]) ? range[row - 1]?.[column - 1] : range[row - 1];
  if (value === undefined) throw new Error('#REF!');
  return value;
}`],
  },

  py: {
    to_serial: [[], r`def to_serial(value):
    """Days since 1899-12-30, the number Excel stores for a date."""
    if not isinstance(value, datetime):
        return (value - date(1899, 12, 30)).days
    days = (value.replace(tzinfo=None) - datetime(1899, 12, 30)) / timedelta(days=1)
    return int(days) if days == int(days) else days`, ['from datetime import date, datetime, timedelta']],
    to_text: [['to_serial'], r`def to_text(value):
    """Text the way Excel's & writes it: blank is "", 5.0 is "5", TRUE is upper case."""
    if value is None:
        return ''
    if isinstance(value, date):
        value = to_serial(value)
    if isinstance(value, float):
        return format(value, '.15G')
    return str(value).upper() if isinstance(value, bool) else str(value)`, ['from datetime import date']],
    to_number: [[], r`def to_number(value):
    """Reads text as a number like VALUE(): "1,234.5", "$5", "12%", "(3)"."""
    if value is None:
        return 0
    if isinstance(value, bool):
        raise ValueError('#VALUE!')
    if isinstance(value, (int, float)):
        return value
    text = re.sub(r'[$,]', '', str(value).strip())
    number = float(re.sub(r'^\(|\)$|%$', '', text))
    if re.match(r'^\(.*\)$', text):
        number = -number
    return number / 100 if text.endswith('%') else number`, ['re']],
    flat: [[], r`def flat(*values):
    """Values of lists, tables (lists of rows) and single cells, one by one."""
    for v in values:
        if hasattr(v, '__iter__') and not isinstance(v, str):
            yield from flat(*v)
        else:
            yield v`],
    numbers: [['flat'], r`def numbers(*values):
    """Numbers and dates only: Excel skips text, TRUE/FALSE and blanks in ranges."""
    return [v for v in flat(*values) if isinstance(v, (Number, date)) and not isinstance(v, bool)]`, ['from datetime import date', 'from numbers import Number']],
    filled: [['flat'], r`def filled(*values):
    return [v for v in flat(*values) if v not in (None, '')]`],
    same_value: [[], r`def same_value(a, b):
    """Excel's = ignores case."""
    if isinstance(a, str) and isinstance(b, str):
        return a.lower() == b.lower()
    return a == b`],
    wildcard: [[], r`def wildcard(pattern):
    """Excel wildcards as a regular expression: * is any text, ? one character, ~ escapes them."""
    def convert(match):
        if match[1]:
            return re.escape(match[1])
        return {'*': '.*', '?': '.'}.get(match[0]) or re.escape(match[0])
    return re.compile(re.sub(r'~([*?~])|[^\w\s]', convert, pattern), re.I | re.S)`, ['re']],
    matches_criteria: [['to_text', 'to_serial', 'wildcard'], r`def matches_criteria(value, criteria):
    """Excel-style criteria: 5, "North", ">=1000", "<>x", "*@example.com"."""
    op, target = re.match(r'(<=|>=|<>|<|>|=)?(.*)$', to_text(criteria), re.S).groups()
    if isinstance(value, date):
        value = to_serial(value)
    blank, is_bool = value in (None, ''), isinstance(value, bool)
    try:
        number = float(target)
    except ValueError:
        number = None
    if op in (None, '=', '<>'):
        if target == '':
            equal = blank
        elif number is not None:
            try:
                equal = not blank and not is_bool and not (op == '<>' and isinstance(value, str)) and float(value) == number
            except ValueError:
                equal = False
        elif is_bool:
            equal = to_text(value) == target.upper()
        else:
            equal = isinstance(value, str) and bool(wildcard(target).fullmatch(value))
        return equal != (op == '<>')
    if blank or is_bool or isinstance(value, str) == (number is not None):
        return False
    a, b = (value.lower(), target.lower()) if number is None else (value, number)
    return {'<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b}[op]`, ['re', 'from datetime import date']],
    where: [['matches_criteria'], r`def where(values, *conditions):
    """The values whose row meets every (range, criteria) pair."""
    pairs = list(zip(conditions[::2], conditions[1::2]))
    return [v for i, v in enumerate(values) if all(matches_criteria(rng[i], criteria) for rng, criteria in pairs)]`],
    sum_if: [['where', 'numbers'], r`def sum_if(rng, criteria, sum_range=None):
    return sum(numbers(where(rng if sum_range is None else sum_range, rng, criteria)))`],
    count_if: [['where'], r`def count_if(rng, criteria):
    return len(where(rng, rng, criteria))`],
    average_if: [['where', 'numbers'], r`def average_if(rng, criteria, average_range=None):
    return statistics.mean(numbers(where(rng if average_range is None else average_range, rng, criteria)))`, ['statistics']],
    sum_ifs: [['where', 'numbers'], r`def sum_ifs(sum_range, *conditions):
    return sum(numbers(where(sum_range, *conditions)))`],
    count_ifs: [['where'], r`def count_ifs(*conditions):
    return len(where(conditions[0], *conditions))`],
    average_ifs: [['where', 'numbers'], r`def average_ifs(average_range, *conditions):
    return statistics.mean(numbers(where(average_range, *conditions)))`, ['statistics']],
    max_ifs: [['where', 'numbers'], r`def max_ifs(max_range, *conditions):
    return max(numbers(where(max_range, *conditions)), default=0)`],
    min_ifs: [['where', 'numbers'], r`def min_ifs(min_range, *conditions):
    return min(numbers(where(min_range, *conditions)), default=0)`],
    sum_product: [['flat', 'numbers'], r`def sum_product(*ranges):
    rows = zip(*(flat(rng) for rng in ranges))
    return sum(math.prod(row) for row in rows if len(numbers(row)) == len(ranges))`, ['math']],
    round_to: [[], r`def round_to(value, digits, rounding):
    """Rounds on 15 significant digits like Excel, so ROUND(1.005, 2) is 1.01."""
    result = Decimal(format(value, '.15g')).quantize(Decimal(1).scaleb(-int(digits)), rounding=rounding)
    return float(result) if digits > 0 else int(result)`, ['from decimal import Decimal']],
    excel_round: [['round_to'], r`def excel_round(value, digits=0):
    """Rounds halves away from zero (Python's round() uses banker's rounding)."""
    return round_to(value, digits, ROUND_HALF_UP)`, ['from decimal import ROUND_HALF_UP']],
    round_up: [['round_to'], r`def round_up(value, digits=0):
    return round_to(value, digits, ROUND_UP)`, ['from decimal import ROUND_UP']],
    round_down: [['round_to'], r`def round_down(value, digits=0):
    return round_to(value, digits, ROUND_DOWN)`, ['from decimal import ROUND_DOWN']],
    pmt: [[], r`def pmt(rate, periods, present, future=0, at_start=0):
    """Loan payment per period. Like Excel: money you pay is negative, and a zero rate just splits the amount."""
    if not rate:
        return -(present + future) / periods
    if rate <= -1:
        raise ValueError('#NUM!')
    discount = (1 + rate) ** -periods
    return -(present + future * discount) * rate / ((1 - discount) * (1 + rate if at_start else 1))`],
    ceiling: [[], r`def ceiling(value, step):
    return math.ceil(float(format(value / step, '.15g'))) * step if step else 0`, ['math']],
    floor: [[], r`def floor(value, step):
    return math.floor(float(format(value / step, '.15g'))) * step`, ['math']],
    if_error: [[], r`def if_error(compute, fallback):
    try:
        return compute()
    except Exception:
        return fallback() if callable(fallback) else fallback`],
    if_na: [[], r`def if_na(compute, fallback):
    try:
        return compute()
    except LookupError as error:
        if str(error) != '#N/A':
            raise
        return fallback() if callable(fallback) else fallback`],
    is_error: [[], r`def is_error(compute):
    try:
        compute()
        return False
    except Exception:
        return True`],
    is_na: [[], r`def is_na(compute):
    try:
        compute()
        return False
    except Exception as error:
        return str(error) == '#N/A'`],
    right: [[], r`def right(text, count):
    return text[-int(count):] if count >= 1 else ''`],
    trim: [[], r`def trim(text):
    """Excel's TRIM also collapses repeated spaces inside the text."""
    return re.sub(' +', ' ', text).strip(' ')`, ['re']],
    substitute_nth: [[], r`def substitute_nth(text, search, replacement, instance):
    parts = text.split(search)
    if instance >= len(parts):
        return text
    return search.join(parts[:instance]) + replacement + search.join(parts[instance:])`],
    find: [[], r`def find(needle, text, start=1):
    return text.index(needle, int(start) - 1) + 1`],
    search: [['wildcard'], r`def search(needle, text, start=1):
    match = wildcard(needle).search(text, int(start) - 1)
    if not match:
        raise ValueError('#VALUE!')
    return match.start() + 1`],
    format_number: [['excel_round'], r`def format_number(value, decimals, group=False, prefix='', suffix='', digits=1):
    number = excel_round(value * 100 if suffix.startswith('%') else value, decimals)
    whole, _, fraction = f'{abs(number):.{decimals}f}'.partition('.')
    whole = whole.zfill(digits)
    if group:
        whole = f'{int(whole):,}'
    return ('-' if number < 0 else '') + prefix + whole + ('.' + fraction if fraction else '') + suffix`],
    format_date: [[], r`def format_date(value, pattern):
    parts = {
        'yyyy': '%Y', 'yy': '%y', 'mmmm': '%B', 'mmm': '%b', 'mm': '%m', 'm': str(value.month),
        'dddd': '%A', 'ddd': '%a', 'dd': '%d', 'd': str(value.day),
    }
    return value.strftime(re.sub(r'yyyy|yy|m{1,4}|d{1,4}', lambda m: parts[m[0]], pattern))`, ['re']],
    make_date: [[], r`def make_date(year, month, day):
    """Rolls over like Excel's DATE: month 13 is January of the next year, day 0 the last day before."""
    extra_years, month = divmod(int(month) - 1, 12)
    return date(int(year) + extra_years, month + 1, 1) + timedelta(days=int(day) - 1)`, ['from datetime import date, timedelta']],
    add_months: [[], r`def add_months(value, months):
    """Keeps the day, or uses the last day of a shorter month (Jan 31 + 1 month = Feb 29)."""
    extra_years, month = divmod(value.month - 1 + int(months), 12)
    year = value.year + extra_years
    return value.replace(year=year, month=month + 1, day=min(value.day, calendar.monthrange(year, month + 1)[1]))`, ['calendar']],
    months_between: [[], r`def months_between(start, end):
    return (end.year - start.year) * 12 + end.month - start.month - (end.day < start.day)`],
    matches_text: [['same_value', 'wildcard'], r`def matches_text(value, wanted):
    """Lookup comparison: ignores case, and * ? work as wildcards in text."""
    if isinstance(value, str) and isinstance(wanted, str) and re.search(r'[*?~]', wanted):
        return bool(wildcard(wanted).fullmatch(value))
    return same_value(value, wanted)`, ['re']],
    in_order: [[], r`def in_order(a, b):
    """True when a <= b; text ignores case, and text never compares with numbers."""
    if isinstance(a, str) != isinstance(b, str) or a is None or b is None:
        return False
    return a.lower() <= b.lower() if isinstance(a, str) else a <= b`],
    vlookup: [['matches_text', 'in_order'], r`def vlookup(value, table, column, approximate=True):
    found = None
    for row in table:
        if approximate:
            if in_order(row[0], value):
                found = row
        elif matches_text(row[0], value):
            found = row
            break
    if found is None:
        raise LookupError('#N/A')
    return found[column - 1]`],
    xlookup: [['same_value'], r`def xlookup(value, lookup_range, return_range, if_not_found=LookupError('#N/A')):
    for v, result in zip(lookup_range, return_range):
        if same_value(v, value):
            return result
    if isinstance(if_not_found, LookupError):
        raise if_not_found
    return if_not_found() if callable(if_not_found) else if_not_found`],
    match_pos: [['matches_text', 'in_order'], r`def match_pos(value, rng, match_type=1):
    position = None
    for i, v in enumerate(rng, 1):
        if match_type == 0:
            if matches_text(v, value):
                position = i
                break
        elif in_order(v, value) if match_type > 0 else in_order(value, v):
            position = i
    if position is None:
        raise LookupError('#N/A')
    return position`],
    index: [[], r`def index(rng, row, column=1):
    value = rng[int(row) - 1]
    return value[int(column) - 1] if isinstance(value, (list, tuple)) else value`],
  },

  php: {
    to_serial: [[], r`// Days since 1899-12-30, the number Excel stores for a date
function to_serial(\DateTimeInterface $date)
{
    [$y, $m, $d, $h, $i, $s] = array_map('intval', explode(' ', $date->format('Y n j G i s')));
    return gmmktime($h, $i, $s, $m, $d, $y) / 86400 + 25569;
}`],
    to_text: [['to_serial'], r`// Text the way Excel's & writes it: blank is "", TRUE is upper case
function to_text($value): string
{
    if (is_bool($value)) {
        return $value ? 'TRUE' : 'FALSE';
    }
    if ($value instanceof \DateTimeInterface) {
        $value = to_serial($value);
    }
    return is_float($value) ? sprintf('%.15G', $value) : (string) $value;
}`],
    to_number: [[], r`// Reads text as a number like VALUE(): "1,234.5", "$5", "12%", "(3)"
function to_number($value)
{
    if ($value === null || is_int($value) || is_float($value)) {
        return $value ?? 0;
    }
    $text = str_replace(['$', ','], '', trim((string) $value));
    $digits = preg_replace('/^\(|\)$|%$/', '', $text);
    if (is_bool($value) || !is_numeric($digits)) {
        throw new \InvalidArgumentException('#VALUE!');
    }
    $number = preg_match('/^\(.*\)$/', $text) ? -$digits : +$digits;
    return substr($text, -1) === '%' ? $number / 100 : $number;
}`],
    flat: [[], r`function flat(...$values): array
{
    $out = [];
    array_walk_recursive($values, function ($v) use (&$out) {
        $out[] = $v;
    });
    return $out;
}`],
    numbers: [['flat'], r`// Numbers and dates only: Excel skips text, TRUE/FALSE and blanks in ranges
function numbers(...$values): array
{
    return array_values(array_filter(flat(...$values), fn($v) => is_int($v) || is_float($v) || $v instanceof \DateTimeInterface));
}`],
    filled: [['flat'], r`function filled(...$values): array
{
    return array_values(array_filter(flat(...$values), fn($v) => $v !== null && $v !== ''));
}`],
    average: [['numbers'], r`function average(...$values)
{
    $nums = numbers(...$values);
    return array_sum($nums) / count($nums);
}`],
    median: [['numbers'], r`function median(...$values)
{
    $sorted = numbers(...$values);
    sort($sorted);
    $middle = intdiv(count($sorted), 2);
    return count($sorted) % 2 ? $sorted[$middle] : ($sorted[$middle - 1] + $sorted[$middle]) / 2;
}`],
    variance: [['numbers', 'average'], r`function variance(array $values, bool $sample = true)
{
    $nums = numbers($values);
    $mean = average($nums);
    return array_sum(array_map(fn($v) => ($v - $mean) ** 2, $nums)) / (count($nums) - ($sample ? 1 : 0));
}`],
    large: [['numbers'], r`function large(array $values, int $k)
{
    $sorted = numbers($values);
    rsort($sorted);
    if (!isset($sorted[$k - 1])) {
        throw new \OutOfRangeException('#NUM!');
    }
    return $sorted[$k - 1];
}`],
    small: [['numbers'], r`function small(array $values, int $k)
{
    $sorted = numbers($values);
    sort($sorted);
    if (!isset($sorted[$k - 1])) {
        throw new \OutOfRangeException('#NUM!');
    }
    return $sorted[$k - 1];
}`],
    same_value: [[], r`// Excel's = ignores case, and never treats the text "5" as the number 5
function same_value($a, $b): bool
{
    if (is_string($a) && is_string($b)) {
        return mb_strtolower($a) === mb_strtolower($b);
    }
    return is_string($a) === is_string($b) && is_bool($a) === is_bool($b) && $a == $b;
}`],
    wildcard: [[], r`// Excel wildcards as a regular expression: * is any text, ? one character, ~ escapes them
function wildcard(string $pattern): string
{
    return preg_replace_callback('/~([*?~])|[^\w\s]/u', function ($m) {
        if (isset($m[1])) {
            return preg_quote($m[1], '/');
        }
        return ['*' => '.*', '?' => '.'][$m[0]] ?? preg_quote($m[0], '/');
    }, $pattern);
}`],
    matches_criteria: [['to_text', 'to_serial', 'wildcard'], r`// Excel-style criteria: 5, "North", ">=1000", "<>x", "*@example.com"
function matches_criteria($value, $criteria): bool
{
    preg_match('/^(<=|>=|<>|<|>|=)?(.*)$/s', to_text($criteria), $m);
    [, $op, $target] = $m;
    if ($value instanceof \DateTimeInterface) {
        $value = to_serial($value);
    }
    $blank = $value === null || $value === '';
    $numeric = is_numeric($target);
    if ($op === '' || $op === '=' || $op === '<>') {
        if ($target === '') {
            $equal = $blank;
        } elseif ($numeric) {
            $equal = !is_bool($value) && is_numeric($value) && ($op !== '<>' || !is_string($value)) && (float) $value === (float) $target;
        } elseif (is_bool($value)) {
            $equal = to_text($value) === strtoupper($target);
        } else {
            $equal = is_string($value) && preg_match('/^' . wildcard($target) . '$/isuD', $value) === 1;
        }
        return $equal !== ($op === '<>');
    }
    if ($blank || is_bool($value) || is_string($value) === $numeric) {
        return false;
    }
    $order = $numeric ? $value <=> (float) $target : strcmp(mb_strtolower($value), mb_strtolower($target));
    return ['<' => $order < 0, '>' => $order > 0, '<=' => $order <= 0, '>=' => $order >= 0][$op];
}`],
    where: [['matches_criteria'], r`// The values whose row meets every (range, criteria) pair
function where(array $values, ...$conditions): array
{
    return array_values(array_filter($values, function ($i) use ($conditions) {
        foreach (array_chunk($conditions, 2) as [$range, $criteria]) {
            if (!matches_criteria($range[$i] ?? null, $criteria)) {
                return false;
            }
        }
        return true;
    }, ARRAY_FILTER_USE_KEY));
}`],
    sum_if: [['where', 'numbers'], r`function sum_if(array $range, $criteria, ?array $sumRange = null)
{
    return array_sum(numbers(where($sumRange ?? $range, $range, $criteria)));
}`],
    count_if: [['where'], r`function count_if(array $range, $criteria): int
{
    return count(where($range, $range, $criteria));
}`],
    average_if: [['where', 'average'], r`function average_if(array $range, $criteria, ?array $averageRange = null)
{
    return average(where($averageRange ?? $range, $range, $criteria));
}`],
    sum_ifs: [['where', 'numbers'], r`function sum_ifs(array $sumRange, ...$conditions)
{
    return array_sum(numbers(where($sumRange, ...$conditions)));
}`],
    count_ifs: [['where'], r`function count_ifs(...$conditions): int
{
    return count(where($conditions[0], ...$conditions));
}`],
    average_ifs: [['where', 'average'], r`function average_ifs(array $averageRange, ...$conditions)
{
    return average(where($averageRange, ...$conditions));
}`],
    max_ifs: [['where', 'numbers'], r`function max_ifs(array $maxRange, ...$conditions)
{
    return max(numbers(where($maxRange, ...$conditions)) ?: [0]);
}`],
    min_ifs: [['where', 'numbers'], r`function min_ifs(array $minRange, ...$conditions)
{
    return min(numbers(where($minRange, ...$conditions)) ?: [0]);
}`],
    sum_product: [['flat'], r`function sum_product(array ...$ranges)
{
    $lists = array_map(fn($range) => flat($range), $ranges);
    $total = 0;
    foreach (array_keys($lists[0]) as $i) {
        $product = 1;
        foreach ($lists as $list) {
            $product *= is_int($list[$i]) || is_float($list[$i]) ? $list[$i] : 0;
        }
        $total += $product;
    }
    return $total;
}`],
    round_to: [[], r`// Rounds on 15 significant digits like Excel, so ROUND(1.005, 2) is 1.01
function round_to(string $method, $value, int $digits)
{
    $scaled = (float) sprintf('%.14e', abs($value) * 10 ** $digits);
    return ($value < 0 ? -1 : 1) * (float) ($method($scaled) . 'e' . -$digits);
}`],
    excel_round: [['round_to'], r`function excel_round($value, int $digits = 0)
{
    return round_to('round', $value, $digits);
}`],
    round_up: [['round_to'], r`function round_up($value, int $digits = 0)
{
    return round_to('ceil', $value, $digits);
}`],
    round_down: [['round_to'], r`function round_down($value, int $digits = 0)
{
    return round_to('floor', $value, $digits);
}`],
    pmt: [[], r`// Loan payment per period. Like Excel: money you pay is negative, and a zero rate just splits the amount
function pmt($rate, $periods, $present, $future = 0, $atStart = 0)
{
    if ($rate <= -1) {
        throw new \OutOfRangeException('#NUM!');
    }
    if (!$rate) {
        return -($present + $future) / $periods;
    }
    $discount = (1 + $rate) ** -$periods;
    return -($present + $future * $discount) * $rate / ((1 - $discount) * ($atStart ? 1 + $rate : 1));
}`],
    ceiling: [[], r`function ceiling($value, $step)
{
    return $step == 0 ? 0 : ceil((float) sprintf('%.14e', $value / $step)) * $step;
}`],
    floor_to: [[], r`function floor_to($value, $step)
{
    return floor((float) sprintf('%.14e', $value / $step)) * $step;
}`],
    excel_mod: [[], r`// Excel's MOD takes the sign of the divisor, fmod() the sign of the dividend
function excel_mod($n, $divisor)
{
    if ($divisor == 0) {
        throw new \DivisionByZeroError('#DIV/0!');
    }
    $rest = fmod($n, $divisor);
    return $rest != 0 && ($rest < 0) !== ($divisor < 0) ? $rest + $divisor : $rest;
}`],
    if_error: [[], r`function if_error(callable $compute, $fallback)
{
    try {
        $value = $compute();
        if (!is_float($value) || is_finite($value)) {
            return $value;
        }
    } catch (\Throwable $e) {
    }
    return $fallback instanceof \Closure ? $fallback() : $fallback;
}`],
    if_na: [[], r`function if_na(callable $compute, $fallback)
{
    try {
        return $compute();
    } catch (\RuntimeException $e) {
        if ($e->getMessage() !== '#N/A') {
            throw $e;
        }
        return $fallback instanceof \Closure ? $fallback() : $fallback;
    }
}`],
    is_error: [[], r`function is_error(callable $compute): bool
{
    try {
        $value = $compute();
        return is_float($value) && !is_finite($value);
    } catch (\Throwable $e) {
        return true;
    }
}`],
    is_na: [[], r`function is_na(callable $compute): bool
{
    try {
        $compute();
        return false;
    } catch (\Throwable $e) {
        return $e->getMessage() === '#N/A';
    }
}`],
    right: [[], r`function right(string $text, int $count): string
{
    return $count > 0 ? mb_substr($text, -$count) : '';
}`],
    proper: [[], r`function proper(string $text): string
{
    return preg_replace_callback('/(?<!\p{L})\p{L}/u', fn($m) => mb_strtoupper($m[0]), mb_strtolower($text));
}`],
    excel_trim: [[], r`// Excel's TRIM also collapses repeated spaces inside the text
function excel_trim(string $text): string
{
    return trim(preg_replace('/ +/', ' ', $text), ' ');
}`],
    substitute_nth: [[], r`function substitute_nth(string $text, string $search, string $replacement, int $instance): string
{
    $parts = explode($search, $text);
    if ($instance >= count($parts)) {
        return $text;
    }
    return implode($search, array_slice($parts, 0, $instance)) . $replacement . implode($search, array_slice($parts, $instance));
}`],
    find: [[], r`function find(string $needle, string $text, int $start = 1): int
{
    $i = mb_strpos($text, $needle, min($start - 1, mb_strlen($text)));
    if ($i === false) {
        throw new \InvalidArgumentException('#VALUE!');
    }
    return $i + 1;
}`],
    search: [['wildcard'], r`function search(string $needle, string $text, int $start = 1): int
{
    $rest = mb_substr($text, $start - 1);
    if (!preg_match('/' . wildcard($needle) . '/isu', $rest, $m, PREG_OFFSET_CAPTURE)) {
        throw new \InvalidArgumentException('#VALUE!');
    }
    return mb_strlen(substr($rest, 0, $m[0][1])) + $start;
}`],
    format_number: [['excel_round'], r`function format_number($value, int $decimals, bool $group = false, string $prefix = '', string $suffix = '', int $digits = 1): string
{
    $number = excel_round(substr($suffix, 0, 1) === '%' ? $value * 100 : $value, $decimals);
    $text = number_format(abs($number), $decimals, '.', $group ? ',' : '');
    $missing = $digits - strcspn($text, '.');
    return ($number < 0 ? '-' : '') . $prefix . ($missing > 0 ? str_repeat('0', $missing) : '') . $text . $suffix;
}`],
    add_days: [[], r`function add_days(\DateTimeInterface $date, $days): \DateTimeImmutable
{
    $whole = (int) floor($days);
    $seconds = (int) round(($days - $whole) * 86400);
    return (new \DateTimeImmutable($date->format('Y-m-d H:i:s'), $date->getTimezone()))->modify("$whole days")->modify("$seconds seconds");
}`],
    add_months: [[], r`// Keeps the day, or uses the last day of a shorter month (Jan 31 + 1 month = Feb 29)
function add_months(\DateTimeInterface $date, int $months): \DateTime
{
    $year = (int) $date->format('Y');
    $month = (int) $date->format('n') + $months;
    $lastDay = (int) (new \DateTime())->setDate($year, $month + 1, 0)->format('j');
    return (new \DateTime())->setDate($year, $month, min((int) $date->format('j'), $lastDay))->setTime(0, 0);
}`],
    months_between: [[], r`function months_between(\DateTimeInterface $start, \DateTimeInterface $end): int
{
    [$y1, $m1, $d1] = explode('-', $start->format('Y-n-j'));
    [$y2, $m2, $d2] = explode('-', $end->format('Y-n-j'));
    return ($y2 - $y1) * 12 + $m2 - $m1 - ($d2 < $d1 ? 1 : 0);
}`],
    matches_text: [['same_value', 'wildcard'], r`// Lookup comparison: ignores case, and * ? work as wildcards in text
function matches_text($value, $wanted): bool
{
    if (is_string($value) && is_string($wanted) && strpbrk($wanted, '*?~') !== false) {
        return preg_match('/^' . wildcard($wanted) . '$/isuD', $value) === 1;
    }
    return same_value($value, $wanted);
}`],
    in_order: [[], r`// True when $a <= $b; text ignores case, and text never compares with numbers
function in_order($a, $b): bool
{
    if ($a === null || $b === null || is_string($a) !== is_string($b)) {
        return false;
    }
    return is_string($a) ? strcmp(mb_strtolower($a), mb_strtolower($b)) <= 0 : $a <= $b;
}`],
    vlookup: [['matches_text', 'in_order'], r`function vlookup($value, array $table, int $column, bool $approximate = true)
{
    $found = null;
    foreach ($table as $row) {
        if ($approximate) {
            $found = in_order($row[0], $value) ? $row : $found;
        } elseif (matches_text($row[0], $value)) {
            $found = $row;
            break;
        }
    }
    if ($found === null) {
        throw new \RuntimeException('#N/A');
    }
    if ($column > count($found)) {
        throw new \OutOfRangeException('#REF!');
    }
    return $found[$column - 1];
}`],
    xlookup: [['same_value'], r`function xlookup($value, array $lookupRange, array $returnRange, ...$ifNotFound)
{
    foreach ($lookupRange as $i => $v) {
        if (same_value($v, $value)) {
            return $returnRange[$i];
        }
    }
    if (!$ifNotFound) {
        throw new \RuntimeException('#N/A');
    }
    return $ifNotFound[0] instanceof \Closure ? $ifNotFound[0]() : $ifNotFound[0];
}`],
    match_pos: [['matches_text', 'in_order'], r`function match_pos($value, array $range, int $matchType = 1): int
{
    $position = 0;
    foreach (array_values($range) as $i => $v) {
        if ($matchType === 0) {
            if (matches_text($v, $value)) {
                $position = $i + 1;
                break;
            }
        } elseif ($matchType > 0 ? in_order($v, $value) : in_order($value, $v)) {
            $position = $i + 1;
        }
    }
    if ($position === 0) {
        throw new \RuntimeException('#N/A');
    }
    return $position;
}`],
    index_of: [[], r`function index_of(array $range, int $row, int $column = 1)
{
    $values = $range[$row - 1] ?? null;
    if (!isset($range[$row - 1]) && !array_key_exists($row - 1, $range)) {
        throw new \OutOfRangeException('#REF!');
    }
    return is_array($values) ? $values[$column - 1] : $values;
}`],
  },
};
