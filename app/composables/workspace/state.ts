import type { MentionableUser } from '@core/compose/editing'
import type { SavedStackName } from '@core/domain/stackNames'
import { emptyLocalState, type LocalState } from '@core/domain/threadView'
import type { LocalBranch, PullSnapshot, Viewer } from '@core/domain/types'
import type { RateBudget } from '@core/sync/interfaces'
import type { FolderId } from '@core/views/folders'

export interface RepoSyncState {
  syncing: boolean
  pending: number
  lastSyncedAt: number | null
  error: string | null
  offline: boolean
  nextSyncAt: number | null
}

// A desktop app has one workspace, so a single shared instance is the simple choice.
export const phase = ref<'loading' | 'ready' | 'auth_failed' | 'failed'>('loading')
export const failure = ref<string | null>(null)
export const viewer = shallowRef<Viewer | null>(null)
export const repos = ref<string[]>([])
export const snapshots = shallowRef(new Map<string, PullSnapshot>())
export const syncStates = ref<Record<string, RepoSyncState>>({})
/** GitHub's rate limits by resource, as of the last sync. */
export const rateBudgets = shallowRef<Record<string, RateBudget>>({})
export const local = shallowRef<LocalState>(emptyLocalState())
export const prLoad = shallowRef<Record<string, 'loading' | 'done' | 'failed'>>({})
export const savedStackNames = shallowRef<Record<string, SavedStackName[]>>({})
export const stackNamesEnabled = shallowRef(true)

export const localBranches = shallowRef<Record<string, LocalBranch[]>>({})
export const graphiteCheckouts = shallowRef<Record<string, boolean>>({})

export type Selection =
  | { kind: 'folder'; id: FolderId }
  | { kind: 'pr'; prKey: string }
  /** The stacks and PRs the viewer has a part in, of the repo `overviewRepo` picks. */
  | { kind: 'overview' }
  /** Every folder the repos are checked out in. */
  | { kind: 'worktrees' }

/** A page of its own across both panes, with no threads to open. */
export const isPage = (place: Selection) => place.kind === 'overview' || place.kind === 'worktrees'

export const selection = shallowRef<Selection>({ kind: 'folder', id: 'inbox' })
export const selectedThreadKey = ref<string | null>(null)

/** What PR view shows. It stays as PRs change, so a stack can be read file by file. */
export type PrTab = 'conversation' | 'files' | 'stack'
export const prTab = ref<PrTab>('conversation')

export const reloading = ref(false)

/** The number of the PR being refreshed on its own, for the status line. */
export const refreshingPr = ref<number | null>(null)

/** Where the open thread starts. A new object each time, so reopening goes back there. */
export const openedAt = shallowRef<{ messageId: string | null }>({ messageId: null })

export const mentionables = shallowRef<Record<string, MentionableUser[]>>({})
