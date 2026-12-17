// What stories get in place of `app/platform/runs.ts`: no runs can start without Tauri.
import type * as real from '../../app/platform/runs'

export type { PipedSpec, RunEnded, RunSpec, RunStateCode } from '../../app/platform/runs'

const unavailable = () => Promise.reject(new Error('Not available in Storybook'))

export const runStart: typeof real.runStart = unavailable
export const runStartPiped: typeof real.runStartPiped = unavailable
export const runAttach: typeof real.runAttach = async () => {}
export const runInput: typeof real.runInput = async () => {}
export const runResize: typeof real.runResize = async () => {}
export const runCancel: typeof real.runCancel = async () => {}
export const runsList: typeof real.runsList = async () => []
// So a question that stopped without answering has output to show.
export const runOutput: typeof real.runOutput = async () =>
  ['Reading src/plans.ts…', 'Error: the answer tool is not available', 'Exiting.'].join('\n')
export const runDirWrite: typeof real.runDirWrite = async runId => `/rvu-data/agent-runs/${runId}`
export const runsPrune: typeof real.runsPrune = async () => {}
export const onRunEnded: typeof real.onRunEnded = async () => () => {}
export const onRunState: typeof real.onRunState = async () => () => {}
