import {
  carriedComment,
  placeIn,
  revisionOf,
  type CommentPlace,
  type DocumentComment,
  type DocumentRound,
} from '@core/documents/comments'
import { NO_COMMENTS, type DocumentEntry } from '@core/documents/documents'
import { daysAgo, minutesAgo } from './time'

export const rateLimitPlan = `# Rate-limit the export endpoint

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

/** Markdown files the viewer has opened, in the stand-in home folder. The README hasn't been read, so it has no title yet. */
export const documents: DocumentEntry[] = [
  {
    id: 'doc-rate-limit',
    path: '/Users/you/dev/acme/api/docs/plans/export-rate-limit.md',
    title: 'Rate-limit the export endpoint',
    addedAt: daysAgo(1),
    openedAt: minutesAgo(3),
    ...NO_COMMENTS,
    added: true,
    // Where the comments on it are.
    seenText: rateLimitPlan,
  },
  {
    id: 'doc-onboarding',
    path: '/Users/you/notes/plans/onboarding.md',
    title: 'Onboarding rewrite',
    addedAt: daysAgo(6),
    openedAt: daysAgo(2),
    ...NO_COMMENTS,
    added: true,
  },
  {
    id: 'doc-readme',
    path: '/Users/you/dev/acme/api/README.md',
    title: null,
    addedAt: daysAgo(20),
    openedAt: daysAgo(7),
    ...NO_COMMENTS,
    added: true,
  },
]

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

/** Opened from a run's terminal a moment ago, so it's only in History. */
export const temporaryDocument: DocumentEntry = {
  id: 'doc-changelog',
  path: '/Users/you/dev/acme/api/CHANGELOG.md',
  title: 'Changelog',
  addedAt: minutesAgo(1),
  openedAt: minutesAgo(1),
  ...NO_COMMENTS,
  added: false,
}

const changelog = `# Changelog

## 2.4.0

- Exports are rate-limited to 10 a minute for each token.
- \`Retry-After\` comes with every \`429\`.
`

/** The fixture documents' texts, by path. The README's file is gone. */
export const documentTexts: Record<string, string> = {
  '/Users/you/dev/acme/api/docs/plans/export-rate-limit.md': rateLimitPlan,
  '/Users/you/notes/plans/onboarding.md': onboardingPlan,
  [temporaryDocument.path]: changelog,
}

/** The place from the start of `first` to the end of `last` in the rate-limit plan. */
function planPlace(first: string, last = first): CommentPlace {
  const start = rateLimitPlan.indexOf(first)
  return placeIn(rateLimitPlan, { start, end: rateLimitPlan.indexOf(last, start) + last.length })!
}

const planComment = (
  comment: Pick<DocumentComment, 'id' | 'body' | 'places' | 'status'>,
  written: string,
): DocumentComment => ({ ...comment, documentId: 'doc-rate-limit', createdAt: written, updatedAt: written })

/** What the viewer wrote on the rate-limit plan, one in each state. */
export const planComments = {
  unsent: planComment(
    {
      id: 'redis',
      body: 'We don’t run Redis. Can the window live in the `rate_limits` table instead?',
      places: [planPlace('Redis')],
      status: { kind: 'unsent' },
    },
    minutesAgo(4),
  ),
  onStep: planComment(
    {
      id: 'step',
      body: 'Before the query, or before the permission check too?',
      places: [planPlace('before the query')],
      status: { kind: 'unsent' },
    },
    minutesAgo(3),
  ),
  onTwoPlaces: planComment(
    {
      id: 'setting',
      body: 'Make the limit a setting rather than a constant, so ops can change it without a deploy.',
      places: [planPlace('10 exports a minute'), planPlace('lives in `rateLimit.ts`')],
      status: { kind: 'sent', round: 1 },
    },
    minutesAgo(50),
  ),
  onParagraphs: planComment(
    {
      id: 'repeats',
      body: 'Steps 3 and 4 repeat this. Keep the details in the steps and drop them here.',
      places: [planPlace('Requests over the limit', 'Test the limit and the header.')],
      status: { kind: 'unsent' },
    },
    minutesAgo(3),
  ),
  resolved: planComment(
    {
      id: 'admins',
      body: 'Yes: admins and the export bot.',
      places: [planPlace('Should admins be exempt?')],
      status: { kind: 'resolved', round: 1 },
    },
    minutesAgo(48),
  ),
} satisfies Record<string, DocumentComment>

/** The plan once the agent revised it for round 1. */
export const revisedPlan = `# Rate-limit the export endpoint

## Goal

Exports hit the database hard when a script calls them in a loop. Cap them, so one client can’t slow the app down for everyone else.

## Approach

Each **token** gets \`EXPORT_LIMIT\` exports a minute (10 unless set), counted in the \`rate_limits\` table with a sliding window.

The limit lives in \`rateLimit.ts\`.

## Steps

1. Add a \`rateLimit({ perMinute })\` middleware.
2. Wire it into \`exportOrders\` before the query.
3. Return \`429\` with \`Retry-After\` in seconds.
4. Test the limit and the header.
5. Document \`EXPORT_LIMIT\` in the ops runbook.

## Open questions

- Admins and the export bot are exempt.
- Do we need a per-account limit as well? The [README](../../README.md) promises none.
`

/** The comments went to the agent with the plan's first text. */
export const planRound: DocumentRound = {
  documentId: 'doc-rate-limit',
  round: 1,
  text: rateLimitPlan,
  copiedAt: minutesAgo(25),
}

const planRevision = revisionOf(rateLimitPlan, revisedPlan)
const sentAndRevised = (comment: DocumentComment): DocumentComment =>
  carriedComment({ ...comment, status: { kind: 'sent', round: planRound.round } }, planRevision)

/** The plan's comments, all sent in round 1, on the revised plan. */
export const revisedComments: Record<keyof typeof planComments, DocumentComment> = {
  unsent: sentAndRevised(planComments.unsent),
  onStep: sentAndRevised(planComments.onStep),
  onTwoPlaces: sentAndRevised(planComments.onTwoPlaces),
  onParagraphs: sentAndRevised(planComments.onParagraphs),
  resolved: sentAndRevised(planComments.resolved),
}

/** Seeds the plan as the agent left it after round 1, without its comments. */
export const revisedPlanSeed = {
  documents: documents.map(doc =>
    doc.id === planRound.documentId
      ? { ...doc, seenText: revisedPlan, lastRound: { round: planRound.round, copiedAt: planRound.copiedAt } }
      : doc,
  ),
  documentTexts: { ...documentTexts, [documents[0]!.path]: revisedPlan },
  documentRounds: [planRound],
}

/** The comment once the agent deleted the words it's on. */
export const withWordsDeleted = (comment: DocumentComment): DocumentComment => ({
  ...comment,
  places: comment.places.map(place => ({ ...place, end: place.start })),
})

/** A design long enough to scroll through, kept apart so the list stories keep their three rows. */
export const longDocument: DocumentEntry = {
  id: 'doc-sync-design',
  path: '/Users/you/dev/acme/api/docs/design/background-sync.md',
  title: 'Background sync',
  addedAt: daysAgo(3),
  openedAt: minutesAgo(40),
  ...NO_COMMENTS,
  added: true,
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
