/** A line of a hunk. Line numbers are 1-based and null on the side where the line does not exist. */
export interface DiffLine {
  kind: 'context' | 'add' | 'delete';
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  newStart: number;
  lines: DiffLine[];
}

export interface DiffFile {
  /** The current path, or the old one for a deleted file. */
  path: string;
  previousPath: string | null;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  binary: boolean;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const ESCAPES: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 };

/** Git quotes paths with special characters C-style, writing non-ASCII as octal UTF-8 bytes. */
function unquote(path: string): string {
  if (!path.startsWith('"')) return path;
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  for (const [token, octal, escape] of path.slice(1, -1).matchAll(/\\([0-7]{3})|\\(.)|[^\\]+/g)) {
    if (octal) bytes.push(parseInt(octal, 8));
    else if (escape) bytes.push(ESCAPES[escape] ?? escape.charCodeAt(0));
    else bytes.push(...encoder.encode(token));
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** Reads the path of a `---`/`+++` line. Git appends a tab when the path contains spaces. */
function markerPath(raw: string): string | null {
  const path = unquote(raw.replace(/\t$/, ''));
  return path === '/dev/null' ? null : path.slice(2);
}

/** `diff --git a/x b/x`: both paths are equal unless it is a rename, which has its own lines. */
function headerPath(line: string): string {
  const rest = line.slice('diff --git '.length);
  if (rest.startsWith('"')) return unquote(rest.slice(0, (rest.length - 1) / 2)).slice(2);
  return rest.slice(2, (rest.length - 1) / 2);
}

/** Parses `git diff` output. Hunk bodies are read by the counts in their header, so content that
 *  looks like a diff marker (a deleted `-- comment` prints as `--- comment`) is never misread. */
export function parseDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  const lines = diff.split('\n');
  let file: DiffFile | undefined;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i++] ?? '';
    if (line.startsWith('diff --git ')) {
      file = { path: headerPath(line), previousPath: null, status: 'modified', binary: false, additions: 0, deletions: 0, hunks: [] };
      files.push(file);
      continue;
    }
    if (!file) continue;

    if (line.startsWith('new file mode')) file.status = 'added';
    else if (line.startsWith('deleted file mode')) file.status = 'deleted';
    else if (line.startsWith('rename from ')) {
      file.status = 'renamed';
      file.previousPath = unquote(line.slice('rename from '.length));
    } else if (line.startsWith('rename to ')) file.path = unquote(line.slice('rename to '.length));
    else if (line.startsWith('Binary files ') || line === 'GIT binary patch') file.binary = true;
    else if (line.startsWith('--- ')) file.path = markerPath(line.slice(4)) ?? file.path;
    else if (line.startsWith('+++ ')) file.path = markerPath(line.slice(4)) ?? file.path;

    const match = HUNK_HEADER.exec(line);
    if (!match) continue;
    let oldLine = Number(match[1]);
    let newLine = Number(match[3]);
    let oldLeft = Number(match[2] ?? 1);
    let newLeft = Number(match[4] ?? 1);
    const hunk: DiffHunk = { header: line, oldStart: oldLine, newStart: newLine, lines: [] };
    file.hunks.push(hunk);

    while ((oldLeft > 0 || newLeft > 0) && i < lines.length) {
      const body = lines[i++] ?? '';
      const text = body.slice(1);
      if (body.startsWith('+')) {
        hunk.lines.push({ kind: 'add', oldLine: null, newLine: newLine++, text });
        file.additions++;
        newLeft--;
      } else if (body.startsWith('-')) {
        hunk.lines.push({ kind: 'delete', oldLine: oldLine++, newLine: null, text });
        file.deletions++;
        oldLeft--;
      } else if (!body.startsWith('\\')) {
        hunk.lines.push({ kind: 'context', oldLine: oldLine++, newLine: newLine++, text });
        oldLeft--;
        newLeft--;
      }
    }
  }
  return files;
}
