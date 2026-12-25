import React from "react";
import { type Convention, type IndexStats, type Repository } from "../store";
import { RepoSidebar } from "../components/repo-sidebar";

const LANGUAGE_NAMES: Record<string, string> = { typescript: "TypeScript", javascript: "JavaScript" };
const languageName = (name: string) => LANGUAGE_NAMES[name] ?? name[0]!.toUpperCase() + name.slice(1);

function indexFacts(repo: Repository, stats: IndexStats | undefined): [string, string][] {
  return [
    ["Source files", stats?.files.toLocaleString() ?? "…"],
    ["Code sections", stats?.chunks.toLocaleString() ?? "…"],
    ["Languages", stats ? stats.languages.map((l) => languageName(l.language)).join(", ") || "None yet" : "…"],
    ["Default branch", repo.default_branch],
    ["Indexed commit", repo.indexed_commit_sha?.slice(0, 7) ?? "Not yet"],
    ["Last indexed", repo.last_indexed_at ? new Date(repo.last_indexed_at).toLocaleDateString(undefined, { dateStyle: "medium" }) : "Not yet"],
  ];
}

interface CodebaseKnowledgeProps {
  activeRepo: Repository | undefined;
  indexStats: IndexStats | undefined;
  activeRepoConventions: Convention[];
  toggleConvention: (id: number) => void;
  togglePostingEnabled: (id: number) => void;
  repos: Repository[];
  activeRepoId: number;
  onRepoSelect: (id: number) => void;
  newRepoOwner: string;
  setNewRepoOwner: (owner: string) => void;
  newRepoName: string;
  setNewRepoName: (name: string) => void;
  newRepoBranch: string;
  setNewRepoBranch: (branch: string) => void;
  handleAddRepo: (e: React.FormEvent) => void;
}

export const CodebaseKnowledge: React.FC<CodebaseKnowledgeProps> = ({
  activeRepo,
  indexStats,
  activeRepoConventions,
  toggleConvention,
  togglePostingEnabled,
  repos,
  activeRepoId,
  onRepoSelect,
  newRepoOwner,
  setNewRepoOwner,
  newRepoName,
  setNewRepoName,
  newRepoBranch,
  setNewRepoBranch,
  handleAddRepo,
}) => {
  return (
    <div className="flex-grow flex flex-col md:flex-row w-full">
      {/* Left Sidebar */}
      <RepoSidebar
        repos={repos}
        activeRepoId={activeRepoId}
        onRepoSelect={onRepoSelect}
        newRepoOwner={newRepoOwner}
        setNewRepoOwner={setNewRepoOwner}
        newRepoName={newRepoName}
        setNewRepoName={setNewRepoName}
        newRepoBranch={newRepoBranch}
        setNewRepoBranch={setNewRepoBranch}
        handleAddRepo={handleAddRepo}
      />

      {/* Main Content Area */}
      <main className="flex-1 p-margin-page max-w-5xl mx-auto overflow-y-auto custom-scrollbar">
        {activeRepo ? (
          <>
            <header className="mb-12 flex justify-between items-start gap-4">
              <div>
                <h1 className="font-headline-lg text-headline-lg italic mb-2">
                  What I know about {activeRepo.name}.
                </h1>
                <p className="font-body-lg text-body-lg text-ink-muted leading-relaxed">
                  Reviews use the indexed code and your active rules as evidence.
                </p>
              </div>

              <div className="flex items-center gap-2 px-4 py-2 border border-hairline bg-paper-base rounded shrink-0">
                <span className="font-label-sm text-[11px] text-ink-muted uppercase tracking-wider">GitHub posting:</span>
                <label className="toggle-switch">
                  <input
                    type="checkbox"
                    checked={activeRepo.posting_enabled}
                    onChange={() => togglePostingEnabled(activeRepo.id)}
                  />
                  <span className="slider"></span>
                </label>
              </div>
            </header>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Bento Grid: Active Conventions */}
              <div className="lg:col-span-8 space-y-6">
                <div className="flex items-center justify-between border-b border-hairline pb-3">
                  <h3 className="font-headline-md text-headline-md font-semibold">Conventions</h3>
                  <span className="font-label-sm text-xs text-ink-muted">{activeRepoConventions.filter((c) => c.is_active).length} active</span>
                </div>

                {activeRepoConventions.length === 0 ? (
                  <div className="bg-surface-raised border border-hairline rounded-lg p-12 text-center text-ink-muted italic">
                    No conventions yet. Add your own under House Style.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {activeRepoConventions.map((conv) => (
                      <div key={conv.id} className="bg-surface-raised border border-hairline rounded-lg p-5 manuscript-shadow flex flex-col gap-4">
                        <div className="flex justify-between items-start gap-2">
                          <h4 className="font-label-md text-sm font-bold text-ink-primary leading-tight">{conv.name}</h4>
                          <label className="toggle-switch">
                            <input
                              type="checkbox"
                              checked={conv.is_active}
                              onChange={() => toggleConvention(conv.id)}
                            />
                            <span className="slider"></span>
                          </label>
                        </div>
                        <p className="font-body-md text-xs text-ink-muted flex-grow italic leading-relaxed">
                          "{conv.description}"
                        </p>
                        <p className="m-0 text-[10px] text-ink-muted border-t border-hairline/30 pt-3">
                          {conv.source === "user_defined" ? "Written by you" : "Starter rule"}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-4 p-6 border border-hairline bg-surface-warm rounded-lg">
                <h4 className="font-label-sm text-ink-muted uppercase tracking-widest mb-4">Index</h4>
                <dl className="m-0 space-y-3">
                  {indexFacts(activeRepo, indexStats).map(([label, value]) => (
                    <div key={label} className="flex justify-between items-end gap-4 border-b border-hairline pb-2">
                      <dt className="font-body-md text-ink-muted text-sm italic">{label}</dt>
                      <dd className="m-0 font-label-md text-sm text-primary font-bold text-right">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col justify-center items-center py-24 text-ink-muted italic bg-surface-raised border border-hairline rounded-lg">
            Please register a repository to view codebase knowledge
          </div>
        )}
      </main>
    </div>
  );
};
