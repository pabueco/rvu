import preview from '../../../.storybook/preview'
import { API, WEB, hoursAgo, prs, reviewedThenPushed, snapshotOf, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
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
export const Draft = meta.story({ decorators: [showing(prs.sessionBanner.key)] })
export const ChecksFailing = meta.story({ decorators: [showing(prs.rateLimit.key)] })
export const LongTitle = meta.story({ decorators: [showing(prs.longTitle.key)] })
export const Merged = meta.story({
  decorators: [
    withWorkspace({ snapshots: [...snapshots.filter(s => s.pr.key !== merged.pr.key), merged] }),
    showing(merged.pr.key),
  ],
})

/** jonas pushed code since sam's review: the pill before the picker offers to start there. */
export const PushedSinceYourReview = meta.story({
  decorators: [
    withWorkspace({
      snapshots: [...snapshots.filter(s => s.pr.key !== prs.rateLimit.key), reviewedThenPushed.snapshot],
      history: reviewedThenPushed.history,
    }),
    showing(prs.rateLimit.key),
  ],
})
