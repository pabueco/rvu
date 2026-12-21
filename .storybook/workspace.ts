// Puts a story's state into the app's own refs, so the real views derive from it.
import type { Decorator } from '@storybook-vue/nuxt'
import { h } from 'vue'
import type { Inspection } from '@core/actions/inspection'
import type { ActionRun } from '@core/actions/run'
import type { RunState } from '@core/actions/runState'
import type { Conversation } from '@core/agents/conversation'
import type { Item, Report } from '@core/agents/reports'
import type { MentionableUser } from '@core/compose/editing'
import type { DocumentComment, DocumentRound } from '@core/documents/comments'
import type { DocumentEntry } from '@core/documents/documents'
import type { SeenHeads } from '@core/domain/startingPoint'
import type { SavedStackName } from '@core/domain/stackNames'
import type { LocalBranch, PullSnapshot, RepoLabel, Viewer } from '@core/domain/types'
import type { LocalWorktree } from '@core/domain/worktrees'
import type { Draft } from '@core/drafts/drafts'
import { emptyLocalState, type LocalState } from '@core/domain/threadView'
import type { RepoSuggestion } from '@core/sync/interfaces'
import type { PrTab, Selection, StackTab } from '@core/views/selection'
import { agentSelection, reportOnScreen } from '~/composables/agentSelection'
import { overrides as collapsed } from '~/composables/collapsed/overrides'
import { useActionRuns } from '~/composables/useActionRuns'
import { useActivityPage } from '~/composables/useActivityPage'
import { setQuestions, useAgentQuestions } from '~/composables/useAgentQuestions'
import { useAppDialogs } from '~/composables/useAppDialogs'
import { resetCommentWriting } from '~/composables/useCommentWriting'
import { resetDocumentComments } from '~/composables/useDocumentComments'
import { resetDocuments } from '~/composables/useDocuments'
import { useDrafts } from '~/composables/useDrafts'
import { useFind } from '~/composables/useFind'
import { setInspections } from '~/composables/useInspections'
import { resetPrActions } from '~/composables/usePrActions'
import { usePrSelection } from '~/composables/usePrSelection'
import { resetPrSummary } from '~/composables/usePrSummary'
import { useFiles } from '~/composables/useFiles'
import { setReports, useReports } from '~/composables/useReports'
import { useRunPanel } from '~/composables/useRunPanel'
import { useSearch } from '~/composables/useSearch'
import { useWorktrees } from '~/composables/useWorktrees'
import { state as prFilesState, type PrFiles } from '~/composables/files/load'
import { stackFiles } from '~/composables/files/stack'
import * as preferences from '~/composables/preferences/settings'
import { clearHistory } from '~/composables/workspace/history'
import * as workspace from '~/composables/workspace/state'
import type { RepoSyncState } from '~/composables/workspace/state'
import { checkouts, viewer as fixtureViewer } from './fixtures'
import { storyDocuments, storyGit, type StoryHistory } from './platform/tauri'
import { hostFixtures, storySettings } from './services'

export interface WorkspaceSeed {
  viewer?: Viewer | null
  phase?: 'loading' | 'ready' | 'auth_failed' | 'failed'
  onboarding?: boolean
  repos?: string[]
  snapshots?: PullSnapshot[]
  syncStates?: Record<string, RepoSyncState>
  local?: LocalState
  seenHeads?: Record<string, SeenHeads>
  selection?: Selection
  selectedThreadKey?: string | null
  prTab?: PrTab
  stackTab?: StackTab
  localBranches?: Record<string, LocalBranch[]>
  repoLabels?: Record<string, RepoLabel[]>
  mentionables?: Record<string, MentionableUser[]>
  drafts?: Draft[]
  runs?: ActionRun[]
  /** What running runs last said about themselves, by run id. */
  runStates?: Record<string, RunState>
  /** The ids of the running sessions that need the user or finished their turn. */
  runNews?: string[]
  /** Questions to agents, with their messages. */
  questions?: Conversation[]
  /** Reports by agents, and their items. */
  reports?: Report[]
  items?: Item[]
  /** The newest inspection of each PR, and the PRs whose inspection is going. */
  inspections?: Inspection[]
  inspecting?: string[]
  worktrees?: Record<string, LocalWorktree[]>
  prFiles?: PrFiles | null
  /** What the host suggests in onboarding. */
  involvedRepos?: RepoSuggestion[]
  /** File text in the checkouts, by `${commit}:${path}`. Needs a history that has the commits. */
  files?: Record<string, string>
  /** The repos' history in their checkouts, which comparing reads. Every repo gets its fixture checkout. */
  history?: StoryHistory
  /** The Documents folder's files. */
  documents?: DocumentEntry[]
  /** The comments on them. */
  documentComments?: DocumentComment[]
  /** Each document's last round. Its entry needs the same one as its `lastRound`. */
  documentRounds?: DocumentRound[]
  /** What reading a document answers, by its path. A path without one isn't there. */
  documentTexts?: Record<string, string>
  /** Stack names, as if named before, by repo. */
  savedStackNames?: Record<string, SavedStackName[]>
  /** Anything else, such as setting a preference or opening a dialog. Runs after the rest. */
  setup?: () => void
}

