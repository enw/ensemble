// A file's outline: what it defines and where, from a real parse. No model, no git, no window.
const assert = require('node:assert/strict');
const { outline, outlined, describeSymbol } = require('../dist-electron/outline.js');

(async () => {
  const js = [
    "'use strict';", '// é 🙂 offsets count characters as the text does', '', '/** Adds. */', 'function add(a, b) {', '  return a + b;', '}',
    'const pair = () => 2, other = 3;', 'const twice = async (n) => n * 2;', '// A queue.', '// First in, first out.', 'class Queue { push() {} pop() {} }',
    'export default function main() {}', 'export const limit = 1;', 'module.exports = { add };', 'exports.helper = function () {};', '',
  ].join('\n');
  const symbols = await outline('src/a.js', js);
  assert.deepEqual(symbols.map(describeSymbol), [
    'function add (4-7)', 'function twice (9)', 'class Queue { push, pop } (10-12)', 'export function main (13)', 'export const limit (14)', 'module.exports (15)', 'export function helper (16)',
  ]);
  // A symbol's stretch of text is exact, and takes the comment directly above with it.
  assert.equal(js.slice(symbols[0].start, symbols[0].end), '/** Adds. */\nfunction add(a, b) {\n  return a + b;\n}');
  assert.equal(js.slice(symbols[2].start, symbols[2].end), '// A queue.\n// First in, first out.\nclass Queue { push() {} pop() {} }');

  const tsx = "import x from 'y';\nexport type Props = { a: string };\nexport interface Shape { a: 1 }\nenum Mode { A }\nexport function View({ a }: Props) { return <div>{a}</div>; }\nexport const pick = (n: number) => n;\nabstract class Base { run(): void {} }\n";
  assert.deepEqual((await outline('src/View.tsx', tsx)).map(describeSymbol), ['export type Props (2)', 'export interface Shape (3)', 'enum Mode (4)', 'export function View (5)', 'export function pick (6)', 'class Base { run } (7)']);
  assert.deepEqual((await outline('src/a.ts', 'export const n: number = 1;\n')).map(describeSymbol), ['export const n (1)']);

  // No outline for text that does not parse, or for a language without a grammar.
  assert.equal(await outline('src/a.js', 'function ( {'), undefined);
  assert.equal(await outline('main.py', 'def main(): pass\n'), undefined);
  assert.deepEqual([outlined('a.mjs'), outlined('a.tsx'), outlined('a.py'), outlined('Makefile')], [true, true, false, false]);
  assert.deepEqual(await outline('src/empty.js', ''), []);
  console.log('Outline tests passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
