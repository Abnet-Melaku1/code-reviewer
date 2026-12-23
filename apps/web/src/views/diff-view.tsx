import React from "react";
import type { DiffFile, DiffLine } from "@codereviewer/shared";
import type { ReviewComment } from "../store";
import { highlightCode } from "../utils/syntax";

/** Identifies a line across the whole pull request; a line number alone repeats in every file. */
export function lineKey(path: string, side: "left" | "right", line: number): string {
  return `${path}:${side}:${line}`;
}

const ROW_CLASS: Record<DiffLine["kind"], string> = {
  add: "syntax-diff-add",
  delete: "syntax-diff-remove",
  context: "",
};
const TEXT_CLASS: Record<DiffLine["kind"], string> = {
  add: "text-severity-nit",
  delete: "text-severity-must-fix",
  context: "text-on-surface",
};
const MARKER: Record<DiffLine["kind"], string> = { add: "+", delete: "-", context: " " };
const GUTTER = "w-12 shrink-0 text-right pr-3 py-1 text-ink-muted select-none border-r border-hairline/30 font-code-md text-xs";

interface DiffFileViewProps {
  file: DiffFile;
  comments: ReviewComment[];
  hoveredLine: string | null;
  hoveredCommentId: number | null;
  setHoveredLine: (key: string | null) => void;
}

export function DiffFileView({ file, comments, hoveredLine, hoveredCommentId, setHoveredLine }: DiffFileViewProps): React.ReactElement {
  const commented = new Map(comments.map((c) => [lineKey(c.path, c.side, c.line), c.id]));

  return (
    <section id={`file-${file.path}`} className="mb-10 scroll-mt-20">
      <div className="mb-3 flex items-center justify-between gap-4">
        <h3 className="font-code-md text-xs font-semibold text-ink-primary break-all m-0">
          {file.previousPath && <span className="text-ink-muted">{file.previousPath} → </span>}
          {file.path}
        </h3>
        <span className="font-code-md text-xs text-ink-muted bg-surface-container px-2 py-0.5 rounded whitespace-nowrap">
          {file.status !== "modified" && `${file.status} · `}+{file.additions} -{file.deletions}
        </span>
      </div>

      <div className="bg-surface-raised border border-hairline rounded-lg overflow-hidden manuscript-shadow">
        {file.hunks.length === 0 && (
          <p className="p-4 m-0 text-sm italic text-ink-muted">{file.binary ? "Binary file, not shown." : "No text changes."}</p>
        )}
        <div className="overflow-x-auto custom-scrollbar">
          <div className="w-max min-w-full">
            {file.hunks.map((hunk) => (
              <React.Fragment key={hunk.header}>
                <div className="px-4 py-1 bg-primary-fixed-dim/20 font-code-md text-xs text-primary whitespace-pre">{hunk.header}</div>
                {hunk.lines.map((line, index) => {
                  const side = line.kind === "delete" ? "left" : "right";
                  const key = lineKey(file.path, side, (line.newLine ?? line.oldLine)!);
                  const commentId = commented.get(key);
                  const isActive = hoveredLine === key || (commentId !== undefined && commentId === hoveredCommentId);
                  return (
                    <div
                      key={index}
                      className={`flex items-stretch border-b border-hairline/10 ${ROW_CLASS[line.kind]} ${isActive ? "bg-primary-fixed/40" : ""}`}
                      onMouseEnter={() => setHoveredLine(key)}
                      onMouseLeave={() => setHoveredLine(null)}
                    >
                      <div className={GUTTER}>{line.oldLine}</div>
                      <div className={`${GUTTER} ${commentId !== undefined ? "font-bold text-primary" : ""}`}>{line.newLine}</div>
                      <div className={`whitespace-pre px-4 py-1 font-code-md text-[13px] ${TEXT_CLASS[line.kind]}`}>
                        <span className="opacity-40 select-none mr-1">{MARKER[line.kind]}</span>
                        {highlightCode(line.text)}
                      </div>
                    </div>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