/** Every preference back at its default. Async, so it runs before the story renders. */
export async function resetPreferences() {
  storySettings.clear()
  await preferences.loadPreferences()
  const loadedByFeatures = [
    preferences.themePreference,
    preferences.editorPreference,
    preferences.codeDisplayPreference,
    preferences.notificationsPreference,
    preferences.actionsPreference,
    preferences.inspectionDefaultsAddedPreference,
    preferences.runPanelOpenPreference,
    preferences.autoSendPreference,
    preferences.filesSourcePreference,
    preferences.searchOptionsPreference,
    preferences.stackNameStylePreference,
  ]
  for (const preference of loadedByFeatures) await preference.load()
}

/**
 * The workspace as it is before anything loads, but open, with the fixture viewer. Runs while
 * rendering, as the feature composables holding drafts, runs and worktrees need the Nuxt app.
 */
export function resetWorkspace() {
  workspace.phase.value = 'ready'
  workspace.failure.value = null
  workspace.viewer.value = fixtureViewer
  workspace.repos.value = []
  workspace.onboarding.value = false
  workspace.snapshots.value = new Map()
  workspace.unconfirmed.value = []
  workspace.syncStates.value = {}
  workspace.rateBudgets.value = {}
  workspace.local.value = emptyLocalState()
  workspace.prLoad.value = {}
  workspace.savedStackNames.value = {}
  workspace.localBranches.value = {}
  workspace.graphiteCheckouts.value = {}
  workspace.selection.value = { kind: 'folder', id: 'inbox' }
  workspace.selectedThreadKey.value = null
  workspace.seenHeads.value = {}
  workspace.subjectVisit.value = null
  workspace.goneHeads.value = new Set()
  workspace.arrivedAt.value = null
  workspace.prTab.value = 'conversation'
  workspace.stackTab.value = 'prs'
  workspace.reloading.value = false
  workspace.refreshingPr.value = null
  workspace.openedAt.value = { messageId: null }
  workspace.mentionables.value = {}
  workspace.repoLabels.value = {}
  workspace.documents.value = []
  workspace.documentComments.value = []
  workspace.documentRounds.value = []

  closeDialogs()
  const find = useFind()
  find.close()
  find.query.value = ''
  useDrafts().drafts.value = new Map()
  usePrSelection().setSelecting(false)
  const actionRuns = useActionRuns()
  actionRuns.runs.value = []
  actionRuns.states.value = new Map()
  actionRuns.starting.value = new Set()
  actionRuns.sessionNews.value = new Set()
  reportOnScreen.value = null
  useRunPanel().openedFor.value = new Set()
  resetPrActions()
  setQuestions([])
  useAgentQuestions().closePanel()
  setReports([], [])
  setInspections([])
  agentSelection.value = null
  collapsed.value = {}
  useWorktrees().worktrees.value = {}
  prFilesState.value = null
  stackFiles.value = null
  resetPrSummary()
  resetDocuments()
  resetDocumentComments()
  resetCommentWriting()
  useFiles().wholeFiles.value = new Set()
  useSearch().clear()
  const activity = useActivityPage()
  activity.earlierDays.value = 0
  activity.cursor.value = null
  activity.collapsedEntries.value = new Set()
  hostFixtures.involvedRepos = []
  storyGit.files = new Map()
  clearHistory()
  storyGit.worktrees.clear()
  storyGit.statuses.clear()
  storyGit.remotes.clear()
  storyGit.history = null
  storyDocuments.clear()
}

/** A story opens its dialog itself; one left open by the last story would show over this one. */
function closeDialogs() {
  const dialogs = useAppDialogs()
  dialogs.settingsOpen.value = false
  dialogs.settingsPane.value = 'general'
  dialogs.helpOpen.value = false
  dialogs.shortcutsOpen.value = false
  dialogs.commandBarOpen.value = false
  dialogs.addRepoOpen.value = false
  dialogs.linkRuleEdit.value = null
  dialogs.actionEdit.value = null
  dialogs.agentEdit.value = null
  dialogs.stopRunsRequest.value = null
  dialogs.confirmRequest.value = null
  dialogs.choiceRequest.value = null
}

