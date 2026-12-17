import preview from '../../../.storybook/preview'
import type { StartingPointChoice } from '@core/domain/startingPoint'
import { collapseKeys } from '@core/views/collapseKeys'
import {
  API,
  fileTexts,
  items,
  onBase,
  prFiles,
  prFilesChangedSinceSeen,
  prFilesHistory,
  prFilesWithLocal,
  prs,
  reports,
  reviewedThenPushed,
  snapshots,
  twoChangedSinceReview,
  type SummaryFixture,
  viewer,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { checkoutsPreference } from '~/composables/preferences/settings'
import { useCollapsed } from '~/composables/useCollapsed'
import { useFiles } from '~/composables/useFiles'
import { useStartingPoint } from '~/composables/useStartingPoint'
import FileList from './FileList.vue'

const meta = preview.meta({
  component: FileList,
  decorators: [
    inFrame('w-[380px] h-[600px]'),
    withWorkspace({
      repos: [API],
      snapshots,
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'files',
      prFiles,
      files: fileTexts,
      history: prFilesHistory,
      // The picked file and filter outlive a story, so each one sets its own.
      setup: () => {
        useFiles().select('server/export.ts')
        useFiles().commentFilter.value = null
      },
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const Tree = meta.story({})

export const AllSeen = meta.story({
  decorators: [
    withWorkspace({
      prFiles: {
        ...prFiles,
        viewed: Object.fromEntries(
          prFiles.remote.status === 'ready' ? prFiles.remote.value.map(f => [f.path, 'viewed' as const]) : [],
        ),
      },
    }),
  ],
})

export const Loading = meta.story({
  decorators: [withWorkspace({ prFiles: { ...prFiles, remote: { status: 'loading' } } })],
})

export const Failed = meta.story({
  decorators: [
    withWorkspace({ prFiles: { ...prFiles, remote: { status: 'failed', error: 'GitHub answered 502 Bad Gateway.' } } }),
  ],
})

/** export.ts was seen before a push changed it, and a local commit edits rateLimit.ts: each row's icon says which. */
export const ChangedSinceSeen = meta.story({ decorators: [withWorkspace({ prFiles: prFilesChangedSinceSeen })] })

const SINCE_REVIEW: StartingPointChoice = { kind: 'review', login: viewer.login }

/**
 * The PR on its Files tab, with the history its heads need and a local branch `ahead` commits
 * ahead, starting where `since` says.
 */
const showing = (
  { snapshot, history, seenHeads }: SummaryFixture,
  ahead = 0,
  { unfolded = false, since }: { unfolded?: boolean; since?: StartingPointChoice } = {},
) =>
  withWorkspace({
    snapshots: [snapshot],
    history,
    seenHeads,
    selection: { kind: 'pr', prKey: snapshot.pr.key },
    prFiles: prFilesWithLocal(snapshot.pr.headOid, ahead),
    setup: () => {
      // Whether the unchanged files are folded outlives a story, so each one sets it.
      useCollapsed().setCollapsed([collapseKeys.unchangedFiles(snapshot.pr.key)], !unfolded)
      if (since) useStartingPoint().pick(since)
    },
  })

/** The files the pushes changed first, the others folded into one dim group. */
export const UnchangedFolded = meta.story({
  decorators: [showing(twoChangedSinceReview, 0, { since: SINCE_REVIEW })],
})

/** The group unfolded, its files listed in folders as the others are. */
export const UnchangedOpen = meta.story({
  decorators: [showing(reviewedThenPushed, 0, { unfolded: true, since: SINCE_REVIEW })],
})

/** The pushes left every file as it was reviewed, so all of them sit in the folded group. */
export const NothingNewSince = meta.story({
  decorators: [
    showing(
      {
        ...reviewedThenPushed,
        history: onBase(reviewedThenPushed.snapshot.pr.baseOid, { s0: [], s1: [], s2: [], s3: [] }),
      },
      0,
      { since: SINCE_REVIEW },
    ),
  ],
})

/** Since sam's review, while git still compares: every file listed, and a line under them saying so. */
export const ComparingSinceYourReview = meta.story({
  decorators: [
    showing(
      {
        ...reviewedThenPushed,
        history: {
          ...reviewedThenPushed.history,
          diffs: Object.fromEntries(Object.keys(reviewedThenPushed.history.diffs).map(range => [range, 'pending'])),
        },
      },
      0,
      { since: SINCE_REVIEW },
    ),
  ],
})

const withItems = withWorkspace({ reports: Object.values(reports), items: Object.values(items) })

/** A robot on the files agents reported items in, blue where one needs the user. */
export const WithItems = meta.story({ decorators: [withItems] })

/** Only the files with items. */
export const LocalAgentPicked = meta.story({
  decorators: [withItems, withWorkspace({ setup: () => void (useFiles().commentFilter.value = { kind: 'agent' }) })],
})

/** The local branch is two commits ahead, which the Local option marks. */
export const LocalAhead = meta.story({ decorators: [showing(reviewedThenPushed, 2)] })

/** A repo added before checkouts were required: no switch, only why, then Set local checkout…. */
export const NoCheckout = meta.story({
  decorators: [
    withWorkspace({
      snapshots: [reviewedThenPushed.snapshot],
      history: reviewedThenPushed.history,
      seenHeads: reviewedThenPushed.seenHeads,
      selection: { kind: 'pr', prKey: reviewedThenPushed.snapshot.pr.key },
      prFiles: { ...prFiles, headOid: reviewedThenPushed.snapshot.pr.headOid },
      setup: () => void checkoutsPreference.set({}),
    }),
  ],
})
