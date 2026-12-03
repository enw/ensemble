import path from 'node:path';
import { Language, Parser, type Node } from 'web-tree-sitter';

/**
 * The outline of a source file: its top-level functions, classes, constants and types, each with the lines and the
 * exact stretch of text it occupies. It comes from a real parse (tree-sitter, run as WebAssembly inside this process),
 * so the PM can be told what a file defines and the Engineer can replace one definition instead of a whole file.
 * JavaScript and TypeScript only; a file in another language, or one that does not parse, has no outline.
 */
export type OutlineSymbol = {
  kind: 'function' | 'class' | 'const' | 'interface' | 'type' | 'enum' | 'exports'; name: string; exported: boolean;
  /** First and last line, counted from 1, and the matching offsets into the text. A comment directly above belongs to the symbol. */
  line: number; endLine: number; start: number; end: number;
  /** A class's methods. */
  members?: string[];
};

const javascript = 'tree-sitter-javascript/tree-sitter-javascript.wasm';
const typescript = 'tree-sitter-typescript/tree-sitter-typescript.wasm';
const grammars: Record<string, string> = {
  '.js': javascript, '.mjs': javascript, '.cjs': javascript, '.jsx': javascript,
  '.ts': typescript, '.mts': typescript, '.cts': typescript, '.tsx': 'tree-sitter-typescript/tree-sitter-tsx.wasm',
};
const kinds: Record<string, OutlineSymbol['kind']> = {
  function_declaration: 'function', generator_function_declaration: 'function', class_declaration: 'class', abstract_class_declaration: 'class',
  interface_declaration: 'interface', type_alias_declaration: 'type', enum_declaration: 'enum',
};
const MAX_MEMBERS = 12;

let started: Promise<void> | undefined;
const languages = new Map<string, Promise<Language>>();
function language(grammar: string): Promise<Language> {
  started ??= Parser.init();
  if (!languages.has(grammar)) languages.set(grammar, started.then(() => Language.load(require.resolve(grammar))));
  return languages.get(grammar)!;
}

/** Whether a file is in a language that can be outlined. */
export const outlined = (file: string) => path.extname(file) in grammars;

const valueKind = (value: Node | null): OutlineSymbol['kind'] => value && ['arrow_function', 'function_expression', 'generator_function'].includes(value.type) ? 'function' : value?.type === 'class' ? 'class' : 'const';

/** What one top-level statement defines, if it defines one named thing. */
function defined(statement: Node): Pick<OutlineSymbol, 'kind' | 'name' | 'members'> | undefined {
  const node = statement.type === 'export_statement' ? statement.childForFieldName('declaration') : statement;
  if (!node) return undefined;
  const name = node.childForFieldName('name')?.text;
  if (kinds[node.type] && name) {
    const members = node.childForFieldName('body')?.namedChildren.flatMap((member) => member?.type === 'method_definition' ? [member.childForFieldName('name')?.text ?? ''] : []).filter(Boolean);
    return { kind: kinds[node.type], name, ...(kinds[node.type] === 'class' && members?.length ? { members: members.slice(0, MAX_MEMBERS) } : {}) };
  }
  if (node.type === 'lexical_declaration' || node.type === 'variable_declaration') {
    const [declarator, ...others] = node.namedChildren.filter((child) => child?.type === 'variable_declarator');
    const variable = declarator?.childForFieldName('name');
    return declarator && !others.length && variable?.type === 'identifier' ? { kind: valueKind(declarator.childForFieldName('value')), name: variable.text } : undefined;
  }
  // CommonJS: `exports.name = …` and `module.exports.name = …`.
  const assignment = node.type === 'expression_statement' ? node.namedChildren[0] : undefined;
  const left = assignment?.type === 'assignment_expression' ? assignment.childForFieldName('left') : undefined;
  // The CommonJS list of exports is a definition too: adding a function usually means adding its name here.
  if (left?.text === 'module.exports') return { kind: 'exports', name: 'module.exports' };
  if (left?.type === 'member_expression' && ['exports', 'module.exports'].includes(left.childForFieldName('object')?.text ?? '')) {
    const property = left.childForFieldName('property')?.text;
    return property ? { kind: valueKind(assignment!.childForFieldName('right')), name: property } : undefined;
  }
  return undefined;
}

/** The file's outline, or nothing when its language is not supported or the text does not parse cleanly. */
export async function outline(file: string, text: string): Promise<OutlineSymbol[] | undefined> {
  const grammar = grammars[path.extname(file)];
  if (!grammar) return undefined;
  const loaded = await language(grammar);
  const parser = new Parser();
  parser.setLanguage(loaded);
  const tree = parser.parse(text);
  try {
    if (!tree || tree.rootNode.hasError) return undefined;
    const statements = tree.rootNode.namedChildren.filter((child): child is Node => !!child);
    return statements.flatMap((statement, index) => {
      const symbol = defined(statement);
      if (!symbol) return [];
      // Comments on the lines directly above are part of the symbol: its documentation moves and is replaced with it.
      let first = statement;
      for (let above = statements[index - 1], i = index - 1; above?.type === 'comment' && above.endPosition.row === first.startPosition.row - 1; above = statements[--i]) first = above;
      const exported = statement.type === 'export_statement' || (statement.type === 'expression_statement' && symbol.kind !== 'exports');
      return [{ ...symbol, exported, line: first.startPosition.row + 1, endLine: statement.endPosition.row + 1, start: first.startIndex, end: statement.endIndex }];
    });
  } finally {
    tree?.delete();
    parser.delete();
  }
}

/** One symbol as a short phrase: `export function send (12-40)`, `class Queue { push, pop } (3-20)`. */
export const describeSymbol = ({ kind, name, exported, line, endLine, members }: OutlineSymbol) =>
  `${exported ? 'export ' : ''}${kind === 'exports' ? name : `${kind} ${name}`}${members ? ` { ${members.join(', ')} }` : ''} (${line === endLine ? line : `${line}-${endLine}`})`;
