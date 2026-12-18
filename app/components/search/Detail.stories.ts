import preview from '../../../.storybook/preview'
import { API, items, longFileFixture, prFilesHistory, prs, reports, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace, type WorkspaceSeed } from '../../../.storybook/workspace'
import { pickFor, type SearchGroup } from '@core/views/prSearch'
import { useSearch } from '~/composables/useSearch'
import Detail from './Detail.vue'

const meta = preview.meta({
  component: Detail,
  decorators: [inFrame('w-[900px] h-[760px]')],
  parameters: { layout: 'fullscreen' },
})

/** #12's page with a long file whose hunks have unchanged lines between them, as the Search tab shows it. */
const prPage = {
  repos: [API],
  snapshots,
  selection: { kind: 'pr', prKey: prs.rateLimit.key },
  prTab: 'search',
  prFiles: longFileFixture.prFiles,
  files: longFileFixture.files,
  history: prFilesHistory,
  reports: Object.values(reports),
  items: Object.values(items),
} satisfies WorkspaceSeed

/** Searches for `term` and picks the first result of `group`, or `pick`'s choice. */
const picking = (term: string, group: SearchGroup, choose: (search: ReturnType<typeof useSearch>) => void) =>
  withWorkspace({
    ...prPage,
    setup: () => {
      const search = useSearch()
      search.start()
      search.term.value = term
      search.group.value = group
      choose(search)
    },
  })

const firstOf = (search: ReturnType<typeof useSearch>) => {
  const target = search.rows.value.map(pickFor).find(found => found !== null)
  if (target) search.pick(target)
}

/** Line 35 of the long file is unchanged, so its gap unfolds to show it, tinted. */
export const FilePicked = meta.story({
  decorators: [
    picking('limit35', 'files', search =>
      search.pick({ kind: 'file', path: longFileFixture.path, side: 'new', line: 35 }),
    ),
  ],
})

/** The thread opens at the comment that matched, lit up. */
export const ThreadPicked = meta.story({ decorators: [picking('limit', 'conversation', firstOf)] })

/** An agent item, as the Agent tab shows it. */
export const ItemPicked = meta.story({ decorators: [picking('limit', 'agent', firstOf)] })

export const NothingPicked = meta.story({ decorators: [picking('limit', 'files', () => {})] })
