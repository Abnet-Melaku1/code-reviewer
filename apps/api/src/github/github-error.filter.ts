import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { GitHubError } from './github-client.js';

const EXPLANATIONS: Record<number, string> = {
  403: 'GitHub refused the request. Its rate limit may be used up.',
  404: 'GitHub could not find this. The repository may be private or the commit deleted.',
  406: 'The diff is too large for GitHub to return.',
  429: "GitHub's rate limit is used up. Try again later.",
};

/** GitHub being unavailable is not our bug, so it must not look like a 500. */
@Catch(GitHubError)
export class GitHubErrorFilter implements ExceptionFilter<GitHubError> {
  catch(error: GitHubError, host: ArgumentsHost): void {
    const message = EXPLANATIONS[error.status] ?? 'GitHub did not answer as expected.';
    host.switchToHttp().getResponse<Response>().status(502).json({ statusCode: 502, message });
  }
}
