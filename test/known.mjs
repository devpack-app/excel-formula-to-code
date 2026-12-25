// Differences from Excel that are expected, with the reason. The README lists them under "Limits".
const digits = 'how a number looks as text is up to the server', stops = 'SQL Server stops the query on a negative number';
const count = { 'REPT("*",K2)': 'a negative count gives an error in Excel' };

const sql = {
  'IF(C2>5,1)': 'IF without an else value gives NULL',
  'IF(C2>5,"a")&"-"': 'IF without an else value gives NULL',
  'MOD(C2,K2)': 'floating point: 1000 is a multiple of 0.1 here',
  'TRIM(J2)': 'SQL TRIM keeps repeated spaces inside the text',
  'LEN(TRIM(J2))': 'SQL TRIM keeps repeated spaces inside the text',
  'IF(LEN(TRIM(J2))=0,"blank",TRIM(J2))': 'SQL TRIM keeps repeated spaces inside the text',
  'ISNUMBER(SEARCH("EXAMPLE",H2))': 'an empty cell is NULL, so the test gives NULL instead of FALSE',
  'IFNA(C2/K2,"na")': 'every error is NULL, so IFNA also catches a division by zero',
  'MAX($A$2:$A$8)': 'MAX works on text in SQL',
  'LEFT(A2,1)&"."&MID(A2,FIND(" ",A2)+1,1)&"."': 'the failed FIND is NULL and is skipped when text is joined',
  'E2&""': 'a date in text stays a date, Excel shows its serial number',
  ...count,
};
export const KNOWN = {
  js: count,
  py: { ...count, 'E2+C2': 'a Python date has no time of day, so the half day is lost' },
  php: count,
  mysql: {
    ...sql,
    'VALUE(I2)': 'MySQL turns text that is not a number into 0',
    'IFERROR(VALUE(MID(I2,4,3)),0)': 'MySQL turns text that is not a number into 0',
    '1/3&""': 'MySQL prints 4 decimals for 1/3',
    'IFERROR(C2/K2,"")&""': digits,
    'D2*1000000&""': digits,
    'C2&D2': digits,
    'C2&" x "&D2&" = "&C2*D2': digits,
    'F2&""': 'MySQL stores TRUE as 1',
  },
  sqlserver: {
    ...sql,
    'PRODUCT($K$3:$K$8)': 'EXP(SUM(LOG(x))) works for positive numbers only',
    'SQRT(C2)': stops, 'LN(D2)': stops, 'LOG10(C2)': stops, 'LOG(C2)': stops, 'LOG(C2,2)': stops, 'LOG(C2,3)': stops,
    'XLOOKUP(I2,Products!$A$2:$A$6,Products!$C$2:$C$6,"missing")': 'a numeric column cannot be mixed with a text fallback',
    'LEN(J2)-LEN(SUBSTITUTE(J2," ",""))': 'LEN ignores spaces at the end in SQL Server',
    'SUM($A$2:$A$8)': 'SUM needs a numeric column',
  },
};
// A database column has one type; column G holds numbers, text and TRUE
export const mixedColumn = f => (/\$?G\$?\d/.test(f.replace(/"[^"]*"/g, '')) ? 'column G mixes numbers, text and TRUE' : undefined);
