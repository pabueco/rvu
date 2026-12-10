import preview from '../../.storybook/preview'
import CheckLines from './CheckLines.vue'

const meta = preview.meta({ component: CheckLines })

export const RunningWithCancelled = meta.story({
  args: {
    lines: [
      { kind: 'cancelled', tone: 'cancelled', text: '1 cancelled' },
      { kind: 'running', tone: 'running', text: '3 running' },
      { kind: 'passed', tone: 'passed', text: '8 passed' },
      { kind: 'skipped', tone: null, text: '37 skipped' },
    ],
  },
})

export const StackWithoutChecks = meta.story({
  args: {
    lines: [
      { kind: 'failed', tone: 'failing', text: '1 PR failing' },
      { kind: 'passed', tone: 'passed', text: '2 passing' },
      { kind: 'waiting', tone: 'waiting', text: '1 waiting' },
      { kind: null, tone: null, text: '1 without checks' },
    ],
  },
})
