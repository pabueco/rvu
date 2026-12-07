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

const push = {
  kind: 'pushes',
  key: 'p4',
  count: 1,
  forced: 0,
  at: minutesAgo(20),
  approx: false,
  actor: 'anna-k',
  commit: 'a1b2c3d',
} as const

export const ChangedTheCodeHere = meta.story({
  args: {
    item: push,
    path: 'src/export.ts',
    change: {
      kind: 'changed',
      hunk: '@@ -48,1 +48,2 @@\n-  const rows = await fetchRows(query)\n+  const rows = await fetchRows(query, { signal })\n+  if (signal.aborted) return',
    },
  },
})

export const ChangedManyLinesHere = meta.story({
  args: {
    item: push,
    path: 'src/export.ts',
    change: {
      kind: 'changed',
      hunk: [
        '@@ -48,5 +48,7 @@',
        '-  const rows = await fetchRows(query)',
        '-  for (const row of rows) {',
        '-    out.write(format(row))',
        '-  }',
        '-  out.end()',
        '+  const rows = await fetchRows(query, { signal })',
        '+  if (signal.aborted) return',
        '+  for await (const chunk of chunked(rows, 500)) {',
        '+    out.write(chunk.map(format).join(""))',
        '+    await drained(out)',
        '+  }',
        '+  out.end()',
      ].join('\n'),
    },
  },
})

export const DidntChangeIt = meta.story({ args: { item: push, change: { kind: 'unchanged' } } })

export const Restacked = meta.story({ args: { item: push, change: { kind: 'restacked' } } })

export const CouldntCompare = meta.story({
  args: { item: push, change: { kind: 'unavailable', reason: 'This push’s earlier version is gone from GitHub' } },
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
