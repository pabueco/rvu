import preview from '../../../.storybook/preview'
import { API, WEB, crowdedSnapshots, drafts, prs, snapshots, synced, threads } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { usePreferences } from '~/composables/usePreferences'
import ThreadList from './ThreadList.vue'

const meta = preview.meta({
  component: ThreadList,
  decorators: [
    inFrame('w-[380px] h-[760px]'),
    withWorkspace({ repos: [WEB, API], snapshots, syncStates: { [WEB]: synced(), [API]: synced() } }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const Inbox = meta.story({})

/** Threads under their stack and PR, one of them open. */
export const Grouped = meta.story({
  decorators: [
    withWorkspace({
      selectedThreadKey: threads.rateCode.key,
      setup: () => void usePreferences().setFolderView('inbox', 'grouped'),
    }),
  ],
})

export const Waiting = meta.story({ decorators: [withWorkspace({ selection: { kind: 'folder', id: 'waiting' } })] })

/** Who has waited longest on the viewer first. */
export const LongestWaiting = meta.story({
  decorators: [withWorkspace({ setup: () => void usePreferences().setFolderSort('inbox', 'waiting') })],
})

export const WithDrafts = meta.story({ decorators: [withWorkspace({ drafts })] })

/** A PR's own threads, as PR view lists them. */
export const OnePr = meta.story({
  decorators: [withWorkspace({ selection: { kind: 'pr', prKey: prs.rateLimit.key } })],
})

export const Empty = meta.story({ decorators: [withWorkspace({ snapshots: [] })] })

export const NoRepos = meta.story({ decorators: [withWorkspace({ repos: [], snapshots: [] })] })

export const Crowded = meta.story({ decorators: [withWorkspace({ snapshots: [...snapshots, ...crowdedSnapshots] })] })
