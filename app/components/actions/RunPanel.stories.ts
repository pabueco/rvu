import preview from '../../../.storybook/preview'
import { API, WEB, prs, runs, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import RunPanel from './RunPanel.vue'

// The running run has no output to show: its terminal attaches to a live process.
const meta = preview.meta({
  component: RunPanel,
  decorators: [
    inFrame('w-[420px] h-[700px]'),
    withWorkspace({ repos: [WEB, API], snapshots, selection: { kind: 'pr', prKey: prs.rateLimit.key } }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const ThreeRuns = meta.story({ decorators: [withWorkspace({ runs })] })

export const OnlyFinished = meta.story({ decorators: [withWorkspace({ runs: runs.filter(r => r.end) })] })
