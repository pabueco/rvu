import preview from '../../../.storybook/preview'
import { userEvent, within } from 'storybook/test'
import {
  API,
  WEB,
  coderabbit,
  mentionable,
  prs,
  sessionStoreReviewed,
  snapshotOf,
  snapshots,
} from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { reviewBotsPreference } from '~/composables/preferences/settings'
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

/**
 * The author asking again after feedback: past reviewers sit under who's asked, with what they said.
 * CodeRabbit counts as a reviewer, but a bot can't be asked, so it isn't offered.
 */
export const PickingReviewers = meta.story({
  args: { snapshot: sessionStoreReviewed },
  decorators: [
    withWorkspace({
      snapshots: snapshots.map(s => (s === snapshotOf.sessionStore ? sessionStoreReviewed : s)),
      selection: { kind: 'pr', prKey: prs.sessionStore.key },
      mentionables: { [WEB]: mentionable },
      setup: () => void reviewBotsPreference.set([coderabbit.login]),
    }),
  ],
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button'))
  },
})

/** Searching for someone who hasn't reviewed leaves the past reviewers' heading out. */
export const SearchingPeople = meta.story({
  ...PickingReviewers.input,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button'))
    await userEvent.type(await within(document.body).findByPlaceholderText('Search people…'), 'lucy')
  },
})
