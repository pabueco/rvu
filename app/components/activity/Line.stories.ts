import preview from '../../../.storybook/preview'
import { computed, h } from 'vue'
import { userEvent, within } from 'storybook/test'
import { flatLines } from '@core/views/activity'
import type { ActivityLine } from '@core/views/activityLines'
import {
  API,
  WEB,
  activityLocal,
  activitySnapshots,
  prs,
  stackPushedMostlySnapshots,
  threads,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useActivityPage } from '~/composables/useActivityPage'
import Line from './Line.vue'

// One line of the Activity fixture's page, as the page forms it, so it takes no args.
const meta = preview.meta({
  component: Line,
  decorators: [
    inFrame('w-[780px] p-4'),
    withWorkspace({
      repos: [WEB, API],
      snapshots: activitySnapshots,
      local: activityLocal,
      selection: { kind: 'activity' },
    }),
  ],
})

/** Renders the first line on the page that `find` picks. */
const showLine = (find: (line: ActivityLine) => boolean) => ({
  render: () => ({
    setup() {
      const { page } = useActivityPage()
      const line = computed(() => page.value.days.flatMap(flatLines).find(find))
      return () => line.value && h(Line, { line: line.value })
    },
  }),
})

export const Commented = meta.story(showLine(line => line.kind === 'comment' && line.prKey === prs.sessionStore.key))

const reviewOfThree = showLine(line => line.kind === 'review' && line.comments.length === 3)

/** Two of its three comments, with their headers, and the third on hover. */
export const ReviewWithMoreComments = meta.story(reviewOfThree)

/** The third shown in place too, after clicking "1 more comment". */
export const ReviewWithAllComments = meta.story({
  ...reviewOfThree,
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: '1 more comment' }))
  },
})

export const PushToTwoPrs = meta.story(showLine(line => line.kind === 'push' && line.span?.prKeys.length === 2))

/** The same review asked for on two PRs of a stack at once. */
export const ReviewAskedOnTwoPrs = meta.story(showLine(line => line.kind === 'request' && line.span !== null))

/** A restack that left one PR out: its places read as their ends, "#1 – #5". */
export const PushToMostOfAStack = meta.story({
  ...showLine(line => line.kind === 'push' && (line.span?.prKeys.length ?? 0) > 2),
  decorators: [withWorkspace({ snapshots: stackPushedMostlySnapshots })],
})

export const Merged = meta.story(showLine(line => line.kind === 'merged'))

export const Unread = meta.story(showLine(line => line.unread))

/** Folded to its first lines. */
export const LongComment = meta.story(
  showLine(
    line => line.kind === 'comment' && line.thread.key === threads.settingsCode.key && line.actor?.login === 'anna-k',
  ),
)
