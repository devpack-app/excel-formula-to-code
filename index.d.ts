export type Language = 'js' | 'javascript' | 'py' | 'python' | 'php' | 'sql';
export type Dialect = 'mysql' | 'mariadb' | 'postgresql' | 'postgres' | 'sqlserver' | 'mssql';

export interface ConvertOptions {
  /** Output language. Default 'js'. */
  to?: Language;
  /** SQL dialect. Default 'mysql'. Only used when `to` is 'sql'. */
  dialect?: Dialect;
  /**
   * Names for inputs, by reference: `{ B2: 'price', 'C2:C9': 'amounts' }`.
   * For SQL these are column names; a column letter (`{ B: 'price' }`) works too, and a sheet name can be given its table name.
   */
  names?: Record<string, string>;
  /**
   * References or column letters that hold dates: `['E', 'L2']`. Dates are detected from functions such as YEAR and EDATE;
   * list them here when the formula alone does not show it, as in `A2-B2`.
   */
  dates?: string[];
  /** Compare text without case, like Excel's `=` does. Default false: `===`, `==` and `=` are easier to read. */
  ignoreCase?: boolean;
  /** Name of the generated function. Default 'calculate'. */
  functionName?: string;
  /** Table name for SQL. Default: the sheet or table in the formula, else 'my_table'. */
  table?: string;
  /** Return the expression (with the helper functions it needs) instead of a whole function or SELECT statement. */
  expressionOnly?: boolean;
}

export interface Input {
  /** The reference in the formula, e.g. 'B2', 'C2:C9' or 'Products!A:C'. */
  ref: string;
  /** The parameter or column name in the generated code. */
  name: string;
  /** What to pass: one value, a list, or a table as a list of rows. SQL inputs are columns. */
  kind: 'cell' | 'list' | 'table' | 'column';
}

export interface ConvertResult {
  /** The complete code: helper functions and a function, or a SELECT statement. */
  code: string;
  /** Only the expression, without helper functions. */
  expression: string;
  /** The cells, ranges and columns the code reads, in the order of the parameters. */
  inputs: Input[];
  /** Differences from Excel that matter for this formula. */
  warnings: string[];
  /** Functions that could not be translated. Empty when the code is complete. */
  unsupported: string[];
}

/**
 * Converts an Excel formula to code. The leading `=` is optional.
 * @throws {FormulaError} when the formula cannot be read
 */
export function convert(formula: string, options?: ConvertOptions): ConvertResult;

/** Excel functions with a translation to JavaScript, Python and PHP. SQL covers most of them. */
export const supportedFunctions: string[];

/** The syntax tree that `convert` works on. Its shape may change between versions. */
export function parse(formula: string): unknown;

export class FormulaError extends Error {
  /** Index in the formula where reading stopped. */
  position?: number;
}
