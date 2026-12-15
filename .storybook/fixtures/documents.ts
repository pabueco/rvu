import { NO_COMMENTS, type DocumentEntry } from '@core/documents/documents'
import { daysAgo, minutesAgo } from './time'

/** Markdown files the viewer has opened, in the stand-in home folder. The README hasn't been read, so it has no title yet. */
export const documents: DocumentEntry[] = [
  {
    id: 'doc-rate-limit',
    path: '/Users/you/dev/acme/api/docs/plans/export-rate-limit.md',
    title: 'Rate-limit the export endpoint',
    addedAt: daysAgo(1),
    openedAt: minutesAgo(3),
    ...NO_COMMENTS,
  },
  {
    id: 'doc-onboarding',
    path: '/Users/you/notes/plans/onboarding.md',
    title: 'Onboarding rewrite',
    addedAt: daysAgo(6),
    openedAt: daysAgo(2),
    ...NO_COMMENTS,
  },
  {
    id: 'doc-readme',
    path: '/Users/you/dev/acme/api/README.md',
    title: null,
    addedAt: daysAgo(20),
    openedAt: daysAgo(7),
    ...NO_COMMENTS,
  },
]

const rateLimitPlan = `# Rate-limit the export endpoint

## Goal

Exports hit the database hard when a script calls them in a loop. Cap them, so one client can’t slow the app down for everyone else.

## Approach

Each **token** gets 10 exports a minute, counted in Redis with a sliding window.

Requests over the limit get a \`429\` with a \`Retry-After\` header. The limit lives in \`rateLimit.ts\` next to the other middleware, so it’s easy to find.

## Steps

1. Add a \`rateLimit({ perMinute })\` middleware.
2. Wire it into \`exportOrders\` before the query.
3. Return \`429\` with \`Retry-After\` in seconds.
4. Test the limit and the header.

## Open questions

- Should admins be exempt?
- Do we need a per-account limit as well? The [README](../../README.md) promises none.
`

const onboardingPlan = `# Onboarding rewrite

## Where people drop off

| Step | Started | Finished |
| --- | ---: | ---: |
| Sign up | 1,240 | 1,102 |
| Connect GitHub | 1,102 | 731 |
| Pick repos | 731 | 688 |

Most leave at **Connect GitHub**, when the token screen asks for scopes they don’t recognize.

## The new first step

Ask for the token only once the viewer picks a repo:

\`\`\`ts
export async function connect(repo: string) {
  const token = await askForToken({ scopes: ['repo'] })
  await saveRepo(repo, token)
  return listPullRequests(repo)
}
\`\`\`

- [x] Draft the copy
- [ ] Check the scopes with security
`

/** The fixture documents' texts, by path. The README's file is gone. */
export const documentTexts: Record<string, string> = {
  '/Users/you/dev/acme/api/docs/plans/export-rate-limit.md': rateLimitPlan,
  '/Users/you/notes/plans/onboarding.md': onboardingPlan,
}

/** A design long enough to scroll through, kept apart so the list stories keep their three rows. */
export const longDocument: DocumentEntry = {
  id: 'doc-sync-design',
  path: '/Users/you/dev/acme/api/docs/design/background-sync.md',
  title: 'Background sync',
  addedAt: daysAgo(3),
  openedAt: minutesAgo(40),
  ...NO_COMMENTS,
}

const syncDesign = `# Background sync

## Why

The app fetches everything when it opens, so the first minute after a restart is spent waiting. Fetching in the background keeps what's on screen fresh without that wait.

People also leave the app open for days. Today it only catches up when they press reload, so a review can sit unseen for hours.

## What changes

The app keeps a sync loop running while it's open. Each round asks for what changed since the last one, and only those PRs are fetched in full.

### Rounds

A round starts every two minutes, and right away when the window gets the focus. Rounds never overlap: a round that would start while one runs waits for it.

### What a round fetches

Only the PRs whose \`updatedAt\` moved since the last round. The list query is cheap, and the full fetch, with threads and checks, is the expensive part.

### Errors

A failed round is logged and retried at the next one. Three failures in a row show the sync error in the sidebar, as today.

## Storage

Fetched PRs go to the store as they arrive, not at the end of the round, so a restart mid-round keeps what was already fetched.

### Schema

No new tables. Each snapshot gets a \`fetchedAt\` column, which the round compares against \`updatedAt\` to skip what's already current.

### Migration

The column starts empty, which reads as "never fetched", so the first round after the update fetches everything once.

## Rate limits

GitHub allows 5,000 points an hour. A round over 40 PRs costs about 60 points, so a round every two minutes stays near 1,800 an hour.

### When the limit is near

Below 500 points left, rounds slow to one every ten minutes until the limit resets.

## Testing

Scenario tests drive rounds with fake timers: one for the happy path, one for a failure and its retry, and one for a restart mid-round.

## Open questions

- Should a round run while the window is hidden?
- Do we sync repos the viewer hasn't opened in a month?
`

/** The long document's text, by path. */
export const longDocumentTexts: Record<string, string> = { [longDocument.path]: syncDesign }
