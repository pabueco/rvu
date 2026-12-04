import preview from '../../../.storybook/preview'
import { API, WEB, firstSync } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { checkoutsPreference } from '~/composables/preferences/settings'
import SyncStep from './SyncStep.vue'

const meta = preview.meta({ component: SyncStep, args: { repos: [WEB], mode: 'setup' } })

export const Listing = meta.story({
  decorators: [withWorkspace({ syncStates: { [WEB]: firstSync(WEB, 'listing', 12, null) } })],
})

export const FetchingThreads = meta.story({
  decorators: [withWorkspace({ syncStates: { [WEB]: firstSync(WEB, 'threads', 9, 31) } })],
})

export const FetchingChecks = meta.story({
  decorators: [withWorkspace({ syncStates: { [WEB]: firstSync(WEB, 'checks', 27, 31) } })],
})

export const TwoRepos = meta.story({
  args: { repos: [WEB, API] },
  decorators: [
    withWorkspace({
      syncStates: { [WEB]: firstSync(WEB, 'done', 31, 31), [API]: firstSync(API, 'threads', 2, 6) },
    }),
  ],
})

export const AddMode = meta.story({
  args: { mode: 'add' },
  decorators: [withWorkspace({ syncStates: { [WEB]: firstSync(WEB, 'threads', 9, 31) } })],
})

export const SyncedWithoutCheckout = meta.story({
  decorators: [withWorkspace({ syncStates: { [WEB]: firstSync(WEB, 'done', 31, 31) } })],
})

export const AllCheckoutsChosen = meta.story({
  decorators: [
    withWorkspace({
      syncStates: { [WEB]: firstSync(WEB, 'done', 31, 31) },
      setup: () => void checkoutsPreference.set({ [WEB]: '/Users/sam/code/web' }),
    }),
  ],
})
