import { execFile } from 'node:child_process';
import { access, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Answers the GitHub questions of a review from a local clone, so a run needs no token and hits no rate limit. */
export class LocalGitHub {
  private constructor(readonly directory: string) {}

  /** Downloads the two commits once. The checkout is left at the base, which is what the index would hold. */
  static async prepare(cache: string, id: string, repository: string, baseSha: string, headSha: string): Promise<LocalGitHub> {
    const local = new LocalGitHub(join(cache, id));
    const exists = await access(join(local.directory, 'ready')).then(() => true, () => false);
    if (!exists) {
      await mkdir(local.directory, { recursive: true });
      await local.git('init', '--quiet');
      await local.git('fetch', '--quiet', '--depth', '1', `https://github.com/${repository}.git`, baseSha, headSha);
      await local.git('update-ref', '--no-deref', 'HEAD', baseSha);
      await mkdir(join(local.directory, 'ready'));
    }
    return local;
  }

  get cloneUrl(): string {
    return `file://${this.directory.replaceAll('\\', '/')}`;
  }

  async installationToken(): Promise<undefined> {}

  getDiff(_repository: unknown, baseSha: string, headSha: string): Promise<string> {
    return this.git('diff', '--no-ext-diff', '--no-color', baseSha, headSha);
  }

  getFile(_repository: unknown, path: string, commitSha: string): Promise<string> {
    return this.git('show', `${commitSha}:${path}`);
  }

  async getFileShas(_repository: unknown, commitSha: string): Promise<Map<string, string>> {
    const entries = (await this.git('ls-tree', '-r', '-z', commitSha)).split('\0').filter(Boolean);
    return new Map(entries.map((entry) => [entry.slice(entry.indexOf('\t') + 1), entry.split(/\s/, 3)[2] ?? '']));
  }

  private async git(...args: string[]): Promise<string> {
    const { stdout } = await run('git', args, { cwd: this.directory, maxBuffer: 256 * 1024 * 1024 });
    return stdout;
  }
}
