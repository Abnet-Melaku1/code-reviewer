import { describe, expect, it } from 'vitest';
import { chunkCode } from './chunker.js';

const names = async (...args: Parameters<typeof chunkCode>) =>
  (await chunkCode(...args)).map((c) => [c.symbolKind, c.symbolName, c.startLine, c.endLine]);

describe('chunkCode', () => {
  it('splits Python by class, method and function', async () => {
    const code = 'import os\n\nclass Cart:\n    def total(self):\n        return 1\n\ndef main():\n    pass\n';
    expect(await names(code, 'python', 'a.py')).toEqual([
      ['class', 'Cart', 3, 5],
      ['method', 'Cart.total', 4, 5],
      ['function', 'main', 7, 8],
    ]);
  });
  it('splits TypeScript, including arrow functions and exported types', async () => {
    const code = 'export interface Item { id: number }\nexport class Cart {\n  total(): number {\n    return 1;\n  }\n}\nexport const save = async () => {\n  return 2;\n};\n';
    expect(await names(code, 'typescript', 'a.ts')).toEqual([
      ['other', 'Item', 1, 1],
      ['class', 'Cart', 2, 6],
      ['method', 'Cart.total', 3, 5],
      ['function', 'save', 7, 9],
    ]);
  });
  it('parses JSX', async () => {
    expect(await names('export function App() {\n  return <div>hi</div>;\n}\n', 'typescript', 'App.tsx')).toEqual([['function', 'App', 1, 3]]);
  });
  it('uses overlapping windows without a grammar or without symbols', async () => {
    const lines = Array.from({ length: 95 }, (_, i) => `line ${i + 1}`).join('\n');
    expect(await names(lines, 'go', 'a.go')).toEqual([['block', null, 1, 50], ['block', null, 41, 90], ['block', null, 81, 95]]);
    expect(await names('export default { a: 1 };', 'typescript', 'c.ts')).toEqual([['block', null, 1, 1]]);
  });
  it('splits a symbol that is too long to embed whole', async () => {
    const body = Array.from({ length: 300 }, (_, i) => `    x = ${i}`).join('\n');
    const chunks = await chunkCode(`def big():\n${body}\n`, 'python', 'a.py');
    expect(chunks.length).toBeGreaterThan(5);
    expect(new Set(chunks.map((c) => c.symbolName))).toEqual(new Set(['big']));
    expect(chunks.at(-1)?.endLine).toBe(301);
  });
  it('ignores blank files', async () => {
    expect(await chunkCode('\n  \n', 'python', 'a.py')).toEqual([]);
  });
});
