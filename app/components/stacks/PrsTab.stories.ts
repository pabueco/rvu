import preview from '../../../.storybook/preview'
import { API, WEB, prs, runs, snapshots, teamStack } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { usePrSelection } from '~/composables/usePrSelection'
import { useStacks } from '~/composables/useStacks'
import PrsTab from './PrsTab.vue'

// The stack page's PRs tab, which lists the stack's PRs on their rail.
const meta = preview.meta({
  component: PrsTab,
  decorators: [
    inFrame('w-[1100px] h-[600px]'),
    withWorkspace({ repos: [WEB, API], snapshots, selection: { kind: 'stack', prKey: prs.sessionBanner.key } }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const CursorOnAPr = meta.story({
  decorators: [
    withWorkspace({
      selection: { kind: 'stack', prKey: prs.refreshTokens.key },
      setup: () => {
        useStacks().page.cursor.value = prs.refreshTokens.key
      },
    }),
  ],
})

/** A run on the middle PR that failed unseen. */
export const RunNews = meta.story({
  decorators: [withWorkspace({ runs: [{ ...runs[1]!, prKey: prs.refreshTokens.key }] })],
})

/** All three picked: each has its own reviewer and only some have each label, so both show faded. */
export const PickingPrs = meta.story({
  decorators: [
    withWorkspace({
      setup: () => {
        const { setSelecting, selectOnly } = usePrSelection()
        setSelecting(true)
        selectOnly([prs.sessionStore.key, prs.refreshTokens.key, prs.sessionBanner.key])
      },
    }),
  ],
})

/** A stack of the viewer's on lee's PR, where every PR is a chore with the typecheck label. */
export const TeamStack = meta.story({
  decorators: [
    withWorkspace({
      snapshots: [...snapshots, ...teamStack],
      selection: { kind: 'stack', prKey: teamStack[2]!.pr.key },
    }),
  ],
})
