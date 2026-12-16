import type { MentionableUser } from '@core/compose/editing'
import type { DocumentComment, DocumentRound } from '@core/documents/comments'
import type { DocumentEntry } from '@core/documents/documents'
import type { SavedStackName } from '@core/domain/stackNames'
import type { SeenHeads, StartingPointChoice } from '@core/domain/startingPoint'
import { emptyLocalState, type LocalState } from '@core/domain/threadView'
import type { LocalBranch, PullSnapshot, RepoLabel, Viewer } from '@core/domain/types'
import type { UnconfirmedChange } from '@core/domain/unconfirmed'
import type { SyncProgress } from '@core/sync/engine'
import type { RateBudget } from '@core/sync/interfaces'
import type { PrTab, Selection, StackTab } from '@core/views/selection'

export interface RepoSyncState {
  syncing: boolean
  pending: number
  lastSyncedAt: number | null
  error: string | null
  offline: boolean
  nextSyncAt: number | null
  /** How far an initial sync has got, kept at `done` once there. Null while only regular syncs ran. */
  progress: SyncProgress | null
}

// A desktop app has one workspace, so a single shared instance is the simple choice.
export const phase = ref<'loading' | 'ready' | 'auth_failed' | 'failed'>('loading')
export const failure = ref<string | null>(null)
export const viewer = shallowRef<Viewer | null>(null)
export const repos = ref<string[]>([])
/** Whether first-run setup shows. It's on when the workspace opens without repos. */
export const onboarding = ref(false)
/** The copy on screen: GitHub's, with the unconfirmed changes laid over it. */
export const snapshots = shallowRef(new Map<string, PullSnapshot>())
/** Writes not yet confirmed by GitHub, oldest first. Only in memory. */
export const unconfirmed = shallowRef<UnconfirmedChange[]>([])
export const syncStates = ref<Record<string, RepoSyncState>>({})
/** GitHub's rate limits by resource, as of the last sync. */
export const rateBudgets = shallowRef<Record<string, RateBudget>>({})
export const local = shallowRef<LocalState>(emptyLocalState())
export const prLoad = shallowRef<Record<string, 'loading' | 'done' | 'failed'>>({})
export const savedStackNames = shallowRef<Record<string, SavedStackName[]>>({})

export const localBranches = shallowRef<Record<string, LocalBranch[]>>({})
export const graphiteCheckouts = shallowRef<Record<string, boolean>>({})

export const selection = shallowRef<Selection>({ kind: 'folder', id: 'inbox' })
export const selectedThreadKey = ref<string | null>(null)

/** The heads each PR was seen at, by PR, for "Since you looked". */
export const seenHeads = shallowRef<Record<string, SeenHeads>>({})
/**
 * The PR or stack page arrived at last, by its subject's key: where the viewer picked to start from,
 * and whether arriving moved its seen heads. Only in memory.
 */
export const subjectVisit = shallowRef<{ key: string; choice: StartingPointChoice; newHead: boolean } | null>(null)
/** Heads GitHub answered 404 for, so starting points at them fall back to All changes. Only in memory. */
export const goneHeads = shallowRef<ReadonlySet<string>>(new Set())
/**
 * The subject the viewer navigated to and hasn't looked at yet, by its key, with its head then (null while
 * unknown) and when, which a sync before the look doesn't move. Restoring a place or going back sets nothing.
 */
export const arrivedAt = shallowRef<{ key: string; head: string | null; at: string } | null>(null)

/** What PR view shows. It stays as PRs change, so a stack can be read file by file. */
export const prTab = ref<PrTab>('conversation')

/** What the stack page shows. Opening a stack page starts it on PRs. */
export const stackTab = ref<StackTab>('prs')

export const reloading = ref(false)

/** The number of the PR being refreshed on its own, for the status line. */
export const refreshingPr = ref<number | null>(null)

/** Where the open thread starts. A new object each time, so reopening goes back there. */
export const openedAt = shallowRef<{ messageId: string | null }>({ messageId: null })

export const mentionables = shallowRef<Record<string, MentionableUser[]>>({})

/** The labels each repo offers, by repo. */
export const repoLabels = shallowRef<Record<string, RepoLabel[]>>({})

/** The markdown files in the Documents folder. */
export const documents = shallowRef<DocumentEntry[]>([])

/** The comments on all of them. */
export const documentComments = shallowRef<DocumentComment[]>([])

/** Each document's last round, with the text as it was copied. */
export const documentRounds = shallowRef<DocumentRound[]>([])
