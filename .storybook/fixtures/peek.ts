import type { CodeTarget } from '@core/domain/linkTargets'
import type { Commit, ConvEvent, PullSnapshot } from '@core/domain/types'
import { snapshot } from '@core/testing/builders'
import { fileTexts } from './files'
import { jonas, lee, sam } from './people'
import { API, mainThread, prIn, prs, said, snapshotOf, threads } from './prs'
import { daysAgo, minutesAgo } from './time'

// What links in a comment point at, apart from the PRs everything else uses.

/** A commit on the rate-limit PR. */
export const linkedCommit: Commit = {
  sha: 'a3f91c27be0d4e5f8a1b6c3d9e2f70415c8ab6d2',
  headline: 'Answer a client over the limit with a 429',
  body: 'The limiter used to drop the request, so a client couldn’t tell a slow export from a refused one. It now says how long to wait in `Retry-After`.',
  at: daysAgo(2),
  author: jonas,
  authorName: 'Jonas Weber',
  stats: { additions: 31, deletions: 12, changedFiles: 3 },
}

const uiKitPr = prIn('acme/ui-kit', 318, {
  title: 'feat(button): add a loading state',
  author: lee,
  headRef: 'lee/button-loading',
  stats: { additions: 12, deletions: 4, changedFiles: 2 },
  createdAt: daysAgo(4),
  updatedAt: daysAgo(3),
  signals: {
    reviewDecision: null,
    mergeable: 'mergeable',
    checks: { state: 'success', total: 9, passed: 9, failed: 0, cancelled: 0, pending: 0, waiting: 0 },
  },
  reviewRequests: [{ kind: 'user', login: 'linus' }],
})

/** A PR in a repo rvu doesn't have. */
export const uiKitSnapshot: PullSnapshot = snapshot(uiKitPr, {
  threads: [mainThread(uiKitPr)],
  events: [
    {
      ...said(
        mainThread(uiKitPr),
        lee,
        daysAgo(4),
        'Buttons can show a spinner while their action runs, and keep their width while they do.',
      ),
      kind: 'description',
    },
  ],
})

/** A comment on the rate limit's code that needs scrolling. */
export const longComment: ConvEvent = {
  ...said(threads.rateCode, jonas, minutesAgo(5), ''),
  bodyHtml: [
    '<p>If the token is missing, <code>limit.take()</code> counts every anonymous request as one client, so the first ten lock everyone else out.</p>',
    '<p>Could we count by address then? See <a href="https://github.com/acme/api/pull/108">the pagination PR</a>, which needed the same:</p>',
    '<pre lang="ts"><code>const client = token ?? addressOf(req)\nconst wait = limit.take(client)\n\nif (wait &gt; 0) {\n  return tooMany(wait)\n}\n</code></pre>',
    '<ul><li>The limit stays at 10 a minute.</li><li>Signed-in clients keep their own count.</li><li>The header says how long to wait.</li></ul>',
    '<p>Otherwise a single script without a token takes the endpoint down for everyone who isn’t signed in.</p>',
  ].join(''),
}

/** The rate-limit PR, whose first comment on code can be linked to. */
export const linkedCommentUrl = `${prs.rateLimit.url}#discussion_r1120001`
export const rateLimitWithLinkedComment: PullSnapshot = {
  ...snapshotOf.rateLimit,
  events: snapshotOf.rateLimit.events.map(event =>
    event.threadKey === threads.rateCode.key && event.actor === sam ? { ...event, url: linkedCommentUrl } : event,
  ),
}

/** Lines of the export endpoint as `linkedCommit` left it, and the checkout that has them. */
export const exportLines: CodeTarget = {
  kind: 'code',
  repo: API,
  sha: linkedCommit.sha,
  path: 'server/export.ts',
  lines: { start: 8, end: 14 },
}
export const exportText = fileTexts[`${prs.rateLimit.headOid}:${exportLines.path}`]!
export const exportLinesUrl = `https://github.com/${API}/blob/${exportLines.sha}/${exportLines.path}#L8-L14`
export const linkedCodeCheckout = {
  files: { [`${exportLines.sha}:${exportLines.path}`]: exportText },
  history: { parents: { [exportLines.sha]: [] }, diffs: {} },
}
