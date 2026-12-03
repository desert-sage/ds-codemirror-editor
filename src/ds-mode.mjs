// SPDX-FileCopyrightText: 2026 Dan Finster and the Desert Sage Contributors
// SPDX-License-Identifier: BSD-4-Clause OR AGPL-3.0-or-later
// DS syntax highlighting for CodeMirror. The token vocabulary is DS's
// Pygments lexer's (`ds_lexer`).
import { StreamLanguage } from '@codemirror/language';

const DECLARATIONS = new Set([
  'schema', 'rule', 'service', 'const', 'connection', 'unit', 'series',
  'accumulator', 'ring_buffer', 'import', 'from', 'use', 'let', 'hold',
]);

const KEYWORDS = new Set([
  'scope', 'explicit', 'logical', 'ttl', 'activation', 'ambient', 'sampled',
  'retained', 'tolerance', 'all_time', 'sliding', 'tumbling', 'decay', 'sample',
  'exact', 'confidence', 'delta', 'bound', 'deterministic', 'persist', 'none',
  'by', 'dimension', 'scalar', 'storage', 'base', 'label', 'alias', 'formula',
  'pair', 'inverting', 'implicit', 'to_base', 'from_base', 'fx_pair', 'to',
  'via', 'field', 'kwarg', 'default', 'literal', 'required', 'response',
  'hydration', 'hydrates', 'max_window', 'max_limit', 'filter_fields',
  'websocket', 'after', 'cooldown', 'debounce', 'critical', 'normal',
  'background', 'no', 'within', 'then', 'latest', 'on', 'timeout', 'error',
  'where', 'as',
]);

const OPERATOR_WORDS = new Set(['or', 'and', 'not', 'in', 'contains', 'overlaps']);
// [LLEX.9.1.4]
const ACTIONS = new Set([
  'log', 'emit', 'publish', 'call', 'cache', 'cache_delete',
  'record_event',
]);
const TYPES = new Set(['Int', 'Float', 'String', 'Bool', 'Json']);
const CONSTANTS = new Set(['true', 'false']);

// A unit literal: a number welded to a unit symbol, optionally through `_`.
const UNIT = /^[0-9][0-9_]*(\.[0-9][0-9_]*)?([eE][+-]?[0-9]+)?_?[a-zA-Zµ°ΩÅ][a-zA-Z0-9_µ°ΩÅ]*/;
const NUMBER = /^[0-9][0-9_]*(\.[0-9][0-9_]*)?([eE][+-]?[0-9]+)?/;
// A DS name: XID_Start or `_`, then XID_Continue ([LNAM.2]).
const IDENT = /^[\p{XID_Start}_]\p{XID_Continue}*/u;
// A schema's name starts with a capital, in any script that has case.
const CAPITAL = /^[\p{Lu}\p{Lt}]/u;

export const dsLanguage = StreamLanguage.define({
  name: 'ds',
  token(stream) {
    if (stream.eatSpace()) return null;

    if (stream.match('#')) { stream.skipToEnd(); return 'comment'; }

    if (stream.match('"""')) {
      while (!stream.eol()) { if (stream.match('"""')) return 'docString'; stream.next(); }
      return 'docString';
    }
    if (stream.match(/^"(\\.|[^"\\])*"/)) return 'string';
    if (stream.match(/^"/)) { stream.skipToEnd(); return 'string'; }

    if (stream.match(UNIT)) return 'unit';
    if (stream.match(NUMBER)) return 'number';

    if (stream.match('->')) return 'keyword';

    const id = stream.match(IDENT);
    if (id) {
      const w = id[0];
      if (DECLARATIONS.has(w)) return 'definitionKeyword';
      if (OPERATOR_WORDS.has(w)) return 'operatorKeyword';
      if (ACTIONS.has(w)) return 'macroName';
      if (TYPES.has(w)) return 'typeName';
      if (CONSTANTS.has(w)) return 'bool';
      if (KEYWORDS.has(w)) return 'keyword';
      if (CAPITAL.test(w)) return 'typeName';   // schema names
      return 'variableName';
    }

    if (stream.match(/^[=<>!]=|^[<>]|^[-+*/%]|^[:,.()[\]{}]/)) return 'operator';
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: '#' } },
});
