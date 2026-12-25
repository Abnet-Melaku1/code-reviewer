import { z } from 'zod';

export const casesSchema = z.array(
  z.object({
    id: z.string(),
    repository: z.string(),
    introduced_by: z.url(),
    fixed_by: z.url(),
    base_sha: z.string(),
    head_sha: z.string(),
    bug: z.object({ path: z.string(), code: z.string(), description: z.string() }),
  }),
);

/** Set by hand after reading or running the reviewed code, never by the model under test. */
const VERDICTS = ['known_bug', 'valid', 'false_alarm'] as const;

export const resultsSchema = z.object({
  model: z.string(),
  cases: z.array(
    z.object({
      id: z.string(),
      bug_line: z.number(),
      summary: z.string().nullable(),
      tokens_in: z.number(),
      tokens_out: z.number(),
      error: z.string().nullable(),
      findings: z.array(
        z.object({
          path: z.string(),
          line: z.number(),
          side: z.string(),
          severity: z.string(),
          body: z.string(),
          verdict: z.enum(VERDICTS).nullable(),
          reason: z.string().nullable(),
        }),
      ),
    }),
  ),
});
export type Results = z.infer<typeof resultsSchema>;
export type CaseResult = Results['cases'][number];

export interface Score {
  cases: number;
  caught: number;
  findings: number;
  correct: number;
  falseAlarms: number;
}

export function score(results: Results): Score {
  const findings = results.cases.flatMap((item) => item.findings);
  const unjudged = findings.filter((finding) => finding.verdict === null).length;
  if (unjudged > 0) throw new Error(`${unjudged} findings have no verdict yet`);
  const falseAlarms = findings.filter((finding) => finding.verdict === 'false_alarm').length;
  return {
    cases: results.cases.length,
    // Several comments on the same bug still count as one catch.
    caught: results.cases.filter((item) => item.findings.some((finding) => finding.verdict === 'known_bug')).length,
    findings: findings.length,
    correct: findings.length - falseAlarms,
    falseAlarms,
  };
}
