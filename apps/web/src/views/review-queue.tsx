import React, { useState } from "react";
import { type PullRequest } from "../store";

// A merged pull request is closed too, as on GitHub.
const FILTERS = [
  { label: "All", matches: () => true },
  { label: "Open", matches: (pr: PullRequest) => pr.state === "open" },
  { label: "Closed", matches: (pr: PullRequest) => pr.state !== "open" },
];

interface ReviewQueueProps {
  activeRepoPrs: PullRequest[];
  setSelectedPrId: (id: number | null) => void;
}

export const ReviewQueue: React.FC<ReviewQueueProps> = ({
  activeRepoPrs,
  setSelectedPrId,
}) => {
  const [filter, setFilter] = useState(FILTERS[0]!);
  const shown = activeRepoPrs.filter(filter.matches);

  return (
    <main className="flex-1 pt-8 pb-12 px-margin-page max-w-4xl mx-auto w-full">
      <header className="mb-12">
        <h1 className="font-headline-lg text-headline-lg text-ink-primary mb-2">The Review Queue</h1>
        <p className="font-body-md text-body-md text-ink-muted">Refining code into literature. Select a PR to review.</p>
      </header>

      <div className="flex justify-between items-center mb-6 border-b border-hairline pb-4">
        <div className="flex gap-6">
          {FILTERS.map((option) => (
            <button
              key={option.label}
              aria-pressed={option === filter}
              onClick={() => setFilter(option)}
              className={`font-label-sm text-label-sm uppercase tracking-wider cursor-pointer ${option === filter ? "text-primary font-bold border-b border-primary" : "text-ink-muted hover:text-primary"}`}
            >
              {option.label}
            </button>
          ))}
        </div>
        <span className="font-label-sm text-xs text-ink-muted">{shown.length} {shown.length === 1 ? "pull request" : "pull requests"}</span>
      </div>

      {shown.length === 0 ? (
        <div className="bg-surface-raised border border-hairline rounded-lg p-16 text-center text-ink-muted italic">
          {activeRepoPrs.length === 0 ? "No pull requests yet." : `No ${filter.label.toLowerCase()} pull requests.`}
        </div>
      ) : (
        <div className="flex flex-col border border-hairline rounded-lg bg-surface-raised overflow-hidden divide-y divide-hairline">
          {shown.map((pr) => (
            <div 
              key={pr.id} 
              className="p-6 hover:bg-surface-container-low cursor-pointer transition-all duration-150 flex items-start justify-between gap-6 group"
              onClick={() => setSelectedPrId(pr.id)}
            >
              <div className="flex-grow min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-label-sm text-[10px] text-ink-muted px-2 py-0.5 bg-surface-container rounded-sm truncate">
                    #{pr.number} · {pr.head_sha.substring(0, 7)}
                  </span>
                  <span className="text-[10px] text-ink-muted">•</span>
                  <span className="font-label-sm text-[10px] text-ink-muted">by @{pr.author}</span>
                </div>
                <h3 className="font-headline-md text-base font-semibold text-ink-primary group-hover:text-primary transition-colors leading-tight mb-2 truncate">
                  {pr.title}
                </h3>
              </div>

              <div className="flex flex-col items-end justify-between shrink-0 min-h-[50px]">
                <span className={`px-2.5 py-0.5 rounded-full font-label-sm text-[10px] uppercase font-bold tracking-tighter ${pr.state === "open" ? "bg-primary-fixed text-primary" : "bg-surface-container text-ink-muted"}`}>
                  {pr.state}
                </span>
                <span className="font-label-sm text-[10px] text-ink-muted italic">Review details</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  );
};
