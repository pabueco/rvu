import preview from '../../../.storybook/preview'
import { WEB, prs, runs, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import PanelButton from './PanelButton.vue'

const [succeeded, failed, running] = runs

// The runs are on the rate-limit PR, which the panel's button belongs to while the panel is closed.
const meta = preview.meta({
  component: PanelButton,
  decorators: [
    inFrame('w-32 p-4'),
    withWorkspace({ repos: [WEB], snapshots, selection: { kind: 'pr', prKey: prs.rateLimit.key } }),
  ],
})

/** Nothing at work, nothing new. Also what a PR without runs shows. */
export const Quiet = meta.story({ decorators: [withWorkspace({ runs: [succeeded!] })] })

export const Busy = meta.story({
  decorators: [withWorkspace({ runs: [succeeded!, running!] })],
})

/** A run that ended unseen. */
export const News = meta.story({ decorators: [withWorkspace({ runs: [succeeded!, failed!] })] })
