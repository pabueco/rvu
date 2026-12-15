import type { DocumentEntry } from '@core/documents/documents'
import { daysAgo, minutesAgo } from './time'

/** Markdown files the viewer has opened, in the stand-in home folder. The README hasn't been read, so it has no title yet. */
export const documents: DocumentEntry[] = [
  {
    id: 'doc-rate-limit',
    path: '/Users/you/dev/acme/api/docs/plans/export-rate-limit.md',
    title: 'Rate-limit the export endpoint',
    addedAt: daysAgo(1),
    openedAt: minutesAgo(3),
  },
  {
    id: 'doc-onboarding',
    path: '/Users/you/notes/plans/onboarding.md',
    title: 'Onboarding rewrite',
    addedAt: daysAgo(6),
    openedAt: daysAgo(2),
  },
  {
    id: 'doc-readme',
    path: '/Users/you/dev/acme/api/README.md',
    title: null,
    addedAt: daysAgo(20),
    openedAt: daysAgo(7),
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
