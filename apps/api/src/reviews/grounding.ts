import type { DiffHunk } from '@codereviewer/shared';
import type { Evidence, Finding } from './prompt.js';

export type GroundedCitation =
  | { kind: 'diff_hunk'; diffRef: string }
  | { kind: 'code_chunk'; codeChunkId: number }
  | { kind: 'convention'; conventionId: number };

export interface GroundedComment {
  filePath: string;
  line: number;
  side: Finding['side'];
  severity: Finding['severity'];
  body: string;
  suggestedPatch: string | null;
  citations: GroundedCitation[];
}

const unique = (ids: number[]) => [...new Set(ids)];

/** Drops findings on lines that are not in the hunk, and citations of evidence the model was never given. */
export function groundFindings(path: string, hunk: DiffHunk, evidence: Evidence, findings: Finding[]): GroundedComment[] {
  const lines = {
    right: new Set(hunk.lines.map((line) => line.newLine)),
    left: new Set(hunk.lines.filter((line) => line.kind === 'delete').map((line) => line.oldLine)),
  };
  const chunkIds = new Set(evidence.chunks.map((chunk) => chunk.id));
  const conventionIds = new Set(evidence.conventions.map((rule) => rule.id));

  return findings
    .filter((finding) => finding.body.trim() !== '' && lines[finding.side].has(finding.line))
    .map((finding) => ({
      filePath: path,
      line: finding.line,
      side: finding.side,
      severity: finding.severity,
      body: finding.body.trim(),
      // Deleted code has nothing left to replace.
      suggestedPatch: finding.side === 'right' ? finding.suggested_patch : null,
      citations: [
        { kind: 'diff_hunk', diffRef: `${path}#${finding.side === 'left' ? 'L' : 'R'}${finding.line}` },
        ...unique(finding.chunk_ids).filter((id) => chunkIds.has(id)).map((codeChunkId) => ({ kind: 'code_chunk' as const, codeChunkId })),
        ...unique(finding.convention_ids).filter((id) => conventionIds.has(id)).map((conventionId) => ({ kind: 'convention' as const, conventionId })),
      ],
    }));
}
