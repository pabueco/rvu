import preview from '../../../.storybook/preview'
import { API, WEB, crowdedSnapshots, snapshots } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import Panel from './Panel.vue'

// Only the repos step can show here: moving on needs a real `addRepo`. The later steps have
// their own stories, in SyncStep and DoneStep.
// For the same reason `AddRepo` can't show that closing waits for a checkout. The scenarios cover it.
const meta = preview.meta({ component: Panel, args: { open: true } })

const suggestions = [
  { repo: WEB, openPrs: 31 },
  { repo: API, openPrs: 6 },
  { repo: 'acme/design-system', openPrs: 2 },
]

export const Setup = meta.story({
  args: { mode: 'setup' },
  decorators: [withWorkspace({ involvedRepos: suggestions })],
})

export const SetupNoSuggestions = meta.story({ args: { mode: 'setup' } })

export const AddRepo = meta.story({
  args: { mode: 'add' },
  decorators: [
    withWorkspace({
      repos: [WEB],
      snapshots: [...snapshots, ...crowdedSnapshots],
      involvedRepos: suggestions,
    }),
  ],
})