/**
 * Has the git stand-in answer with these worktrees, as `git` would print them, for pages that
 * read git again when they open. A repo's main worktree is its checkout.
 */
function answerGitWith(worktrees: Record<string, LocalWorktree[]>) {
  for (const list of Object.values(worktrees)) {
    const checkout = list.find(w => w.isMain)?.path
    if (checkout) storyGit.worktrees.set(checkout, list.map(porcelain).join(''))
    for (const w of list) {
      storyGit.statuses.set(w.path, {
        status: '1 .M N... 100644 100644 100644 a b file.ts\0'.repeat(w.changes ?? 0),
        lastCommit: w.lastCommitAt ?? '',
        counts: w.counts ? `${String(w.counts.behind)}\t${String(w.counts.ahead)}` : null,
      })
    }
  }
}

/** Has the git stand-in answer with this history in every repo's checkout, with `origin` pointing at the repo. */
function answerHistoryWith(history: StoryHistory) {
  storyGit.history = history
  for (const [repo, checkout] of Object.entries(checkouts)) {
    storyGit.remotes.set(checkout, `origin\tgit@github.com:${repo}.git (fetch)\n`)
  }
  void preferences.checkoutsPreference.set(checkouts)
}

const porcelain = (w: LocalWorktree) =>
  `worktree ${w.path}\0HEAD ${w.head ?? ''}\0${w.branch ? `branch refs/heads/${w.branch}` : 'detached'}\0\0`

/** Applies only what the seed names, over what's there. */
export function seedWorkspace(seed: WorkspaceSeed) {
  if (seed.viewer !== undefined) workspace.viewer.value = seed.viewer
  if (seed.phase) workspace.phase.value = seed.phase
  if (seed.onboarding !== undefined) workspace.onboarding.value = seed.onboarding
  if (seed.repos) workspace.repos.value = seed.repos
  if (seed.snapshots) workspace.snapshots.value = new Map(seed.snapshots.map(s => [s.pr.key, s]))
  if (seed.syncStates) workspace.syncStates.value = seed.syncStates
  if (seed.local) workspace.local.value = seed.local
  if (seed.seenHeads) workspace.seenHeads.value = seed.seenHeads
  if (seed.selection) workspace.selection.value = seed.selection
  if (seed.selectedThreadKey !== undefined) workspace.selectedThreadKey.value = seed.selectedThreadKey
  if (seed.prTab) workspace.prTab.value = seed.prTab
  if (seed.stackTab) workspace.stackTab.value = seed.stackTab
  if (seed.localBranches) workspace.localBranches.value = seed.localBranches
  if (seed.repoLabels) workspace.repoLabels.value = seed.repoLabels
  if (seed.mentionables) workspace.mentionables.value = seed.mentionables
  if (seed.savedStackNames) workspace.savedStackNames.value = seed.savedStackNames
  if (seed.drafts) useDrafts().drafts.value = new Map(seed.drafts.map(d => [d.threadKey, d]))
  if (seed.runs) useActionRuns().runs.value = seed.runs
  if (seed.runStates) useActionRuns().states.value = new Map(Object.entries(seed.runStates))
  if (seed.runNews) useActionRuns().sessionNews.value = new Set(seed.runNews)
  if (seed.questions) setQuestions(seed.questions)
  if (seed.reports || seed.items) {
    const { reports, items } = useReports()
    setReports(seed.reports ?? reports.value, seed.items ?? items.value)
  }
  if (seed.inspections) setInspections(seed.inspections, seed.inspecting)
  if (seed.worktrees) {
    useWorktrees().worktrees.value = seed.worktrees
    answerGitWith(seed.worktrees)
  }
  if (seed.prFiles !== undefined) prFilesState.value = seed.prFiles
  if (seed.involvedRepos) hostFixtures.involvedRepos = seed.involvedRepos
  if (seed.files) storyGit.files = new Map(Object.entries(seed.files))
  if (seed.history) answerHistoryWith(seed.history)
  if (seed.documents) workspace.documents.value = seed.documents
  if (seed.documentComments) workspace.documentComments.value = seed.documentComments
  if (seed.documentRounds) workspace.documentRounds.value = seed.documentRounds
  if (seed.documentTexts) for (const [path, text] of Object.entries(seed.documentTexts)) storyDocuments.set(path, text)
  seed.setup?.()
}

/**
 * A decorator that seeds the workspace before the story renders. On a meta it's the file's
 * shared state, and a story's own one adds to it, as the meta's seeds first.
 */
export function withWorkspace(seed: WorkspaceSeed): Decorator {
  return story => ({
    setup() {
      seedWorkspace(seed)
      return () => h(story())
    },
  })
}
