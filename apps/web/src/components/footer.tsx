import React from "react";

export const Footer: React.FC = () => {
  return (
    <footer className="bg-background border-t border-hairline py-6 px-margin-page flex justify-between items-center gap-4 text-xs font-label-sm text-ink-muted mt-auto z-40">
      <span className="font-label-md text-label-md text-primary font-bold">CodeReviewer.ai</span>
      <a
        href="https://github.com/Abnet-Melaku1/code-reviewer"
        target="_blank"
        rel="noreferrer"
        className="hover:text-primary transition-colors"
      >
        Source code on GitHub
      </a>
    </footer>
  );
};
