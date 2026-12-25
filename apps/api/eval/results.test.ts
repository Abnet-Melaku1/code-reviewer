import { expect, it } from 'vitest';
import { type CaseResult, score } from './results.js';

const item = (...verdicts: CaseResult['findings'][number]['verdict'][]): CaseResult => ({
  id: 'x', bug_line: 1, summary: null, tokens_in: 0, tokens_out: 0, error: null,
  findings: verdicts.map((verdict) => ({ path: 'a.ts', line: 1, side: 'right', severity: 'must_fix', body: 'b', verdict, reason: null })),
});

it('counts a bug once, however many findings describe it', () => {
  const cases = [item('known_bug', 'known_bug', 'false_alarm'), item('valid'), item()];
  expect(score({ model: 'm', cases })).toEqual({ cases: 3, caught: 1, findings: 4, correct: 3, falseAlarms: 1 });
});

it('refuses to score findings nobody has checked', () => {
  expect(() => score({ model: 'm', cases: [item('valid', null)] })).toThrow('1 findings have no verdict');
});
