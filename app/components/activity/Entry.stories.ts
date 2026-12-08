import preview from '../../../.storybook/preview'
import { computed, h } from 'vue'
import type { ActivityEntry } from '@core/views/activity'
import {
  API,
  WEB,
  activityLocal,
  activitySnapshots,
  prs,
  stackPushedMostlySnapshots,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useActivityPage } from '~/composables/useActivityPage'
import Entry from './Entry.vue'

// One entry of the Activity fixture's page, as the page forms it, so it takes no args.
const meta = preview.meta({
  component: Entry,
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

/** Renders the first entry on the page that `find` picks. */
const showEntry = (find: (entry: ActivityEntry) => boolean) => ({
  render: () => ({
    setup() {
      const { page } = useActivityPage()
      const entry = computed(() => page.value.days.flatMap(day => day.entries).find(find))
      return () => entry.value && h(Entry, { entry: entry.value, highlighted: false })
    },
  }),
})

/** Whether an entry holds a line on several PRs that `find` picks. */
const holdsSpan = (entry: ActivityEntry, find: (prKeys: string[], kind: string) => boolean) =>
  entry.sections.some(section => section.lines.some(line => line.span && find(line.span.prKeys, line.kind)))

/** A stack's PRs, each heading its own lines, and a push to two of them headed by their places. */
export const PushToTwoPrs = meta.story(
  showEntry(entry => holdsSpan(entry, (prKeys, kind) => kind === 'push' && prKeys.length === 2)),
)

/** The same review asked for on two PRs of a stack at once. */
export const ReviewAskedOnTwoPrs = meta.story(showEntry(entry => holdsSpan(entry, (_, kind) => kind === 'request')))

/** A restack that left one PR out: its places read as their ends, "#1 – #5". */
export const PushToMostOfAStack = meta.story({
  ...showEntry(entry => holdsSpan(entry, prKeys => prKeys.length > 2)),
  decorators: [withWorkspace({ snapshots: stackPushedMostlySnapshots })],
})

/** Following the stack, a push to two of its PRs is titled by their places. */
export const PushToTwoPrsFollowingTheStack = meta.story({
  ...showEntry(entry => holdsSpan(entry, (_, kind) => kind === 'push')),
  decorators: [
    withWorkspace({ selection: { kind: 'activity', follow: { kind: 'stack', prKey: prs.sessionBanner.key } } }),
  ],
})
