import preview from '../../../.storybook/preview'
import { h } from 'vue'
import { API, WEB, prs, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useWorkspace } from '~/composables/useWorkspace'
import PrOverview from './PrOverview.vue'

// Its description is the PR's main thread, as the workspace derives it, so it takes no args.
const meta = preview.meta({
  render: () => ({
    setup() {
      const { mainThread } = useWorkspace()
      return () => h(PrOverview, { description: mainThread.value })
    },
  }),
  decorators: [inFrame('w-[380px]'), withWorkspace({ repos: [WEB, API], snapshots })],
})

export const WithDescription = meta.story({
  decorators: [withWorkspace({ selection: { kind: 'pr', prKey: prs.rateLimit.key } })],
})

export const NoDescription = meta.story({
  decorators: [withWorkspace({ selection: { kind: 'pr', prKey: prs.sessionBanner.key } })],
})
