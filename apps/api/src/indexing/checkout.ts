import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import type { Language } from '../core/schema.js';

const run = promisify(execFile);
const GIT_TIMEOUT_MS = 5 * 60_000;
const MAX_FILE_BYTES = 500_000;
const VENDORED = new Set(['node_modules', 'vendor', 'dist', 'build', '__pycache__', '.venv']);
const LANGUAGE_BY_EXTENSION: Record<string, Language> = {
  '.py': 'python', '.ts': 'typescript', '.tsx': 'typescript', '.mts': 'typescript', '.cts': 'typescript',
  '.js': 'javascript', '.jsx': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
  '.go': 'go', '.rs': 'rust', '.java': 'java',
};

export interface SourceFile {
  path: string;
  language: Language;
  blobSha: string;
}

/** Parses `git ls-tree -r -l -z`. Only regular files count: a symlink could point outside the checkout. */
export function parseTree(output: string): SourceFile[] {
  return output.split('\0').flatMap((entry) => {
    const match = /^100(?:644|755) blob (\S+) +(\d+)\t([^]+)$/.exec(entry);
    if (!match) return [];
    const [, blobSha = '', size, path = ''] = match;
    const language = LANGUAGE_BY_EXTENSION[extname(path).toLowerCase()];
    if (!language || Number(size) > MAX_FILE_BYTES || path.split('/').some((part) => VENDORED.has(part))) return [];
    return [{ path, language, blobSha }];
  });
}

export class Checkout {
  private constructor(private readonly directory: string) {}

  /** Downloads only the newest commit of the default branch. Dispose of it when done. */
  static async clone(url: string, token?: string): Promise<Checkout> {
    const directory = await mkdtemp(join(tmpdir(), 'codereviewer-'));
    // Passed through the environment because command arguments are visible to every process.
    const auth = token
      ? {
          GIT_CONFIG_COUNT: '1',
          GIT_CONFIG_KEY_0: 'http.extraHeader',
          GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`,
        }
      : {};
    try {
      await run('git', ['clone', '--quiet', '--depth', '1', '-c', 'core.symlinks=false', '-c', 'core.autocrlf=false', '--', url, directory], {
        timeout: GIT_TIMEOUT_MS,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...auth },
      });
      return new Checkout(directory);
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }

  async commitSha(): Promise<string> {
    return (await this.git('rev-parse', 'HEAD')).trim();
  }

  async sourceFiles(): Promise<SourceFile[]> {
    return parseTree(await this.git('ls-tree', '-r', '-l', '-z', 'HEAD'));
  }

  /** Undefined for binary content behind a source file extension. */
  async read(path: string): Promise<string | undefined> {
    const content = await readFile(join(this.directory, path), 'utf8');
    return content.includes('\0') ? undefined : content;
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await rm(this.directory, { recursive: true, force: true, maxRetries: 3 });
  }

  private async git(...args: string[]): Promise<string> {
    const { stdout } = await run('git', args, { cwd: this.directory, timeout: GIT_TIMEOUT_MS, maxBuffer: 256 * 1024 * 1024 });
    return stdout;
  }
}
