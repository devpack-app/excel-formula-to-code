// The workbook every formula is checked against. {d:'2024-01-15'} is a date, null is an empty cell.
const d = s => ({ d: s });
export const COLS = 'ABCDEFGHIJKL';
export const DATA = [
  //  name          region   qty   price        date             active  mixed   email               code       text               divisor  date 2
  ['Ann Lee',      'North',  10,   2.5,         d('2024-01-15'), true,   5,      'ann@example.com',  'AB-123',  ' hello  world ',  0,       d('2024-03-31')],
  ["bob o'neil",   'south',  3,    1.005,       d('2023-12-31'), false,  'five', 'BOB@test.org',     'CD-9',    "it's 2nd",        4,       d('2024-01-31')],
  ['Čapek',        'North',  -7,   0.285,       d('2024-02-29'), true,   null,   '#tag',             'X-',      'one two two',     -2,      d('2023-02-28')],
  ['DAN',          'East',   1000, -2.5,        d('2022-07-04'), false,  true,   'dan@example.com',  'no dash', 'ab',              0.1,     d('2022-07-04')],
  ['eve',          'NORTH',  0,    1234567.891, d('2024-12-31'), true,   -3.5,   null,               'EF-45-6', '100%',            3,       d('2025-01-01')],
  ['Ann Lee',      'West*',  15.5, 0.1,         d('2021-03-01'), false,  '5',    'x@example.com',    '(1)',     '[x] $& two',      7,       d('2020-02-29')],
  ['Z',            'south',  3,    99.995,      d('2000-02-28'), true,   0,      'a_b%c',            'GH-07',   'C:\\temp\\two',   -0.5,    d('1999-12-31')],
];
export const PRODUCTS = [
  ['AB-123', 'Widget', 9.99],
  ['CD-9', 'Gadget', 19.5],
  ['EF-45-6', 'Thing', 5],
  ['gh-07', 'Star', 1],
  ['zz', 'Last', 0],
];
export const TIERS = [[0, 0.05], [10, 0.1], [100, 0.2], [1000, 0.3]];
export const FIRST = 2, LAST = 8;
