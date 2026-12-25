import { parseDiff } from '@codereviewer/shared';
import { describe, expect, it } from 'vitest';
import { groundFindings } from './grounding.js';
import { buildPrompt, type Evidence, type Finding, renderHunk, surroundingCode } from './prompt.js';
import { summarize } from './review-runner.js';
import { toGitHubComment } from './reviews.service.js';

const DIFF = `diff --git a/Multimap.java b/Multimap.java
--- a/Multimap.java
+++ b/Multimap.java
@@ -10,4 +10,5 @@
 public class Multimap {
-  // old
+  if (map == null) {
+    throw new NullPointerException();
   this.map = map;
 }
`;
const hunk = parseDiff(DIFF)[0]!.hunks[0]!;
const evidence: Evidence = {
  chunks: [{ id: 10, path: 'Other.java', symbolName: 'Other', startLine: 5, endLine: 7, content: 'checkNotNull(map);' }],
  conventions: [{ id: 20, title: 'Use Preconditions', description: 'Check arguments with it.', exampleCode: null }],
};
const finding = (over: Partial<Finding>): Finding => ({
  line: 12, side: 'right', severity: 'must_fix', body: 'Use checkNotNull.', suggested_patch: 'checkNotNull(map);', chunk_ids: [], convention_ids: [], ...over,
});
const ground = (...findings: Finding[]) => groundFindings('Multimap.java', hunk, evidence, findings);

describe('groundFindings', () => {
  it('keeps the evidence the model was given and always cites the diff', () => {
    expect(ground(finding({ chunk_ids: [10, 10], convention_ids: [20] }))[0]?.citations).toEqual([
      { kind: 'diff_hunk', diffRef: 'Multimap.java#R12' },
      { kind: 'code_chunk', codeChunkId: 10 },
      { kind: 'convention', conventionId: 20 },
    ]);
  });
  it('drops invented evidence but keeps the finding', () => {
    expect(ground(finding({ chunk_ids: [99], convention_ids: [98] }))[0]?.citations).toHaveLength(1);
  });
  it('drops findings outside the diff, on the wrong side, or without text', () => {
    expect(ground(finding({ line: 9 }), finding({ line: 15 }), finding({ side: 'left', line: 12 }), finding({ body: ' ' }))).toEqual([]);
  });
  it('allows a comment on a deleted line, without a suggested patch', () => {
    expect(ground(finding({ side: 'left', line: 11 }))[0]).toMatchObject({ line: 11, suggestedPatch: null });
  });
});

it('shows the model the same line numbers that comments use', () => {
  expect(renderHunk(hunk).split('\n').slice(0, 3)).toEqual(['   10  public class Multimap {', '   11 -  // old', '   11 +  if (map == null) {']);
  const prompt = buildPrompt('Multimap.java', hunk, '    9  package a;', evidence);
  expect(prompt).toContain('[chunk 10] Other.java:5-7');
  expect(prompt).toContain('[convention 20] Use Preconditions');
  expect(prompt).toContain('Surrounding code after the change:\n    9  package a;');
});

it('shows the code around a hunk with its real line numbers', () => {
  const file = Array.from({ length: 200 }, (_, index) => `line ${index + 1}`).join('\n');
  const shown = surroundingCode(file, hunk).split('\n');
  expect([shown[0], shown.at(-1)]).toEqual(['    1  line 1', '   64  line 64']);
});

it('summarises honestly', () => {
  const none = { mustFix: 0, suggestions: 0, nits: 0 };
  expect(summarize(0, 0, none)).toBe('There is no reviewable code in this pull request.');
  expect(summarize(1, 1, none)).toBe('Reviewed 1 change and found no problems.');
  expect(summarize(100, 140, { mustFix: 1, suggestions: 2, nits: 0 })).toBe('Reviewed the first 100 of 140 changes and found 1 must-fix issue, 2 suggestions.');
});

it('formats a comment for GitHub', () => {
  expect(toGitHubComment({ file_path: 'a.ts', line: 3, side: 'right', body: 'Fix.', suggested_patch: 'x' })).toEqual({
    path: 'a.ts', line: 3, side: 'RIGHT', body: 'Fix.\n\n```suggestion\nx\n```',
  });
});
