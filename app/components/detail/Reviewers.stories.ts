import preview from '../../../.storybook/preview'
import { API, WEB, prs, snapshotOf, snapshots } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import Reviewers from './Reviewers.vue'

const meta = preview.meta({
  component: Reviewers,
  args: { now: Date.now(), canRequest: true },
  decorators: [withWorkspace({ repos: [WEB, API], snapshots })],
})

export const Approved = meta.story({
  args: { snapshot: snapshotOf.sessionStore },
  decorators: [withWorkspace({ selection: { kind: 'pr', prKey: prs.sessionStore.key } })],
})

export const WaitingOnYou = meta.story({
  args: { snapshot: snapshotOf.settingsLayout, canRequest: false },
  decorators: [withWorkspace({ selection: { kind: 'pr', prKey: prs.settingsLayout.key } })],
})

export const NoReviewers = meta.story({
  args: { snapshot: snapshotOf.sessionBanner },
  decorators: [withWorkspace({ selection: { kind: 'pr', prKey: prs.sessionBanner.key } })],
})
