import preview from '../../../.storybook/preview'
import { collapseKeys } from '@core/views/collapseKeys'
import {
  API,
  fileTexts,
  onBase,
  parentPushMissing,
  prFiles,
  prFilesHistory,
  prFilesWithLocal,
  prs,
  reviewedThenPushed,
  snapshots,
  twoChangedSinceReview,
  type SummaryFixture,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { checkoutsPreference } from '~/composables/preferences/settings'
import { useCollapsed } from '~/composables/useCollapsed'
import { usePrFiles } from '~/composables/usePrFiles'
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
      // The picked file outlives a story, so each one picks its own.
      setup: () => usePrFiles().select('server/export.ts'),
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

/** The PR on its Files tab, with the history its heads need and a local branch `ahead` commits ahead. */
const showing = ({ snapshot, history, seenHeads }: SummaryFixture, ahead = 0, { unfolded = false } = {}) =>
  withWorkspace({
    snapshots: [snapshot],
    history,
    seenHeads,
    selection: { kind: 'pr', prKey: snapshot.pr.key },
    prFiles: prFilesWithLocal(snapshot.pr.headOid, ahead),
    // Whether the unchanged files are folded outlives a story, so each one sets it.
    setup: () => useCollapsed().setCollapsed([collapseKeys.unchangedFiles(snapshot.pr.key)], !unfolded),
  })

/** sam reviewed jonas's PR, then it got two pushes: the starting point and its push count lead the line. */
export const SinceYourReview = meta.story({ decorators: [showing(reviewedThenPushed)] })

/** The files the pushes changed first, the others folded into one dim group. */
export const UnchangedFolded = meta.story({ decorators: [showing(twoChangedSinceReview)] })

/** The group unfolded, its files listed in folders as the others are. */
export const UnchangedOpen = meta.story({ decorators: [showing(reviewedThenPushed, 0, { unfolded: true })] })

/** The pushes left every file as it was reviewed, so all of them sit in the folded group. */
export const NothingNewSince = meta.story({
  decorators: [
    showing({
      ...reviewedThenPushed,
      history: onBase(reviewedThenPushed.snapshot.pr.baseOid, { s0: [], s1: [], s2: [], s3: [] }),
    }),
  ],
})

/** The local branch is two commits ahead, which the Local option marks instead of the status line. */
export const LocalAhead = meta.story({ decorators: [showing(reviewedThenPushed, 2)] })

/** The head sam reviewed sits on a parent push GitHub left off the timeline, so the line can't count. */
export const CantTell = meta.story({ decorators: [showing(parentPushMissing)] })

/** A repo added before checkouts were required: no switch, the starting point first, then Set local checkout…. */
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
