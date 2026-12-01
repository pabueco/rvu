import preview from '../../../.storybook/preview'
import { API, WEB } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import ReposStep from './ReposStep.vue'

const meta = preview.meta({ component: ReposStep, args: { mode: 'setup' } })

export const WithSuggestions = meta.story({
  decorators: [
    withWorkspace({
      involvedRepos: [
        { repo: WEB, openPrs: 31 },
        { repo: API, openPrs: 6 },
      ],
    }),
  ],
})

export const NoSuggestions = meta.story({})

/** Followed repos aren't suggested again. */
export const AddingMore = meta.story({
  args: { mode: 'add' },
  decorators: [withWorkspace({ repos: [WEB], involvedRepos: [{ repo: API, openPrs: 6 }] })],
})
