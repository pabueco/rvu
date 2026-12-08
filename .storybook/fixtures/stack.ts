import type { FileChange } from '@core/domain/prFiles'
import type { PullRequest, PullSnapshot } from '@core/domain/types'
import { snapshot } from '@core/testing/builders'
import type { StoryHistory } from '../platform/tauri'
import { prs } from './prs'
import { added } from './summary'
import { hoursAgo } from './time'

// The viewer's stack in acme/web as its checkout has it, `base ← h41 ← h42 ← h43`, for its Files tab:
// #41 checks a session's expiry in the store, #42 saves it and schedules a refresh, and #43 adds the banner.
// The lines under each PR's code thread in `stackWithThreads` are in its own change.

const STORE = 'app/session/store.ts'
const REFRESH = 'app/session/refresh.ts'

const READ = '  const session = store.read()'
const EXPIRED = '    return null'
const EXPIRY = ['  if (!session || session.expiresAt < Date.now()) {', EXPIRED, '  }']
const SAVE = 'export function saveSession(store: SessionStore, session: Session) {'
const SAVING = ['  store.write(session)', '  scheduleRefresh(session)']

const storeExpiry = added(STORE, 21, EXPIRY, READ)
const storeSaving = added(STORE, 31, SAVING, SAVE)
const refresh = added(
  REFRESH,
  17,
  [
    '  const wait = session.expiresAt - Date.now() - 60_000',
    '  clearTimeout(timer)',
    '  timer = setTimeout(refresh, wait)',
  ],
  'export function scheduleRefresh(session: Session) {',
)
const banner = added('app/components/SessionBanner.vue', 1, [
  '<template>',
  '  <UAlert title="Your session ended" />',
  '</template>',
])

/** Both of the store's changes from the base, where #42's sits three lines higher than on #41's head. */
const storeFromBase = (expiry: string[]): FileChange => ({
  ...storeSaving,
  additions: expiry.length + SAVING.length,
  patch: [
    `@@ -20,1 +20,${expiry.length + 1} @@`,
    ` ${READ}`,
    ...expiry.map(line => `+${line}`),
    `@@ -27,1 +30,${SAVING.length + 1} @@`,
    ` ${SAVE}`,
    ...SAVING.map(line => `+${line}`),
  ].join('\n'),
})

export const stackHistory: StoryHistory = {
  parents: { base: [], h41: ['base'], h42: ['h41'], h43: ['h42'] },
  diffs: {
    'base..h41': [storeExpiry],
    'h41..h42': [storeSaving, refresh],
    'h42..h43': [banner],
    'base..h43': [storeFromBase(EXPIRY), refresh, banner],
  },
}

const REWRITTEN = '    return expired(session)'

/**
 * The same stack, but #43 also rewrites the line Anna asked about on #41, so her thread has no
 * line in the combined diff and sits above its first hunk.
 */
export const rewrittenStackHistory: StoryHistory = {
  ...stackHistory,
  diffs: {
    ...stackHistory.diffs,
    'h42..h43': [
      banner,
      {
        ...storeSaving,
        additions: 1,
        deletions: 1,
        patch: ['@@ -22,1 +22,1 @@', `-${EXPIRED}`, `+${REWRITTEN}`].join('\n'),
      },
    ],
    'base..h43': [storeFromBase(EXPIRY.with(1, REWRITTEN)), refresh, banner],
  },
}

/** sam's fourth PR, also on #41's branch, which puts it on a side branch of the stack. */
const sessionMetrics: PullRequest = {
  ...prs.refreshTokens,
  key: 'acme/web#44',
  nodeId: 'acme/web-44',
  number: 44,
  title: 'Count expired sessions',
  url: 'https://github.com/acme/web/pull/44',
  headRef: 'sam/session-metrics',
  headOid: 'h44',
  labels: [],
  reviewRequests: [],
  createdAt: hoursAgo(8),
  updatedAt: hoursAgo(3),
}

export const sideBranchPr: PullSnapshot = snapshot(sessionMetrics)
