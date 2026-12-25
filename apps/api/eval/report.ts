import { readFile } from 'node:fs/promises';
import { resultsSchema, score } from './results.js';

// Prints the score of a judged run: eval:report [file]
const path = process.argv[2] ?? new URL('./results/latest.json', import.meta.url);
const results = resultsSchema.parse(JSON.parse(await readFile(path, 'utf8')));
const total = score(results);
for (const item of results.cases) {
  const count = (verdict: string) => item.findings.filter((finding) => finding.verdict === verdict).length;
  const outcome = item.error ? 'FAILED' : count('known_bug') > 0 ? 'caught' : 'missed';
  console.log(`${outcome.padEnd(7)} ${item.id.padEnd(28)} other valid ${count('valid')}, false alarms ${count('false_alarm')}`);
}
const tokens = results.cases.reduce((sum, item) => ({ in: sum.in + item.tokens_in, out: sum.out + item.tokens_out }), { in: 0, out: 0 });
console.log(`\n${results.model}: caught ${total.caught} of ${total.cases} known bugs. ${total.correct} of ${total.findings} findings were right, ${total.falseAlarms} were false alarms.`);
console.log(`${tokens.in} input and ${tokens.out} output tokens.`);
