import { FormulaError, parse } from './src/parser.js';
import { generate, render, supported } from './src/generate.js';
import { generateSql, renderSql } from './src/sql.js';

const LANGUAGES = { js: 'js', javascript: 'js', py: 'py', python: 'py', php: 'php', sql: 'sql' };
const DIALECTS = { mysql: 'mysql', mariadb: 'mysql', postgresql: 'postgresql', postgres: 'postgresql', sqlserver: 'sqlserver', mssql: 'sqlserver' };

export function convert(formula, options = {}) {
  const lang = LANGUAGES[String(options.to ?? 'js').toLowerCase()];
  if (!lang) throw new TypeError(`Unknown language "${options.to}". Use js, python, php or sql.`);
  const dialect = DIALECTS[String(options.dialect ?? 'mysql').toLowerCase()];
  if (!dialect) throw new TypeError(`Unknown SQL dialect "${options.dialect}". Use mysql, postgresql or sqlserver.`);
  const opts = { ...options, lang, dialect, mode: options.expressionOnly ? 'expression' : 'function' };
  const ast = parse(formula);
  const g = lang === 'sql' ? generateSql(ast, opts) : generate(ast, opts);
  return {
    code: lang === 'sql' ? renderSql(g, opts) : render(g, opts),
    expression: g.expression,
    inputs: g.inputs,
    warnings: g.warnings,
    unsupported: g.unsupported,
  };
}

export const supportedFunctions = supported();
export { parse, FormulaError };
