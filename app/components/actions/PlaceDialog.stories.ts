import type { LocalWorktree } from '@core/domain/worktrees'
import preview from '../../../.storybook/preview'
import { prs, worktrees } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { useAppDialogs, type PlaceRequest } from '~/composables/useAppDialogs'
import PlaceDialog from './PlaceDialog.vue'

const meta = preview.meta({ component: PlaceDialog, parameters: { layout: 'fullscreen' } })

const pr = prs.settingsLayout

const onBranch: LocalWorktree = {
  ...worktrees[pr.repo]![0]!,
  path: '/Users/sam/code/web-settings',
  branch: pr.headRef,
  head: pr.headOid,
  isMain: false,
}
const behind: LocalWorktree = { ...onBranch, head: 'older', counts: { ahead: 0, behind: 2 } }
const detached: LocalWorktree = { ...onBranch, path: '/Users/sam/code/web-temp', branch: null }

const asks = (question: Pick<PlaceRequest, 'worktrees' | 'copy'>) => [
  withWorkspace({
    setup: () => void useAppDialogs().askPlace({ title: 'Where should Review run?', pr, ...question }),
  }),
]

export const FolderIsBehind = meta.story({ decorators: asks({ worktrees: [behind], copy: 'newest' }) })

export const SeveralFolders = meta.story({ decorators: asks({ worktrees: [behind, detached], copy: 'newest' }) })

/** An agent still works in rvu's copy, so it stays at the commit it has. */
export const CopyInUse = meta.story({ decorators: asks({ worktrees: [behind], copy: 'in use' }) })

/** A prompt in a terminal may change code, so rvu's copy won't do. */
export const NeedsACheckout = meta.story({ decorators: asks({ worktrees: [behind, detached], copy: null }) })
