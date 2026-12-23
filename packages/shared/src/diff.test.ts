import { describe, expect, it } from 'vitest';
import { parseDiff } from './diff.js';

const diff = (...lines: string[]) => lines.join('\n') + '\n';

describe('parseDiff', () => {
  it('numbers both sides across several hunks', () => {
    const [file] = parseDiff(
      diff(
        'diff --git a/a.ts b/a.ts', 'index 1..2 100644', '--- a/a.ts', '+++ b/a.ts',
        '@@ -1,3 +1,4 @@', ' one', '-two', '+TWO', '+extra', ' three',
        '@@ -10 +11 @@ function x()', '-old', '+new',
      ),
    );
    expect(file).toMatchObject({ path: 'a.ts', status: 'modified', additions: 3, deletions: 2 });
    expect(file?.hunks[0]?.lines).toEqual([
      { kind: 'context', oldLine: 1, newLine: 1, text: 'one' },
      { kind: 'delete', oldLine: 2, newLine: null, text: 'two' },
      { kind: 'add', oldLine: null, newLine: 2, text: 'TWO' },
      { kind: 'add', oldLine: null, newLine: 3, text: 'extra' },
      { kind: 'context', oldLine: 3, newLine: 4, text: 'three' },
    ]);
    expect(file?.hunks[1]?.lines[1]).toMatchObject({ newLine: 11, text: 'new' });
  });

  it('does not mistake changed content for file markers', () => {
    const files = parseDiff(
      diff(
        'diff --git a/q.sql b/q.sql', '--- a/q.sql', '+++ b/q.sql',
        '@@ -1,2 +1,2 @@', '--- a comment', '-@@ -1 +1 @@', '+++ b/other', '+diff --git a/x b/x',
      ),
    );
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ path: 'q.sql', additions: 2, deletions: 2 });
    expect(files[0]?.hunks[0]?.lines[0]?.text).toBe('-- a comment');
  });

  it('handles added, deleted, renamed and binary files', () => {
    const files = parseDiff(
      diff(
        'diff --git a/new.ts b/new.ts', 'new file mode 100644', '--- /dev/null', '+++ b/new.ts', '@@ -0,0 +1 @@', '+hi', '\\ No newline at end of file',
        'diff --git a/gone.ts b/gone.ts', 'deleted file mode 100644', '--- a/gone.ts', '+++ /dev/null', '@@ -1 +0,0 @@', '-bye',
        'diff --git a/old name.ts b/new name.ts', 'similarity index 100%', 'rename from old name.ts', 'rename to new name.ts',
        'diff --git a/logo.png b/logo.png', 'Binary files a/logo.png and b/logo.png differ',
      ),
    );
    expect(files.map((f) => [f.path, f.status, f.binary])).toEqual([
      ['new.ts', 'added', false],
      ['gone.ts', 'deleted', false],
      ['new name.ts', 'renamed', false],
      ['logo.png', 'modified', true],
    ]);
    expect(files[2]?.previousPath).toBe('old name.ts');
  });

  it('decodes paths with spaces and quoted non-ASCII characters', () => {
    const files = parseDiff(
      diff(
        'diff --git a/my file.ts b/my file.ts', '--- a/my file.ts\t', '+++ b/my file.ts\t', '@@ -1 +1 @@', '-a', '+b',
        'diff --git "a/caf\\303\\251.ts" "b/caf\\303\\251.ts"', '--- "a/caf\\303\\251.ts"', '+++ "b/caf\\303\\251.ts"', '@@ -1 +1 @@', '-a', '+b',
      ),
    );
    expect(files.map((f) => f.path)).toEqual(['my file.ts', 'café.ts']);
  });

  it('returns nothing for an empty diff', () => {
    expect(parseDiff('')).toEqual([]);
  });
});
