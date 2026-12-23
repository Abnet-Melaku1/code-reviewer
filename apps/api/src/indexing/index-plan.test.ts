import { describe, expect, it } from 'vitest';
import { parseTree } from './checkout.js';
import { planIndex } from './index.service.js';

const file = (path: string, blobSha: string) => ({ path, blobSha, language: 'typescript' as const });

describe('planIndex', () => {
  const stored = [{ path: 'same.ts', blobSha: '1' }, { path: 'edited.ts', blobSha: '1' }, { path: 'gone.ts', blobSha: '1' }];
  const current = [file('same.ts', '1'), file('edited.ts', '2'), file('new.ts', '3')];

  it('embeds only new and changed files, and clears edited and removed ones', () => {
    const plan = planIndex(current, stored, false);
    expect(plan.toEmbed.map((f) => f.path)).toEqual(['edited.ts', 'new.ts']);
    expect(plan.toDelete).toEqual(['edited.ts', 'gone.ts']);
  });
  it('does nothing when nothing changed', () => {
    expect(planIndex([file('same.ts', '1')], [{ path: 'same.ts', blobSha: '1' }], false)).toEqual({ toEmbed: [], toDelete: [] });
  });
  it('replaces everything on a full run', () => {
    const plan = planIndex(current, stored, true);
    expect(plan.toEmbed).toHaveLength(3);
    expect(plan.toDelete).toHaveLength(3);
  });
});

it('parseTree keeps regular source files only', () => {
  const entries = [
    '100644 blob aaa     120\tsrc/a file.ts', '100755 blob bbb      10\ttool.py', '120000 blob ccc      11\tlink.ts',
    '160000 commit ddd       -\tsubmodule', '100644 blob eee      10\tnode_modules/x/i.js', '100644 blob fff  900000\thuge.js', '100644 blob ggg      10\tREADME.md',
  ];
  expect(parseTree(entries.join('\0') + '\0').map((f) => [f.path, f.language, f.blobSha])).toEqual([
    ['src/a file.ts', 'typescript', 'aaa'],
    ['tool.py', 'python', 'bbb'],
  ]);
});
