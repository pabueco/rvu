import preview from '../../../.storybook/preview'
import { API, WEB, firstSync, offline, syncFailed, synced } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useWorkspace } from '~/composables/useWorkspace'
import SyncStatus from './SyncStatus.vue'

const meta = preview.meta({
  component: SyncStatus,
  decorators: [inFrame('w-[300px]'), withWorkspace({ repos: [WEB, API] })],
})

export const Synced = meta.story({
  decorators: [withWorkspace({ syncStates: { [WEB]: synced(), [API]: synced(3) } })],
})

export const Syncing = meta.story({
  decorators: [withWorkspace({ syncStates: { [WEB]: { ...synced(), syncing: true }, [API]: synced(3) } })],
})

export const FirstSync = meta.story({
  decorators: [withWorkspace({ syncStates: { [WEB]: synced(), [API]: firstSync(API, 'checks', 4, 6) } })],
})

export const Failed = meta.story({
  decorators: [
    withWorkspace({ syncStates: { [WEB]: synced(), [API]: syncFailed('GitHub answered 502 Bad Gateway.') } }),
  ],
})

export const Offline = meta.story({
  decorators: [withWorkspace({ syncStates: { [WEB]: offline(), [API]: offline() } })],
})

export const Reloading = meta.story({
  decorators: [
    withWorkspace({
      syncStates: { [WEB]: synced(), [API]: synced() },
      setup: () => void (useWorkspace().reloading.value = true),
    }),
  ],
})
