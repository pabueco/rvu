import preview from '../../../.storybook/preview'
import {
  API,
  WEB,
  fileTexts,
  items,
  manyMatchesFixture,
  prFiles,
  prFilesHistory,
  prs,
  reports,
  snapshots,
  stackHistory,
  stackWithThreads,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace, type WorkspaceSeed } from '../../../.storybook/workspace'
import type { SearchGroup } from '@core/views/prSearch'
import { searchOptionsPreference } from '~/composables/preferences/settings'
import { useSearch } from '~/composables/useSearch'
import List from './List.vue'

const meta = preview.meta({
  component: List,
  decorators: [inFrame('w-[380px] h-[760px]')],
  parameters: { layout: 'fullscreen' },
})

/** #12's page, from its Files tab. */
const prPage = {
  repos: [API],
  snapshots,
  selection: { kind: 'pr', prKey: prs.rateLimit.key },
  prTab: 'files',
  prFiles,
  files: fileTexts,
  history: prFilesHistory,
} satisfies WorkspaceSeed

/** Starts a search for `term` on the seed's page, showing `group`. One seed, so the search starts once the page is picked. */
const searching = (term: string, group: SearchGroup = 'files', seed: WorkspaceSeed = prPage) =>
  withWorkspace({
    ...seed,
    setup: () => {
      seed.setup?.()
      const search = useSearch()
      search.start()
      search.term.value = term
      search.group.value = group
    },
  })

/** The Search tab just opened: the field waits for a term, with no counts yet. */
export const NothingTyped = meta.story({ decorators: [searching('')] })

/** `limit` in the changed files, in code the PR changed and code it didn't. */
export const FilesFound = meta.story({ decorators: [searching('limit')] })

/** `limit` in the description and the threads, one of them resolved. */
export const ConversationFound = meta.story({ decorators: [searching('limit', 'conversation')] })

/** `limit` in the items agents reported, some of them answered. */
export const AgentItemsFound = meta.story({
  decorators: [
    searching('limit', 'agent', { ...prPage, reports: Object.values(reports), items: Object.values(items) }),
  ],
})

/** Only the lines the PR added or removed. */
export const ChangedLinesOnly = meta.story({
  decorators: [
    searching('limit', 'files', {
      ...prPage,
      setup: () => void searchOptionsPreference.set({ ...searchOptionsPreference.ref.value, scope: 'changed' }),
    }),
  ],
})

export const NoMatches = meta.story({ decorators: [searching('nowhere to be found')] })

/** The files are still on their way, while the conversation's count is in. */
export const ReadingFiles = meta.story({
  decorators: [searching('limit', 'files', { ...prPage, prFiles: { ...prFiles, remote: { status: 'loading' } } })],
})

/** A stack page's threads, each with its PR's number. */
export const StackResults = meta.story({
  decorators: [
    searching('session', 'conversation', {
      repos: [WEB, API],
      snapshots: stackWithThreads,
      selection: { kind: 'stack', prKey: prs.sessionBanner.key },
      stackTab: 'conversation',
      history: stackHistory,
    }),
  ],
})

/** A generated file of 3,000 limits: only the rows on screen are drawn. */
export const ThousandsOfHits = meta.story({
  decorators: [searching('limit', 'files', { ...prPage, ...manyMatchesFixture })],
})
