import preview from '../../../.storybook/preview'
import { prs } from '../../../.storybook/fixtures'
import ChecksPopover from './ChecksPopover.vue'

const meta = preview.meta({ component: ChecksPopover, args: { prUrl: prs.rateLimit.url } })

export const Failing = meta.story({
  args: {
    checks: {
      state: 'failure',
      total: 6,
      passed: 3,
      failed: 2,
      cancelled: 0,
      pending: 1,
      waiting: 0,
      items: [
        { id: 'c1', name: 'test / unit', url: null, kind: 'failed' },
        { id: 'c2', name: 'lint', url: null, kind: 'failed', failure: 'timed_out' },
        { id: 'c3', name: 'e2e', url: null, kind: 'running' },
        { id: 'c4', name: 'build', url: null, kind: 'passed' },
        { id: 'c5', name: 'typecheck', url: null, kind: 'passed' },
        { id: null, name: 'deploy-preview', url: null, kind: 'passed' },
      ],
    },
  },
})

export const Running = meta.story({
  args: {
    checks: {
      state: 'pending',
      total: 3,
      passed: 1,
      failed: 0,
      cancelled: 0,
      pending: 1,
      waiting: 1,
      items: [
        { id: 'c3', name: 'e2e', url: null, kind: 'running' },
        { id: 'c6', name: 'release', url: null, kind: 'waiting' },
        { id: 'c4', name: 'build', url: null, kind: 'passed' },
      ],
    },
  },
})
