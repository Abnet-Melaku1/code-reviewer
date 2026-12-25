import { SignJWT } from 'jose';
import { createPrivateKey, type KeyObject } from 'node:crypto';
import { z } from 'zod';

/** Stored for a repository that was added by hand. GitHub's install event replaces it with the real number. */
export const NOT_INSTALLED = 0;

export interface RepositoryRef {
  owner: string;
  name: string;
  githubInstallationId: number;
}

export interface NewReviewComment {
  path: string;
  line: number;
  side: 'LEFT' | 'RIGHT';
  body: string;
}

export class GitHubError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const API = 'https://api.github.com';
const TIMEOUT_MS = 20_000;
const tokenSchema = z.object({ token: z.string(), expires_at: z.coerce.date() });
const treeSchema = z.object({ tree: z.array(z.object({ path: z.string(), type: z.string(), sha: z.string() })) });
const pullSchema = z.object({
  number: z.number(),
  title: z.string(),
  state: z.enum(['open', 'closed']),
  merged: z.boolean(),
  user: z.object({ login: z.string() }),
  head: z.object({ sha: z.string() }),
  base: z.object({ sha: z.string() }),
});

/** With GitHub App credentials this acts as the App; without them it can only read public repositories. */
export class GitHubClient {
  private readonly key: KeyObject | undefined;
  private readonly tokens = new Map<number, { token: string; expiresAt: Date }>();

  constructor(private readonly appId?: string, privateKey?: string) {
    this.key = privateKey ? createPrivateKey(privateKey.replaceAll('\\n', '\n')) : undefined;
  }

  get canWrite(): boolean {
    return this.key !== undefined;
  }

  /** The changes between the merge base and the head, exactly as the pull request page shows them. */
  async getDiff(repo: RepositoryRef, baseSha: string, headSha: string): Promise<string> {
    const response = await this.request(repo, `/compare/${baseSha}...${headSha}`, { accept: 'application/vnd.github.diff' });
    return response.text();
  }

  /** Git's content hash of every file in a commit, by path. GitHub leaves files out of extremely large repositories. */
  async getFileShas(repo: RepositoryRef, commitSha: string): Promise<Map<string, string>> {
    const { tree } = treeSchema.parse(await (await this.request(repo, `/git/trees/${commitSha}?recursive=1`)).json());
    return new Map(tree.filter((entry) => entry.type === 'blob').map((entry) => [entry.path, entry.sha]));
  }

  async getFile(repo: RepositoryRef, path: string, commitSha: string): Promise<string> {
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    const response = await this.request(repo, `/contents/${encoded}?ref=${commitSha}`, { accept: 'application/vnd.github.raw+json' });
    return response.text();
  }

  async getPullRequest(repo: RepositoryRef, number: number) {
    return pullSchema.parse(await (await this.request(repo, `/pulls/${number}`)).json());
  }

  async createReview(
    repo: RepositoryRef,
    number: number,
    review: { commitSha: string; body: string; comments: NewReviewComment[] },
  ): Promise<number> {
    const response = await this.request(repo, `/pulls/${number}/reviews`, {
      method: 'POST',
      body: { commit_id: review.commitSha, event: 'COMMENT', body: review.body, comments: review.comments },
    });
    return z.object({ id: z.number() }).parse(await response.json()).id;
  }

  /** Undefined when no App is configured or installed. Public repositories can still be read. */
  async installationToken(installationId: number): Promise<string | undefined> {
    if (!this.key || !this.appId || installationId === NOT_INSTALLED) return undefined;
    const cached = this.tokens.get(installationId);
    if (cached && cached.expiresAt.getTime() - Date.now() > 60_000) return cached.token;

    const now = Math.floor(Date.now() / 1000);
    const jwt = await new SignJWT()
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuedAt(now - 60) // GitHub rejects tokens from a clock that runs slightly ahead
      .setExpirationTime(now + 9 * 60)
      .setIssuer(this.appId)
      .sign(this.key);
    const response = await this.send(`${API}/app/installations/${installationId}/access_tokens`, { method: 'POST', token: jwt });
    const { token, expires_at: expiresAt } = tokenSchema.parse(await response.json());
    this.tokens.set(installationId, { token, expiresAt });
    return token;
  }

  private async request(repo: RepositoryRef, path: string, options: { method?: string; accept?: string; body?: unknown } = {}) {
    const token = await this.installationToken(repo.githubInstallationId);
    return this.send(`${API}/repos/${repo.owner}/${repo.name}${path}`, { ...options, token });
  }

  private async send(url: string, options: { method?: string; accept?: string; body?: unknown; token?: string | undefined }) {
    const response = await fetch(url, {
      method: options.method ?? 'GET',
      headers: {
        Accept: options.accept ?? 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'codereviewer',
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new GitHubError(response.status, `GitHub answered HTTP ${response.status}`);
    return response;
  }
}
