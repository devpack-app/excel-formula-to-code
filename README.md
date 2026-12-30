# excel-formula-to-code

Turns an Excel or Google Sheets formula into JavaScript, Python, PHP or SQL that you can read, review and paste into your project. No dependencies, works in Node.js and the browser, with a command line tool and TypeScript types.

```sh
npx excel-formula-to-code '=IF(AND(B2>=1000,C2="VIP"),B2*0.9,B2)' --to python -n B2=amount -n C2=tier
```

```python
def calculate(amount, tier):
    return amount * 0.9 if amount >= 1000 and tier == 'VIP' else amount
```

The output has no runtime library. When Excel behaves differently from your language (rounding, `MOD` with negative numbers, `SUMIFS` criteria, wildcards), the small helper functions it needs are written above your function.

**Try it online:** the same converter runs in the browser on devpack, for [JavaScript](https://devpack.app/excel-formula-to-javascript), [Python](https://devpack.app/excel-formula-to-python), [PHP](https://devpack.app/excel-formula-to-php) and [SQL](https://devpack.app/excel-formula-to-sql).

## Examples

**One formula, four languages**

```
=IFERROR(VLOOKUP(A2,Products!A:C,3,FALSE)*B2,0)
```

```js
function calculate(sku, products, qty) {
  return ifError(() => vlookup(sku, products, 3, false) * qty, 0);
}
```

```python
def calculate(sku, products, qty):
    return if_error(lambda: vlookup(sku, products, 3, False) * qty, 0)
```

```php
function calculate($sku, $products, $qty)
{
    return if_error(fn() => vlookup($sku, $products, 3, false) * $qty, 0);
}
```

```sql
SELECT
  COALESCE((SELECT products.price FROM products WHERE products.sku = orders.sku LIMIT 1) * qty, 0) AS result
FROM orders;
```

(The JavaScript, Python and PHP versions also include the `vlookup` and `ifError` helpers, left out here.)

**SUMIFS as a conditional aggregate**

```
=SUMIFS(D2:D100,B2:B100,"North",C2:C100,">=1000")
```

```sql
SELECT
  SUM(CASE WHEN region = 'North' AND qty >= 1000 THEN amount ELSE 0 END) AS result
FROM sales;
```

## Install

```sh
npm install excel-formula-to-code
```

## Library

```js
import { convert } from 'excel-formula-to-code';

const result = convert('=SUMIFS(D2:D100,B2:B100,"North",C2:C100,">=1000")', {
  to: 'sql',
  dialect: 'postgresql',
  table: 'sales',
  names: { D: 'amount', B: 'region', C: 'qty' },
});

result.code;        // the whole function or SELECT statement
result.expression;  // only the expression
result.inputs;      // [{ ref: 'D', name: 'amount', kind: 'column' }, …]
result.warnings;    // differences from Excel that matter for this formula
result.unsupported; // functions it could not translate, empty when the code is complete
```

| Option | Default | What it does |
| --- | --- | --- |
| `to` | `'js'` | `'js'`, `'python'`, `'php'` or `'sql'` |
| `dialect` | `'mysql'` | `'mysql'`, `'postgresql'` or `'sqlserver'` |
| `names` | `{}` | Names for the inputs: `{ B2: 'price', 'C2:C9': 'amounts' }`. For SQL, column letters and sheet names work too: `{ B: 'price', 'Products!C': 'cost', Products: 'catalog' }` |
| `dates` | `[]` | Cells or columns that hold dates, such as `['E', 'L2']` (see [Dates](#dates)) |
| `ignoreCase` | `false` | Compare text with `=` the way Excel does, without case |
| `functionName` | `'calculate'` | Name of the generated function |
| `table` | from the formula, or `my_table` | Table name for SQL |
| `expressionOnly` | `false` | Leave out the function or the `SELECT` |

A formula that cannot be read throws a `FormulaError` with a `position`. `supportedFunctions` lists the Excel functions it knows.

## Command line

```sh
npx excel-formula-to-code '=SUM(B2:B9)*1.2' --to php
npx excel-formula-to-code '=TODAY()-E2' --to sql --dialect sqlserver --table orders -n E=ordered_at
npx excel-formula-to-code --to python --expression < formulas.txt
```

Use single quotes: in bash and PowerShell, `$A$1` inside double quotes is read as a variable. The code goes to stdout and the notes to stderr. `--json` prints everything, `--help` lists the options.

## How it is tested

I put 549 formulas into a real copy of Excel 2016, over a sheet with awkward data: negative numbers, blanks, text that looks like a number, leap days, wildcard characters and mixed columns. The tests run the generated code on the same data and compare the results, value by value.

| Output | Ran on | Same result as Excel |
| --- | --- | --- |
| JavaScript | Node.js 24 | 546 of 547 |
| Python | 3.15 | 545 of 547 |
| PHP | 7.4 and 8.1 | 546 of 547 |
| SQL, MySQL dialect | MySQL 5.7 and MariaDB 10.3 | 474 of 510 |
| SQL, SQL Server dialect | SQL Server 2008 | 403 of 435 |
| SQL, PostgreSQL dialect | PostgreSQL 19 (PGlite) | 433 of 512 |

- The two formulas missing from the first rows use `SUMSQ` and `PMT`, which are not translated. For SQL, 37 to 39 formulas are not translated.
- Every mismatch is listed with its reason in [`test/known.mjs`](test/known.mjs). A large group in SQL comes from one test column that mixes numbers, text and `TRUE`, which a database column can't hold.
- PostgreSQL has the most mismatches because it is the strictest. It compares two text columns with case (20 formulas), doesn't accept a number as a condition, and stops the query on `SQRT(-1)` or on text that isn't a number.
- 75 more SQL Server formulas use `CONCAT`, `FORMAT`, `TRY_CAST`, `EOMONTH`, `STRING_AGG` or `OFFSET … FETCH`. My test server is too old for those, so that output is **not verified**.
- Excel 2016 has no `XLOOKUP`, `IFS`, `SWITCH`, `TEXTJOIN`, `CONCAT`, `LET`, `MAXIFS` or `MINIFS`. For those, Excel calculated an equivalent formula built from older functions.

Run `npm test`. Python and PHP are used when they are installed, and [`test/sql.mjs`](test/sql.mjs) explains how to connect a database.

## Supported functions

- **Logic:** AND, CHOOSE, FALSE, IF, IFERROR, IFNA, IFS, ISBLANK, ISERR, ISERROR, ISEVEN, ISNA, ISNUMBER, ISODD, ISTEXT, LET, NOT, OR, SWITCH, TRUE, XOR
- **Totals and statistics:** AVERAGE, AVERAGEIF, AVERAGEIFS, COUNT, COUNTA, COUNTBLANK, COUNTIF, COUNTIFS, LARGE, MAX, MAXIFS, MEDIAN, MIN, MINIFS, PRODUCT, RANK, RANK.EQ, SMALL, STDEV, STDEV.P, STDEV.S, STDEVP, SUM, SUMIF, SUMIFS, SUMPRODUCT, VAR, VAR.P, VAR.S, VARP
- **Math:** ABS, CEILING, CEILING.MATH, EXP, FLOOR, FLOOR.MATH, INT, LN, LOG, LOG10, MOD, PI, POWER, QUOTIENT, RAND, RANDBETWEEN, ROUND, ROUNDDOWN, ROUNDUP, SIGN, SQRT, TRUNC
- **Text:** CHAR, CONCAT, CONCATENATE, EXACT, FIND, LEFT, LEN, LOWER, MID, PROPER, REPLACE, REPT, RIGHT, SEARCH, SUBSTITUTE, TEXT, TEXTJOIN, TRIM, UPPER, VALUE
- **Dates:** DATE, DATEDIF, DAY, DAYS, EDATE, EOMONTH, MONTH, NOW, TODAY, WEEKDAY, YEAR
- **Lookup:** INDEX, MATCH, VLOOKUP, XLOOKUP

Structured references (`Sales[Amount]`, `[@Price]`), other sheets, array constants, commas or semicolons between arguments, and operators with Excel's own precedence (`=-2^2` is 4) work too.

An unknown function is kept as a call, marked with a `TODO` comment and returned in `unsupported`.

**Not in SQL:** `ISTEXT`; `ISNUMBER` on a plain cell; `MATCH` on its own; `INDEX` with row numbers; `SUBSTITUTE` with an instance number; `SEARCH` with wildcards inside a longer text; `AND` or `OR` over a range; running ranges such as `SUM($C$2:C2)`, which are window functions in SQL. `MEDIAN` and `PROPER` work in the PostgreSQL dialect only.

## Limits

- **One formula at a time.** It does not open `.xlsx` files, follow references to other formulas or build a dependency graph.
- **Case.** Excel's `=` ignores case. The default output uses `===`, `==` or `=` because it is easier to read. Set `ignoreCase` to match Excel. Lookups and `SUMIFS` criteria ignore case in JavaScript, Python and PHP; in SQL your collation decides. In the PostgreSQL dialect, `ignoreCase` covers comparisons with a fixed text; for two columns, use `LOWER()` or a case-insensitive collation.
- **TEXT** understands formats such as `0.00`, `#,##0`, `0%`, `$#,##0.00` and `yyyy-mm-dd`, not every custom format.
- **SQL works on columns.** A cell is a column of the current row and a range is the whole column, so add a `WHERE` clause if the table has rows outside the range. Cells from different rows need `LAG()` or `LEAD()`.
- **Lookups in SQL need unique keys.** When a key appears twice, Excel takes the first row (the last one in an approximate match), but SQL can return either. Keep the lookup column unique, or add an `ORDER BY` on a column that holds the row order. The converter adds a note to `warnings` for these formulas.
- **Cells that already hold an error.** `IFERROR` and `ISERROR` catch errors that happen inside the formula, not error values you pass in. The text `"#N/A"` is treated like any other text, so `IFERROR(A2,0)` returns it and `SUM` skips it. Check for error values before you call the generated code.
- **Errors in SQL are NULL.** `IFERROR` becomes `COALESCE`, and an `IF` without an else value gives `NULL` instead of `FALSE`.
- **Decimals in SQL.** Store prices as `DECIMAL`. MySQL rounds a `DOUBLE` of 1.005 down, Excel rounds it up.
- **Dates before March 1, 1900.** Excel counts February 29, 1900, a day that never existed. The generated code uses the real calendar, so a difference that crosses that day is one lower than in Excel, and weekdays before it are one day later.
- **Small differences.** `REPT` with a negative count gives empty text instead of an error, and in Python a date plus half a day loses the half day.

Check generated code before it handles money, like any other code you didn't write yourself.

### Dates

Dates are `Date`, `datetime.date` and `DateTime` objects, not serial numbers. The converter recognizes a date from the functions around it, such as `YEAR(A2)`, `EDATE(A2,1)` or `TODAY()-A2`. It can't see it in `=A2-B2` or `=A2+30`, so say it: `dates: ['A2', 'B2']`, or `--dates A2,B2`.

## How it compares

I looked for something that did this before writing it. These do related jobs, and may suit you better:

| Package | What it does |
| --- | --- |
| [excel-formula](https://www.npmjs.com/package/excel-formula) | Formats formulas and converts them to JavaScript and C#. Its README says the generated JavaScript needs function definitions from a library such as Formula.js. |
| [fast-formula-parser](https://www.npmjs.com/package/fast-formula-parser), [hyperformula](https://www.npmjs.com/package/hyperformula) | Calculate formulas at run time. They know many more functions. Use one of these if your users type the formulas. |
| [pycel](https://pypi.org/project/pycel/), [formulas](https://pypi.org/project/formulas/) | Python libraries that turn whole workbooks into something you can calculate in Python. Use one of these for a complete spreadsheet model. |

This package is for the other case: you want the logic of a formula as source code, in your language, and don't want to ship a spreadsheet engine with it.

## License

MIT
