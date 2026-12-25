import React from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchSettings, type Settings as SettingsData, WEBHOOK_URL } from "../store";

interface Status {
  label: string;
  ready: boolean;
  value: string;
  help: React.ReactNode;
}

const Variable = ({ children }: { children: string }) => (
  <code className="font-code-md text-xs text-ink-primary bg-surface-container px-1 py-0.5 rounded">{children}</code>
);

function statuses(settings: SettingsData): Status[] {
  return [
    {
      label: "Review model",
      ready: settings.review_model !== null,
      value: settings.review_model ?? "Demo notes",
      help: settings.review_model ? "Writes the review comments." : <>Set <Variable>LLM_PROVIDER=claude</Variable> to get real reviews.</>,
    },
    {
      label: "Related code search",
      ready: settings.semantic_search,
      value: settings.semantic_search ? "By meaning" : "By matching words",
      help: settings.semantic_search ? "Finds code that does similar things." : <>Set <Variable>EMBEDDINGS_PROVIDER=voyage</Variable> to search by meaning.</>,
    },
    {
      label: "Webhook secret",
      ready: settings.webhook_secret_set,
      value: settings.webhook_secret_set ? "Set" : "Not set",
      help: settings.webhook_secret_set ? "Webhooks with a wrong signature are rejected." : <>Set <Variable>GITHUB_WEBHOOK_SECRET</Variable>. Until then, every webhook is refused.</>,
    },
    {
      label: "GitHub App",
      ready: settings.github_app_set,
      value: settings.github_app_set ? "Connected" : "Not connected",
      help: settings.github_app_set ? "Can read private repositories and post reviews." : <>Set <Variable>GITHUB_APP_ID</Variable> and <Variable>GITHUB_PRIVATE_KEY</Variable>. Public repositories work without them.</>,
    },
  ];
}

export const Settings: React.FC = () => {
  const { data: settings, error } = useQuery<SettingsData>({ queryKey: ["settings"], queryFn: fetchSettings });

  return (
    <main className="flex-grow bg-background max-w-2xl mx-auto px-margin-page py-12 overflow-y-auto custom-scrollbar">
      <header className="mb-10">
        <h1 className="font-headline-lg text-headline-lg text-ink-primary mb-2">Settings</h1>
        <p className="font-body-md text-body-md text-ink-muted">
          These come from <Variable>apps/api/.env</Variable>. Restart the API and the worker after changing them.
        </p>
      </header>

      {error && <p role="alert" className="p-4 border border-hairline rounded-lg text-severity-must-fix">{error.message}</p>}
      {!settings && !error && <p className="italic text-ink-muted">Loading settings...</p>}
      {settings && (
        <dl className="m-0 bg-surface-raised border border-hairline rounded-lg manuscript-shadow divide-y divide-hairline">
          {statuses(settings).map(({ label, ready, value, help }) => (
            <div key={label} className="p-5">
              <div className="flex justify-between items-center gap-4">
                <dt className="font-label-md text-sm font-bold text-ink-primary">{label}</dt>
                <dd className={`m-0 flex items-center gap-2 font-label-md text-sm ${ready ? "text-primary font-bold" : "text-ink-muted"}`}>
                  <span aria-hidden className={`w-2 h-2 shrink-0 rounded-full ${ready ? "bg-primary" : "border border-ink-muted"}`} />
                  {value}
                </dd>
              </div>
              <dd className="m-0 mt-1 text-sm text-ink-muted">{help}</dd>
            </div>
          ))}
        </dl>
      )}

      <section className="mt-10">
        <h2 className="font-headline-md text-headline-md font-semibold mb-2">Webhook address</h2>
        <p className="text-sm text-ink-muted mb-3">
          GitHub sends pull requests here. It can only reach a public address, so a local one needs a tunnel.
        </p>
        <code className="block break-all bg-surface-raised border border-hairline p-4 rounded-lg font-code-md text-sm text-primary select-all">
          {WEBHOOK_URL}
        </code>
      </section>
    </main>
  );
};
