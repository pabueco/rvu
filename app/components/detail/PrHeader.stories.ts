import preview from '../../../.storybook/preview'
import {
  API,
  WEB,
  checkOutAction,
  checkouts,
  hoursAgo,
  prFilesWithLocal,
  prs,
  reviewedThenPushed,
  runs,
  snapshotOf,
  snapshots,
  twoChangedSinceReview,
  viewer,
  worktrees,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { actionsPreference, checkoutsPreference } from '~/composables/preferences/settings'
import { useStartingPoint } from '~/composables/useStartingPoint'
import PrHeader from './PrHeader.vue'

const merged = {
  ...snapshotOf.sessionStore,
  pr: { ...prs.sessionStore, status: 'closed' as const, merged: true, closedAt: hoursAgo(1) },
}

const meta = preview.meta({
  component: PrHeader,
  decorators: [inFrame('w-[1100px]'), withWorkspace({ repos: [WEB, API], snapshots })],
  parameters: { layout: 'fullscreen' },
})

const showing = (prKey: string) => withWorkspace({ selection: { kind: 'pr', prKey } })

export const Open = meta.story({ decorators: [showing(prs.settingsLayout.key)] })
export const YourStackedPr = meta.story({ decorators: [showing(prs.refreshTokens.key)] })
/** Check out takes the place of the folder it's checked out in. */
export const NotCheckedOut = meta.story({
  decorators: [
    withWorkspace({
      worktrees,
      setup: () => {
        void checkoutsPreference.set(checkouts)
        void actionsPreference.set([checkOutAction])
      },
    }),
    showing(prs.settingsLayout.key),
  ],
})

export const Draft = meta.story({ decorators: [showing(prs.sessionBanner.key)] })
export const ChecksFailing = meta.story({ decorators: [showing(prs.rateLimit.key)] })
/** The button at the bar's end spins while a run is at work. */
export const RunsAtWork = meta.story({
  decorators: [withWorkspace({ runs: [runs[2]!] }), showing(prs.rateLimit.key)],
})
export const LongTitle = meta.story({ decorators: [showing(prs.longTitle.key)] })
export const Merged = meta.story({
  decorators: [
    withWorkspace({ snapshots: [...snapshots.filter(s => s.pr.key !== merged.pr.key), merged] }),
    showing(merged.pr.key),
  ],
})

const reviewedThenPushedSeed = {
  snapshots: [...snapshots.filter(s => s.pr.key !== prs.rateLimit.key), reviewedThenPushed.snapshot],
  history: reviewedThenPushed.history,
}

/** jonas pushed code since sam's review: the pill before the picker offers to start there. */
export const PushedSinceYourReview = meta.story({
  decorators: [withWorkspace(reviewedThenPushedSeed), showing(prs.rateLimit.key)],
})

/** sam picked his review: the picker reads bright, and the tabs count only what changed since, two of the files. */
export const SinceYourReview = meta.story({
  decorators: [
    withWorkspace({
      ...reviewedThenPushedSeed,
      history: twoChangedSinceReview.history,
      prFiles: prFilesWithLocal(twoChangedSinceReview.snapshot.pr.headOid, 0),
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      // The pick lasts a visit, which the story's seed starts.
      setup: () => useStartingPoint().pick({ kind: 'review', login: viewer.login }),
    }),
  ],
})

/** One repo in the sidebar: the crumb doesn't name it. */
export const OneRepo = meta.story({
  decorators: [
    withWorkspace({ repos: [WEB], snapshots: snapshots.filter(s => s.pr.repo === WEB) }),
    showing(prs.refreshTokens.key),
  ],
})

/** A thread of a stacked PR in the inbox: the stack's name and ⋯ show, but not the count. */
export const InAFolder = meta.story({
  decorators: [
    withWorkspace({
      selection: { kind: 'folder', id: 'inbox' },
      selectedThreadKey: snapshotOf.refreshTokens.threads[0]!.key,
    }),
  ],
})
