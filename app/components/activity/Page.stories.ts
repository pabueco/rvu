import preview from '../../../.storybook/preview'
import {
  API,
  WEB,
  activityLocal,
  activitySnapshots,
  minutesAgo,
  mondaySnapshots,
  prs,
  quietTodaySnapshots,
  synced,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useActivityPage } from '~/composables/useActivityPage'
import { usePreferences } from '~/composables/usePreferences'
import Page from './Page.vue'

const meta = preview.meta({
  component: Page,
  decorators: [
    inFrame('w-[1100px] h-[760px]'),
    withWorkspace({
      repos: [WEB, API],
      snapshots: activitySnapshots,
      local: activityLocal,
      syncStates: { [WEB]: synced(), [API]: synced() },
      selection: { kind: 'activity' },
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const Today = meta.story({})

/** With only one repo added, titles leave its name out, as the sidebar does. */
export const OneRepo = meta.story({
  decorators: [
    withWorkspace({ repos: [WEB], snapshots: activitySnapshots.filter(snapshot => snapshot.pr.repo === WEB) }),
  ],
})

/** Nothing yesterday, so it opens on today and the last day before it with activity. */
export const Monday = meta.story({ decorators: [withWorkspace({ snapshots: mondaySnapshots })] })

export const NothingYetToday = meta.story({ decorators: [withWorkspace({ snapshots: quietTodaySnapshots })] })

/** People set to the viewer, so their own day reads as one story. */
export const FilteredToYou = meta.story({
  decorators: [
    withWorkspace({ setup: () => void usePreferences().setActivityPeople({ kind: 'person', login: 'sam' }) }),
  ],
})

export const YouWereHere = meta.story({
  decorators: [withWorkspace({ setup: () => void usePreferences().setActivitySeenAt(minutesAgo(40)) })],
})

/** The newest entry folded to its headline, as clicking its glyph leaves it. */
export const CollapsedEntry = meta.story({
  decorators: [
    withWorkspace({
      setup: () => {
        const { page, toggleCollapsed } = useActivityPage()
        toggleCollapsed(page.value.days[0]!.entries[0]!.key)
      },
    }),
  ],
})

export const FollowingStack = meta.story({
  decorators: [
    withWorkspace({ selection: { kind: 'activity', follow: { kind: 'stack', prKey: prs.sessionBanner.key } } }),
  ],
})

export const FollowingPr = meta.story({
  decorators: [withWorkspace({ selection: { kind: 'activity', follow: { kind: 'pr', prKey: prs.rateLimit.key } } })],
})

/** Every earlier day shown, back to the end of the two weeks. */
export const TwoWeeksEnd = meta.story({
  decorators: [
    withWorkspace({
      setup: () => {
        useActivityPage().earlierDays.value = 2
      },
    }),
  ],
})
