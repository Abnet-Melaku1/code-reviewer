import { countTokens } from 'gpt-tokenizer/encoding/cl100k_base';
import { createRequire } from 'node:module';
import { Language as Grammar, type Node, Parser } from 'web-tree-sitter';
import type { Language, SymbolKind } from '../core/schema.js';

export interface Chunk {
  symbolKind: SymbolKind;
  symbolName: string | null;
  startLine: number;
  endLine: number;
  content: string;
  tokenCount: number;
}

const WINDOW_LINES = 50;
const WINDOW_OVERLAP = 10;
/** Longer symbols are split, so one huge class cannot exceed the embedding model's input limit. */
const MAX_SYMBOL_LINES = 200;
const MAX_CHUNK_CHARACTERS = 16_000;

const resolve = createRequire(import.meta.url).resolve;
const GRAMMARS = {
  python: 'tree-sitter-python/tree-sitter-python.wasm',
  typescript: 'tree-sitter-typescript/tree-sitter-typescript.wasm',
  tsx: 'tree-sitter-typescript/tree-sitter-tsx.wasm',
};
const SYMBOLS: Record<string, SymbolKind> = {
  class_definition: 'class',
  class_declaration: 'class',
  abstract_class_declaration: 'class',
  function_definition: 'function',
  function_declaration: 'function',
  generator_function_declaration: 'function',
  method_definition: 'method',
  interface_declaration: 'other',
  type_alias_declaration: 'other',
  enum_declaration: 'other',
};
const FUNCTION_VALUES = new Set(['arrow_function', 'function_expression']);

const parsers = new Map<keyof typeof GRAMMARS, Promise<Parser>>();
let runtime: Promise<void> | undefined;

function parserFor(grammar: keyof typeof GRAMMARS): Promise<Parser> {
  let parser = parsers.get(grammar);
  if (!parser) {
    parser = (async () => {
      await (runtime ??= Parser.init());
      return new Parser().setLanguage(await Grammar.load(resolve(GRAMMARS[grammar])));
    })();
    parsers.set(grammar, parser);
  }
  return parser;
}

function grammarFor(language: Language, path: string): keyof typeof GRAMMARS | undefined {
  if (language === 'python') return 'python';
  if (language === 'typescript') return path.endsWith('.tsx') ? 'tsx' : 'typescript';
  if (language === 'javascript') return 'tsx'; // a superset of JavaScript and JSX
  return undefined;
}

function toChunk(lines: string[], startLine: number, endLine: number, symbolKind: SymbolKind, symbolName: string | null): Chunk[] {
  const content = lines.slice(startLine - 1, endLine).join('\n').slice(0, MAX_CHUNK_CHARACTERS);
  if (!content.trim()) return [];
  return [{ symbolKind, symbolName, startLine, endLine, content, tokenCount: countTokens(content) }];
}

function windows(lines: string[], from: number, to: number, kind: SymbolKind, name: string | null): Chunk[] {
  const chunks: Chunk[] = [];
  for (let start = from; start <= to; start += WINDOW_LINES - WINDOW_OVERLAP) {
    const end = Math.min(start + WINDOW_LINES - 1, to);
    chunks.push(...toChunk(lines, start, end, kind, name));
    if (end === to) break;
  }
  return chunks;
}

function symbolOf(node: Node): { kind: SymbolKind; name: string | null } | undefined {
  const kind = SYMBOLS[node.type];
  if (kind) return { kind, name: node.childForFieldName('name')?.text ?? null };
  // const save = async () => { ... }
  if (node.type === 'variable_declarator' && FUNCTION_VALUES.has(node.childForFieldName('value')?.type ?? '')) {
    return { kind: 'function', name: node.childForFieldName('name')?.text ?? null };
  }
  return undefined;
}

function collect(node: Node, lines: string[], parentClass: string | null, chunks: Chunk[]): void {
  const symbol = symbolOf(node);
  let nextParent = parentClass;
  if (symbol) {
    const isMethod = parentClass !== null && (symbol.kind === 'function' || symbol.kind === 'method');
    const kind = isMethod ? 'method' : symbol.kind;
    const name = isMethod && symbol.name ? `${parentClass}.${symbol.name}` : symbol.name;
    const start = node.startPosition.row + 1;
    const end = node.endPosition.row + 1;
    chunks.push(...(end - start >= MAX_SYMBOL_LINES ? windows(lines, start, end, kind, name) : toChunk(lines, start, end, kind, name)));
    if (symbol.kind === 'class') nextParent = symbol.name;
    // Helpers nested in a function are already part of its chunk.
    else return;
  }
  for (const child of node.namedChildren) if (child) collect(child, lines, nextParent, chunks);
}

/** Splits a file by symbol where we have a grammar, and by overlapping windows where we do not. */
export async function chunkCode(content: string, language: Language, path: string): Promise<Chunk[]> {
  const lines = content.split(/\r?\n/);
  const grammar = grammarFor(language, path);
  if (grammar) {
    const tree = (await parserFor(grammar)).parse(content);
    if (tree) {
      const chunks: Chunk[] = [];
      collect(tree.rootNode, lines, null, chunks);
      tree.delete();
      if (chunks.length > 0) return chunks;
    }
  }
  return windows(lines, 1, lines.length, 'block', null);
}
