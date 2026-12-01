import preview from '../../../.storybook/preview'
import { minutesAgo, hoursAgo } from '../../../.storybook/fixtures'
import TimelineEvent from './TimelineEvent.vue'

const meta = preview.meta({ component: TimelineEvent, args: { prKey: 'acme/web#38', now: Date.now() } })

export const Push = meta.story({
  args: {
    item: {
      kind: 'pushes',
      key: 'p1',
      count: 1,
      forced: 0,
      at: minutesAgo(20),
      approx: false,
      actor: 'anna-k',
      commit: 'a1b2c3d',
    },
  },
})

export const SeveralPushesOneForced = meta.story({
  args: {
    item: {
      kind: 'pushes',
      key: 'p2',
      count: 3,
      forced: 1,
      at: hoursAgo(2),
      approx: false,
      actor: 'anna-k',
      commit: 'e4f5a6b',
    },
  },
})

/** A commit date standing in for the push time. */
export const ApproximateTime = meta.story({
  args: {
    item: {
      kind: 'pushes',
      key: 'p3',
      count: 1,
      forced: 0,
      at: hoursAgo(5),
      approx: true,
      actor: null,
      commit: '9c8d7e6',
    },
  },
})

export const InlineComments = meta.story({
  args: { item: { kind: 'inline', key: 'i1', actor: 'jonas', count: 4, at: hoursAgo(1), reviewIds: ['r1'] } },
})
