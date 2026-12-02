// Where the two repos are checked out: each one's main checkout, and a worktree for a PR.
import type { LocalWorktree } from '@core/domain/worktrees'
import { API, WEB, prs } from './prs'
import { hoursAgo } from './time'

export const checkouts = { [WEB]: '/Users/sam/code/web', [API]: '/Users/sam/code/api' }

export const worktrees: Record<string, LocalWorktree[]> = {
  [WEB]: [
    {
      repo: WEB,
      path: checkouts[WEB],
      branch: 'main',
      head: 'm1',
      isMain: true,
      changes: 0,
      counts: null,
      lastCommitAt: hoursAgo(20),
    },
    {
      repo: WEB,
      path: '/Users/sam/code/web-refresh',
      branch: prs.refreshTokens.headRef,
      head: prs.refreshTokens.headOid,
      isMain: false,
      changes: 3,
      counts: { ahead: 1, behind: 0 },
      lastCommitAt: hoursAgo(1),
    },
  ],
  [API]: [
    {
      repo: API,
      path: checkouts[API],
      branch: 'main',
      head: 'm2',
      isMain: true,
      changes: 1,
      counts: null,
      lastCommitAt: hoursAgo(50),
    },
    {
      repo: API,
      path: '/Users/sam/code/api-review',
      branch: prs.rateLimit.headRef,
      head: prs.rateLimit.headOid,
      isMain: false,
      changes: 0,
      counts: { ahead: 0, behind: 2 },
      lastCommitAt: hoursAgo(26),
    },
  ],
}
