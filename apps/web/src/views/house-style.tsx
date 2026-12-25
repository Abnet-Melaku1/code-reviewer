import React from "react";
import type { Convention } from "../store";

interface HouseStyleProps {
  newConventionText: string;
  setNewConventionText: (text: string) => void;
  handleApplyConvention: () => void;
  conventions: Convention[];
  repoName: string | undefined;
}

export const HouseStyle: React.FC<HouseStyleProps> = ({
  newConventionText,
  setNewConventionText,
  handleApplyConvention,
  conventions,
  repoName,
}) => {
  return (
    <main className="flex-1 bg-background max-w-5xl mx-auto px-margin-page py-12 overflow-y-auto custom-scrollbar">
      <header className="mb-12">
        <h1 className="font-headline-lg text-headline-lg text-ink-primary mb-2">Teaching Your Conventions</h1>
        <p className="font-body-lg text-body-lg text-ink-muted">Write a rule in plain language, and every review will check for it.</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
        {/* Left Writing Canvas */}
        <div className="lg:col-span-7">
          <section className="bg-surface-raised border border-hairline manuscript-shadow rounded-lg p-8 min-h-[400px] flex flex-col relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-1 bg-primary/20"></div>
            
            <div className="flex justify-between items-center mb-6">
              <span className="font-label-sm text-xs text-ink-muted uppercase tracking-widest">The Manuscript</span>
              <span className="text-[10px] text-primary bg-primary/10 px-2 py-0.5 rounded uppercase font-bold">Rule Editor</span>
            </div>

            <textarea
              className="flex-1 w-full bg-transparent border-none focus:ring-0 font-body-lg text-body-lg text-ink-primary rule-input resize-none outline-none"
              placeholder="E.g., All async functions should have a try/catch block with explicit logging..."
              value={newConventionText}
              onChange={(e) => setNewConventionText(e.target.value)}
            />

            <div className="mt-6 flex justify-between items-center pt-6 border-t border-hairline">
              <span className="font-label-sm text-[11px] text-ink-muted italic">Applies from the next review</span>
              <button 
                onClick={handleApplyConvention}
                disabled={!newConventionText.trim() || !repoName}
                className="bg-primary text-on-primary px-6 py-2 rounded font-label-md text-sm hover:opacity-90 transition-all shadow-sm cursor-pointer disabled:opacity-40 disabled:cursor-default"
              >
                Apply Convention
              </button>
            </div>
          </section>
        </div>

        <section className="lg:col-span-5">
          <h3 className="font-label-sm text-xs text-ink-muted uppercase tracking-wider mb-4">
            Rules{repoName && ` for ${repoName}`}
          </h3>
          {conventions.length === 0 && <p className="text-sm italic text-ink-muted">No rules yet. The first one you add appears here.</p>}
          <ul className="list-none m-0 p-0 space-y-4">
            {conventions.map((rule) => (
              <li key={rule.id} className={`bg-surface-raised border border-hairline rounded-lg p-5 manuscript-shadow ${rule.is_active ? "" : "opacity-50"}`}>
                <p className="m-0 font-body-md text-sm text-ink-primary leading-relaxed">{rule.description}</p>
                <p className="m-0 mt-3 font-label-sm text-[10px] uppercase tracking-wider text-ink-muted">
                  {rule.is_active ? "Checked in every review" : "Turned off"}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
};
