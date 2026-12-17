// The one place that knows the composables. Scenarios speak in what the person does and
// sees, and this maps that onto today's composables, so reshaping them only changes this file.
import { useToast } from '#imports'
import { afterEach, vi } from 'vitest'
import type { Action } from '@core/actions/action'
import type { Agent, RunAgent } from '@core/agents/agent'
import type { Conversation, QuestionSubject } from '@core/agents/conversation'
import type { CodeVersion } from '@core/agents/references'
import type { DismissReason, Finding, FindingSection } from '@core/agents/findings'
import type { Item, ItemAnswer, Report } from '@core/agents/reports'
import type { Review, ThreadVerdict } from '@core/agents/review'
import type { ReviewType } from '@core/agents/reviewType'
import type { ItemRef } from '@core/actions/items'
import type { StartOptions } from '@core/actions/run'
import { runStatus, type RunStatus } from '@core/actions/runState'
import { sessionOf, type TerminalSession } from '@core/actions/session'
import type { AgentSelection } from '@core/domain/agentSelection'
import type { NotificationSettings } from '@core/domain/notifications'
import { editKey, editTargetOf, isNewComment, newDescriptionTarget, type DraftStatus } from '@core/drafts/drafts'
import {
  canResolve,
  type CommentPlace,
  type PullRequest,
  type ReactionContent,
  type ReviewVerdict,
} from '@core/domain/types'
import { plural } from '@core/domain/words'
import { wordsState, type WordsState } from '@core/documents/comments'
import type { SeenState } from '@core/domain/fileSeen'
import type { FileSource } from '@core/domain/prFiles'
import type { StartingPointChoice } from '@core/domain/startingPoint'
import type { ThreadState } from '@core/domain/threadState'
import type { SyncProgress } from '@core/sync/engine'
import type { RepoSuggestion } from '@core/sync/interfaces'
import { visibleRows } from '@core/views/agentList'
import { collapseKeys } from '@core/views/collapseKeys'
import { entryKey } from '@core/views/runList'
import type { CommentFilter, CommentMenu } from '@core/views/diffComments'
import { filesOf } from '@core/views/fileTree'
import { partOrder, type PartGroup } from '@core/views/partList'
import type { AgentSegment, PrTab, StackTab } from '@core/views/selection'
import type { WorktreeGroupId } from '@core/views/worktrees'
import { mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, effectScope } from 'vue'
import { CONTENT_TEXT_SIZE, IMAGE_MAX_WIDTH, UI_ZOOM } from '~/lib/displaySize'
import { errorText } from '~/lib/errorText'
import { pickChanges, startStates } from '~/lib/mixedPick'
import { spellLogins } from '~/lib/reviewerPicker'
import type { ShortcutId } from '~/lib/shortcuts'
import type { DocumentContent } from '~/composables/useDocuments'
import type FindingListComponent from '~/components/agent/FindingList.vue'
import type NoReviewComponent from '~/components/agent/NoReview.vue'
import type SidePanelComponent from '~/components/agent/SidePanel.vue'
import type ItemComponent from '~/components/agent/Item.vue'
import type ReportComponent from '~/components/agent/Report.vue'
import type QuestionDetailComponent from '~/components/agent/QuestionDetail.vue'
import { addSettingToDb, createWorld, setWorld, type World } from './world'

/** The bounds the size settings are held to. */
export const SIZE_BOUNDS = { UI_ZOOM, CONTENT_TEXT_SIZE, IMAGE_MAX_WIDTH }

/** The saved settings a person changes in the settings pages, by the name they have there. */
export type SettingName =
  | 'overviewFilter'
  | 'overviewSort'
  | 'ignoredLogins'
  | 'countedBots'
  | 'reviewBots'
  | 'requireAllApprovals'
  | 'linkRules'
  | 'titleFormat'
  | 'prListDensity'
  | 'replyPlacement'
  | 'splitPreview'
  | 'showAvatars'
  | 'sidebarHidden'
  | 'uiZoom'
  | 'contentTextSize'
  | 'documentReading'
  | 'documentMarksHidden'
  | 'imageMaxWidth'
  | 'showInMenuBar'

/** What a person picks in a PR's menus, header and shortcuts. */
export type PrCommand =
  | 'open PR view'
  | 'open PR'
  | 'open thread'
  | 'open on GitHub'
  | 'open checks'
  | 'open file on GitHub'
  | 'open in editor'
  | 'open worktree'
  | 'refresh'
  | 'discard pending review'
  | 'copy path'
  | 'copy plain path'
  | 'copy thread link'
  | 'copy branch'
  | 'copy checkout'
  | 'copy local checkout'
  | 'copy PR link'
  | 'copy GitHub link'
  | 'copy title'
  | 'edit description'

/** An item of the stack page's ⋯ menu. */
export type StackMenuAction = 'copy links' | 'copy checkout' | 'copy local checkout' | 'copy name' | 'refresh'

/** The states a PR is moved to from its header. */
export type PrStateTarget = 'open' | 'draft' | 'closed'

/** The bulk changes of state, by what they do to each PR. */
export type BulkStateChange = 'ready' | 'draft'

export interface App {
  // Workspace
  world: World
  /** Lets every promise and every timer that's already due run, without time passing. */
  settle(): Promise<void>
  passTime(ms: number): Promise<void>
  /** Quits and opens again, on the same database and host. */
  restart(): Promise<App>
  shutdown(): void
  phase(): 'loading' | 'ready' | 'auth_failed' | 'failed'
  /** Why the app didn't open, or null. */
  failure(): string | null
  /** The window gains or loses the person's attention. */
  focus(focused: boolean): Promise<void>
  /** What the status line shows for a repo's sync. */
  syncState(repo: string): { pending: number; error: string | null }
  /** How far the repo's initial sync has got, or null if it only had regular ones. */
  syncProgress(repo: string): SyncProgress | null
  /** "Try again" on a repo whose initial sync failed. */
  retrySync(repo: string): Promise<void>
  /** Repos whose first sync hasn't finished, so they have nothing to show yet. */
  loadingRepos(): string[]
  /** The first-run setup shows. */
  onboardingActive(): boolean
  finishOnboarding(): Promise<void>
  suggestRepos(): Promise<RepoSuggestion[]>
  inbox(): { threadKey: string; title: string }[]
  /** The threads in the Waiting folder. */
  waiting(): { threadKey: string }[]
  /** Whether the thread shows as unread. */
  isUnread(threadKey: string): boolean
  /** The state the thread shows in. */
  threadState(threadKey: string): ThreadState
  /** Resolves or reopens the thread on GitHub, going on from it if it was open. Failures show as toasts. */
  resolve(threadKey: string, resolved: boolean): Promise<void>
  /** Whether the thread shows as resolved. */
  isResolved(threadKey: string): boolean
  /** The "Resolve" button on a section of the open PR, by the section's key, such as `done`. Waits for GitHub. */
  resolveAll(groupKey: string): Promise<void>
  /** Hides the thread locally until someone writes in it again, going on from it if it was open. */
  markDone(threadKey: string): Promise<void>
  markRead(threadKey: string): Promise<void>
  markUnread(threadKey: string): Promise<void>
  /** Takes back marking it done. */
  clearOverride(threadKey: string): Promise<void>
  setting(name: SettingName): unknown
  changeSetting(name: SettingName, value: unknown): Promise<void>
  /** The repos in the sidebar. */
  repos(): string[]
  /** The person adds a repo. Says what went wrong, or null. */
  addRepo(input: string, options?: { initial?: boolean }): Promise<string | null>
  removeRepo(repo: string): Promise<void>
  /** Opens a sidebar place. Worktrees and the overview are pages of their own. */
  select(place: 'inbox' | 'waiting' | 'actions' | 'drafts' | 'documents' | 'overview' | 'worktrees'): Promise<void>
  /** Clicks a PR of `o/r` in the sidebar. */
  openPr(number: number): Promise<void>
  /** Opens a thread from the list or the PR view. */
  openThread(threadKey: string): Promise<void>
  /** Opens a thread in PR view at one of its messages, as an Activity line does. */
  openInPrViewAt(threadKey: string, messageId: string): Promise<void>
  back(): Promise<void>
  forward(): Promise<void>
  /** What's open: the folder (`id`), the PR (`prKey`) and the thread in it. */
  place(): { kind: string; id?: string; prKey?: string; threadKey: string | null }
  /** The message the open thread was opened at, such as an edit draft's. */
  openedMessage(): string | null
  /** The PR the viewer navigated to and hasn't looked at yet, and its head then. */
  arrivedAt(): { prKey: string; head: string | null } | null
  /** Where the viewer's pick on the PR page says to start from. */
  startingPoint(): StartingPointChoice
  pickStartingPoint(choice: StartingPointChoice): Promise<void>
  showTab(tab: PrTab): Promise<void>
  /**
   * The Conversation tab of the PR on screen: the threads it lists above its quiet line, by key and the
   * description left out, the sections shown collapsed there, those folded into the line, and its words.
   * `lineOpens` is whether clicking the line opens or folds anything, and `belowLine` the sections it shows
   * under itself once unfolded, which don't fold on their own.
   */
  conversationTab(): {
    listed: string[]
    collapsed: string[]
    quiet: string[]
    line: string | null
    lineOpens: boolean
    belowLine: { section: string; threads: string[] }[]
  }
  /** Opens or folds the Conversation tab's quiet line. */
  toggleQuietLine(): Promise<void>
  /** The counts beside the PR's tabs. Undefined where none shows. */
  tabCounts(): { conversation: number | undefined; files: string | undefined }
  /** The count beside the PR's Agent tab: the items that need the viewer. */
  agentTabCount(): number | undefined
  /** The pill before the starting point picker, offering the reference something came back since. Null while none shows. */
  pill(): { label: string; color: 'primary' | 'neutral' } | null
  /** Clicks the pill, which picks its reference. */
  takePill(): Promise<void>
  // Files
  prTab(): PrTab
  /** Opens PR `o/r#<number>` on its Files tab. */
  openFiles(number: number): Promise<void>
  /** The files listed, in order, and whether each was seen. The difference has no seen. */
  files(): { path: string; seen: SeenState | null }[]
  selectedFile(): string | null
  /** The places in its stack of the PRs that changed the file, as its row's badges show them. */
  fileBadges(path: string): number[]
  /** Whether the stack page's Files tab asks for a local checkout. */
  needsCheckout(): boolean
  /** A badge after the stack's file's path in its diff: opens PR `o/r#<number>`'s Files tab at the file. */
  openFileIn(path: string, number: number): Promise<void>
  /** The file in front of the viewer, which file keys act on, and whether it was seen. */
  fileOnScreen(): { path: string; seen: SeenState | null } | null
  /** Ticks the file seen, or not. With `advance`, as from the diff, it goes on to the next unseen file. */
  toggleSeen(path: string, options?: { advance: boolean }): Promise<void>
  nextUnseen(): Promise<void>
  /** Which version the Files tab shows. */
  fileSource(): FileSource
  setFileSource(source: 'remote' | 'local'): Promise<void>
  /** Where the repo is cloned on this machine, or null for nowhere. */
  setCheckout(repo: string, path: string | null): Promise<void>
  /** Picks the repo's checkout in the native folder picker, as the menus do. */
  chooseCheckout(repo: string): Promise<void>
  /** Where each repo is cloned, by repo. */
  checkouts(): Record<string, string>
  /** Both versions of the file, as its diff loads them. */
  fileContents(path: string): Promise<{ old: string; new: string }>
  /** What the Comments menu above the file list counts. */
  commentMenu(): CommentMenu
  /** Picks an item of the Comments menu, or clears it with null. */
  setCommentFilter(filter: CommentFilter | null): Promise<void>
  /** "Hide resolved threads" in the file list's view menu. */
  setHideResolved(on: boolean): Promise<void>
  /** The keys of the threads the file's diff shows, in the version on screen. */
  fileThreads(path: string): string[]
  /** How many of the file's threads only Remote shows. */
  hiddenThreadCount(path: string): number
  /** The Comments menu's pick took no part on this PR. */
  commentFilterMisses(): boolean
  /** Whether the file's diff offers "+" and "Comment on file". */
  canCommentOn(path: string): boolean
  // Drafts
  /** Types into the thread's reply box. Nothing waits, so the autosave pause stays visible. */
  type(threadKey: string, text: string): void
  /** The reply box's saved text, or null when there is no draft. */
  draftText(threadKey: string): string | null
  /** Where the draft stands, and why it failed. Null when there is no draft. */
  draftStatus(threadKey: string): { status: DraftStatus; error: string | null } | null
  /** The kind of review the draft is written as, or null for a plain comment or no draft. */
  draftReview(threadKey: string): ReviewVerdict | null
  /** The labels of the thread's reply box's send buttons, Cmd+Enter's first. */
  replyActions(threadKey: string): [string, string | null]
  /** Sends the draft now, as a comment or into the viewer's review. Says whether sending started. */
  send(threadKey: string, how?: 'comment' | 'review'): Promise<boolean>
  /** Holds the draft for the PR's next push. */
  queueForPush(threadKey: string): Promise<void>
  /** Takes the draft back from waiting for a push. */
  unqueue(threadKey: string): Promise<void>
  setResolveOnSend(threadKey: string, on: boolean): Promise<void>
  /** Writes the draft as this kind of review, or as a plain comment with null. */
  setReview(threadKey: string, verdict: ReviewVerdict | null): Promise<void>
  discard(threadKey: string): Promise<void>
  /** Types in the editor of a message in this thread, as its Edit does. */
  typeEdit(threadKey: string, messageId: string, text: string): void
  /** Types in the editor that writes a description for PR `o/r#<number>`, which has none yet. */
  typeNewDescription(number: number, text: string): void
  /** The editor's Save. Says whether the edit is on its way, or there was nothing to save. */
  saveEdit(threadKey: string, messageId: string): Promise<boolean>
  /** An upload finishing after its editor has gone, which puts the file into the draft instead. */
  finishUpload(key: string, placeholder: string, insert: string): Promise<void>
  /** A draft card's send button. Says whether sending started. */
  sendDraftNow(key: string): Promise<boolean>
  /** The draft status a thread's card shows, or null when it shows none. */
  threadDraftStatus(threadKey: string): DraftStatus | null
  /** The PRs asking whether to send their queued drafts, after a push. */
  pushPrompts(): { prKey: string; count: number; looksLikeRestack: boolean }[]
  /** "Send" on a push prompt. */
  sendPrompt(prKey: string): Promise<void>
  /** How many drafts the last push prompt's toast says weren't sent, or null when it shows none. */
  promptSendFailures(): number | null
  /** "Not now" on a push prompt. */
  dismissPrompt(prKey: string): Promise<void>
  setAutoSend(on: boolean): Promise<void>
  /** Starts a new comment on the open PR, as the diff's "+" or "Comment on file" does, and returns its draft's key. */
  startComment(path: string, place: CommentPlace): Promise<string>
  /** Types into a new comment's box. Nothing waits, as with `type`. */
  typeComment(key: string, text: string): void
  /** Sends a new comment on its own, or into the viewer's review. Says whether sending started. */
  sendComment(key: string, how?: 'comment' | 'review'): Promise<boolean>
  /** Clicks a draft in the Drafts folder. */
  openDraft(key: string): Promise<void>
  /** The threads the Drafts folder lists, newest first. */
  draftsFolder(): string[]
  /** What's been said in the thread, oldest first. `sending` marks a message GitHub hasn't confirmed yet. */
  conversation(threadKey: string): { author: string; body: string; sending: boolean }[]
  // Runs
  /** The person's actions, as they define them in Settings. */
  defineActions(actions: Action[]): Promise<void>
  /** What PR `o/r#<number>`'s Run menu lists, with which are going and why one can't run. */
  actionsOn(number: number): { name: string; going: boolean; problem: string | null }[]
  /** Picks the action on PR `o/r#<number>`, with the note and the comments or items ticked by then. */
  runAction(actionId: string, number: number, options?: StartOptions): Promise<void>
  /** What the app asks to check out before an action can start, and what that action starts with then. */
  checkoutQuestion(): { number: number; actionId: string; options: StartOptions; choices: string[] } | null
  /** Picks one of its choices by name. */
  answerCheckout(name: string): Promise<void>
  /** Cancels that question. */
  closeCheckoutQuestion(): void
  /** Checks PR `o/r#<number>` out from its header, where nothing waits for it. */
  checkOut(name: string, number: number): Promise<void>
  /** Every run in the history, newest first, with where it stands and, for one that couldn't start, why. */
  runs(): {
    id: string
    actionId: string
    name: string
    status: RunStatus
    error: string | null
    unread: boolean
    dismissed: boolean
    folder: string | null
    agent: RunAgent | null
    note: string
    items: ItemRef[]
    code: CodeVersion | null
    reported: boolean
  }[]
  runAgain(runId: string): Promise<void>
  /** Whether the run's card and header offer Run again. */
  canRunAgain(runId: string): boolean
  /** Continue, on an ended run's card or header. */
  continueRun(runId: string): Promise<void>
  /** Copy session command in an ended run's menu. */
  copyRunSessionCommand(runId: string): Promise<void>
  /** Asks the run to stop. */
  cancelRun(runId: string): Promise<void>
  dismissRun(runId: string): Promise<void>
  /** "Clear finished" in the PR's run panel. */
  clearFinished(number: number): Promise<void>
  markRunRead(runId: string): Promise<void>
  /** Whether the run panel is on screen for the PR on screen. */
  runPanelShown(): boolean
  /** The runs it lists for the PR on screen, newest first, and the one whose terminal it shows. */
  runPanel(): { runs: string[]; shown: string | null }
  /** The button in the PR's bar, or `Mod+J`: opens the panel, also with no runs. */
  openRunPanel(): Promise<void>
  /** The panel's hide button. */
  closeRunPanel(): Promise<void>
  /** The sidebar's Actions row: spinning while a run or review is at work, with a dot while one has news. */
  actionsRow(): { busy: boolean; unread: boolean }
  /** What the Actions folder lists, newest first, as `run:<id>` and `review:<id>`. */
  actionsFolder(): string[]
  /** Clicks a review in the Actions folder. */
  openFolderReview(reviewId: string): Promise<void>
  // Agents
  /** The person's agents, as Settings defines them, and the one questions use. */
  defineAgents(agents: Agent[], defaultAgentId?: string): Promise<void>
  /**
   * Ask agent on a thread, a finding, an item of a report, a part of the map Breakdown shows, or lines of the new
   * side, of PR `o/r#<number>`. Gives the conversation's id.
   */
  askAgent(
    number: number,
    subject:
      | { threadKey: string }
      | { findingKey: string }
      | { itemKey: string }
      | { partId: string }
      | { path: string; start: number; end: number },
    question: string,
  ): Promise<string>
  /** Ask agent in a new comment's box, with the text it holds. Gives the conversation's id. */
  askAgentInComment(key: string): Promise<string>
  /** What the agent's side panel shows, or null when it's closed. */
  agentPanel(): AgentPanel | null
  /**
   * Opens the agent's panel beside the thread, mounted as the thread's pane mounts it. Unmounting it
   * is what that pane does once another thread shows, as the panel shows only beside its own.
   */
  openAgentPanel(threadKey: string): Promise<VueWrapper>
  /**
   * Mounts what the Agent tab's detail pane shows for the selection: the report, the item or the question. Null
   * when nothing is selected. Unmounting it is the pane going away.
   */
  showAgentDetail(): Promise<VueWrapper | null>
  /** Sends the next message of a question. */
  askAgain(conversationId: string, question: string): Promise<void>
  /** PR `o/r#<number>`'s questions, with their messages. */
  questions(number: number): Conversation[]
  /** The rows of the open PR's Agent tab, in the list's order: the keys of reports and items, and the ids of questions. */
  agentList(): string[]
  /** The key or id of the row selected there. Null while the tab isn't on screen. */
  agentSelection(): string | null
  /** Clicks a row of the Agent tab. */
  selectOnAgentTab(entry: AgentSelection): Promise<void>
  /** Clicks the chevron of a report's heading on the open PR, which folds or opens it. */
  toggleReport(key: string): Promise<void>
  stopQuestion(conversationId: string, turnId: string): Promise<void>
  tryAgainQuestion(conversationId: string, turnId: string): Promise<void>
  /** Why Ask agent can't be used on PR `o/r#<number>`, or null when it can. */
  askBlocker(number: number): { message: string; fix: 'checkout' | 'agents' } | null
  /** An answer's Use in a reply, on a question about a thread. */
  useInReply(conversationId: string, turnId: string): Promise<void>
  /** An answer's Use in a comment, on a question about lines. */
  useInComment(conversationId: string, turnId: string): Promise<void>
  /** Delete in a question's ⋯ menu. */
  deleteQuestion(conversationId: string): Promise<void>
  /** Copy session command. */
  copySessionCommand(conversationId: string): Promise<void>
  /** The session actions a question's ⋯ menu offers, by label. */
  sessionActions(conversationId: string): string[]
  /** The same for a review. */
  reviewSessionActions(reviewId: string): string[]
  /** Picks one of a question's. */
  runSessionAction(conversationId: string, label: string): Promise<void>
  /** What Show output shows for a message whose run ended without an answer. */
  questionOutput(conversationId: string, turnId: string): Promise<string>
  /** The person's review types, as Settings defines them. */
  defineReviewTypes(types: ReviewType[]): Promise<void>
  /**
   * Run review on PR `o/r#<number>`, with that type. Returns once the review started, or while its run is
   * still being prepared. Rejects when it couldn't start, which the app shows as a toast.
   */
  runReview(number: number, typeId: string): Promise<void>
  /** Why Run review can't be used on PR `o/r#<number>`, or null when it can. */
  reviewBlocker(number: number): { message: string; fix: 'checkout' | 'agents' } | null
  /** PR `o/r#<number>`'s reviews, in the order they started. */
  reviews(number: number): Review[]
  /** What agents reported on PR `o/r#<number>`, in the order they started it. */
  reports(number: number): Report[]
  /** The items of those reports. */
  items(number: number): Item[]
  /** The viewer answers the item, with a note if there's one. */
  answerItem(number: number, key: string, kind: ItemAnswer['kind'], note?: string): Promise<void>
  /** Comment on the PR, or Open your draft once there's one. */
  commentOnItem(number: number, key: string): Promise<void>
  /** The unsent comment or reply drafted from the item, by its draft's key. */
  itemDraft(number: number, key: string): string | null
  /** "Code changed since the report" on an item: who pushed which head, or null. */
  itemChange(number: number, key: string): Promise<{ by: string | null; head: string; at: string } | null>
  /** What a report offers for its session: "Continue in terminal", "Show session", or null. */
  reportSession(number: number, key: string): string | null
  /** Picks it. */
  openReportSession(number: number, key: string): Promise<void>
  /** Delete in a report's ⋯ menu, and yes to the question it asks. */
  deleteReport(number: number, key: string): Promise<void>
  /** PR `o/r#<number>`'s findings, in the order they were reported. */
  findings(number: number): Finding[]
  /** Stop on the review line of PR `o/r#<number>`. */
  stopReview(number: number): Promise<void>
  /** Try again on a review that ended without finishing. */
  tryAgainReview(reviewId: string): Promise<void>
  /** The review being prepared or running on PR `o/r#<number>`, or null. */
  reviewing(number: number): { typeName: string; review: Review | null } | null
  /** "Code changed since the review" on a finding of PR `o/r#<number>`: who pushed which head, or null. */
  findingChange(number: number, key: string): Promise<{ by: string | null; head: string; at: string } | null>
  /** Agree on a finding of PR `o/r#<number>`, or undoing it when it's agreed, as A does. */
  agreeFinding(number: number, key: string): Promise<void>
  /** Comment on the PR, or Reply in a bot's thread, on a finding. */
  commentOnFinding(number: number, key: string): Promise<void>
  /** Dismiss on a finding, then a reason and a note. */
  dismissFinding(number: number, key: string, reason: DismissReason, note: string): Promise<void>
  /** Undo on a decided finding. */
  undoFinding(number: number, key: string): Promise<void>
  /** Continue in terminal on a finding of the viewer's own PR. */
  continueFindingInTerminal(number: number, key: string): Promise<void>
  /** Copy for agent on a finding, from its footer or its ⋯. */
  copyFindingForAgent(number: number, key: string): Promise<void>
  /** Copy agreed findings for agent, in the review line's ⋯. */
  copyAgreedFindings(number: number): Promise<void>
  /** Whether the comment or reply agreeing started is still a draft. */
  findingDrafted(number: number, key: string): boolean
  /** Clicks a section's header in Agent › Findings of PR `o/r#<number>`, which folds or opens it. */
  toggleFindingSection(number: number, section: FindingSection): Promise<void>
  /** Whether a section of PR `o/r#<number>`'s findings is folded. */
  findingSectionFolded(number: number, section: FindingSection): boolean
  /** A bot thread's newest verdict, from the reviews of PR `o/r#<number>`. */
  latestVerdict(number: number, threadKey: string): { verdict: ThreadVerdict; review: Review } | null
  /** Use in a reply on a bot thread's verdict, in the agent's side panel. */
  useVerdictInReply(number: number, threadKey: string): Promise<void>
  /** Whether Agent › Findings of the PR open shows its empty state, "No review yet". */
  findingsShowNoReview(): Promise<boolean>
  /** The ids of PR `o/r#<number>`'s newest map, as Agent › Breakdown lists them, leaving out folded groups. */
  shownParts(number: number): string[]
  /** Clicks a group's header in Agent › Breakdown of PR `o/r#<number>`, which folds or opens it. */
  togglePartGroup(number: number, group: PartGroup): Promise<void>
  /** Whether a group of PR `o/r#<number>`'s parts is folded. */
  partGroupFolded(number: number, group: PartGroup): boolean
  /** The keys of the findings a part of the map shown lists, with PR `o/r#<number>` open. */
  partFindings(number: number, partId: string): string[]
  /** The segment the Agent tab shows. */
  agentSegment(): AgentSegment
  /** Picks a segment of the Agent tab. */
  showAgentSegment(segment: AgentSegment): Promise<void>
  /** The new comments started on a file of PR `o/r#<number>`, oldest first, with the head each was written on. */
  newComments(number: number, path: string): { place: CommentPlace; body: string; commit: string }[]
  // PR commands
  /** PR `o/r#<number>` as the app shows it. */
  prInfo(number: number): {
    title: string
    status: string
    isDraft: boolean
    reviewRequests: string[]
    labels: string[]
  }
  /** What the PR header offers for the PR on screen. */
  prHeader(): {
    hostName: string
    isMine: boolean
    canReview: boolean
    reviewRequested: boolean
    canOpenInEditor: boolean
    /** Whether it offers Check out. */
    canCheckOut: boolean
    /** The folder it says the PR is checked out in. */
    worktree: string | null
  }
  /** The PR whose description editor was asked to open and hasn't yet, or null. */
  descriptionEditRequest(): string | null
  /** Runs a command of the PR on screen, opening PR `o/r#<number>` first unless it's already there. */
  command(name: PrCommand, number: number): Promise<void>
  /** Runs the shortcut's action, as pressing it does, on whatever is on screen. */
  shortcut(id: ShortcutId): Promise<void>
  /** Moves the PR to the state, from its header. */
  setPrState(number: number, target: PrStateTarget): Promise<void>
  /** Picks exactly these people as the PR's reviewers. */
  setReviewers(number: number, logins: string[]): Promise<void>
  /** Closes the PR header's label picker, which opened with `before` ticked, on `after`. By label id. */
  setLabels(number: number, before: string[], after: string[]): Promise<void>
  /** Opens the label picker on one PR, moves to another while it's open, then closes it. */
  setLabelsAfterSwitching(opened: number, shown: number, before: string[], after: string[]): Promise<void>
  /** Opens a label picker of the repo, which loads the repo's labels. */
  loadRepoLabels(repo: string): Promise<void>
  /** The names of the labels the repo is known to offer. */
  repoLabels(repo: string): string[]
  /** Saves the PR's title, as the header's title field does. */
  setTitle(number: number, title: string): Promise<void>
  /** Picks or takes back the viewer's reaction on a message of the thread, as its reaction picker or chips do. */
  react(threadKey: string, messageId: string, content: ReactionContent): Promise<void>
  /** The message's reactions as shown. */
  reactions(threadKey: string, messageId: string): { content: ReactionContent; count: number; mine: boolean }[]
  /** The ids of the thread's messages as shown. */
  threadMessages(threadKey: string): string[]
  /** Confirms deleting a message of the thread. */
  deleteMessage(threadKey: string, messageId: string): Promise<void>
  /** "Review" in the PR header, with the verdict it was picked with. */
  startReview(number: number, verdict?: ReviewVerdict): Promise<void>
  /** The ids of the comments in the viewer's pending review on the open PR, as shown. Empty when there is none. */
  pendingReviewComments(): string[]
  /** Clicks a pending review's comment. */
  openPendingComment(number: number, commentId: string): Promise<void>
  // Bulk changes
  /** Whether the Overview or a stack page is selecting PRs. */
  selectingPrs(): boolean
  /** Turns on selecting on the Overview and picks exactly these PRs. */
  bulkSelect(numbers: number[]): Promise<void>
  /** The numbers of the PRs picked. */
  bulkSelected(): number[]
  bulkChangeState(change: BulkStateChange): Promise<void>
  /** Closes the selection bar's reviewer picker, asking and taking back these people. */
  bulkChangeReviewers(added: string[], removed: string[]): Promise<void>
  /** Closes the selection bar's label picker, adding and taking off these labels, by id. */
  bulkChangeLabels(added: string[], removed: string[]): Promise<void>
  // Stacks and their names
  /** Opens the stack page of the stack holding PR `o/r#<number>`. */
  openStackPage(number: number): Promise<void>
  /** The stack the stack page shows, members top first. Null off a stack page. */
  stackPage(): { title: string; prs: number[] } | null
  stackTab(): StackTab
  showStackTab(tab: StackTab): Promise<void>
  /** The number of the PR the panes are about, if any. */
  currentPr(): number | null
  /** The number of the PR the stack page's cursor is on, if any. */
  stackCursor(): number | null
  /** Runs an item of the stack page's ⋯ menu. */
  stackMenu(action: StackMenuAction): Promise<void>
  /** The stacks the Overview lists, by the number of the PR at the bottom of each. */
  overviewStacks(): { root: number; title: string; prs: number[]; open: boolean }[]
  /** Opens or closes the stack's row on the Overview. */
  toggleOverviewStack(root: number): Promise<void>
  /** Saves how names should read. Names already made stay. */
  setNamingStyle(style: string): Promise<void>
  /** "Regenerate names" in Settings. */
  regenerateStackNames(): Promise<void>
  /** Saves the stack page's name, as its title field does. */
  renameStack(name: string): Promise<void>
  /** The stack page's regenerate button. */
  regenerateStackName(): Promise<void>
  // Notifications
  /** Turns kinds of notification on or off in Settings, such as `{ threads: false }`. */
  changeNotifications(changes: Partial<NotificationSettings>): Promise<void>
  /** The person clicks the notification that arrived at this index. */
  clickNotification(index: number): Promise<void>
  // Moving between threads
  /** `j` and `k`: the next or previous thread of the list on screen. */
  stepThread(direction: 'next' | 'previous'): Promise<void>
  /** The next thread that needs the viewer, in this list or else the inbox. */
  nextNeedingYou(): Promise<void>
  /** `j` and `k` in the Drafts folder. */
  stepDraft(direction: 'next' | 'previous'): Promise<void>
  /** `j` and `k` in the Actions folder. */
  stepRun(direction: 'next' | 'previous'): Promise<void>
  nextUnreadRun(): Promise<void>
  /** The run open in the Actions folder, or null. */
  openRun(): string | null
  // Updates. Only an app booted with `{ updates: true }` looks for them.
  /** "Check for Updates…" in the app menu. */
  checkForUpdatesFromMenu(): Promise<void>
  /** Clicks the button with this label on a toast. */
  chooseOnToast(label: string): Promise<void>
  /** The dialog that asks before stopping the runs that are going, or null when none is up. */
  stopRunsQuestion(): { running: number; reason: 'quit' | 'update' } | null
  /** Answers that dialog: its confirm button, or Cancel. Mirrors the dialog's update path only, where confirming doesn't wait for the install. */
  answerStopRuns(confirm: boolean): Promise<void>
  /** The yes-or-no question the app asks, or null when none is up. */
  confirmQuestion(): { title: string; description: string | null; details: string[] } | null
  /** Answers it: its confirm button, or closing the dialog. */
  answerConfirm(yes: boolean): Promise<void>
  // Worktrees
  /** The Worktrees page: each group's worktrees, with the PR of their branch and whether the app has that PR. */
  worktrees(): {
    id: WorktreeGroupId
    rows: { path: string; branch: string | null; changes: number | null; pr: number | null; cached: boolean }[]
  }[]
  /** The Worktrees page's refresh button. */
  refreshWorktrees(): Promise<void>
  /** Opens the worktree's row on the Worktrees page. */
  openWorktreeRow(path: string): Promise<void>
  /** "Open in <editor>" in a worktree's menu. */
  openWorktreeInEditor(path: string): Promise<void>
  /** "Reveal in Finder" in a worktree's menu. */
  revealWorktree(path: string): Promise<void>
  // Documents
  /** The Documents folder's rows, in order, with the path as it's shown. */
  documents(): { path: string; shownPath: string; title: string | null }[]
  /** The document on screen, beside the list or in full view, and what it shows. Null when none is. */
  shownDocument(): { path: string; content: DocumentContent } | null
  /** The paths under "Changed since you sent". */
  documentsYourTurn(): string[]
  /** How many documents the sidebar counts. */
  documentsCount(): number
  /** The line on a document's row about its comments. */
  documentStatus(path: string): string
  /** "Open…" in the Documents folder: opens what the file picker returns. */
  openDocumentFromPicker(): Promise<void>
  /** Open › Path…, with this typed. Resolves to the problem the dialog shows, or null once it opened. */
  openDocumentByPath(typed: string): Promise<string | null>
  /** Opens files with rvu from Finder while it runs. */
  openWithRvu(paths: string[]): Promise<void>
  /** Clicks a document's row. */
  showDocument(path: string): Promise<void>
  /** J or K among the documents. */
  stepDocument(direction: 'next' | 'previous'): Promise<void>
  /** "Full view" on the document shown beside the list. */
  openDocumentInFullView(): Promise<void>
  /** "Remove from Documents" on the document shown. */
  removeShownDocument(): Promise<void>
  /** "Open in editor" on the document shown. */
  openShownDocumentInEditor(): Promise<void>
  // Comments on the document shown
  /** The cards, in order, with the words each is on. */
  documentComments(): { body: string; words: string[]; status: string }[]
  /** What became of the words each card is on, and what they read as now. */
  documentWords(): { body: string; state: WordsState; now: string[] }[]
  /** Selects words of the document and picks "Comment". */
  pickDocumentWords(words: string): Promise<void>
  /** Selects words of the document, picks "Comment" and writes this, without adding it. */
  startDocumentComment(words: string, body: string): Promise<void>
  /** The comment being written on the document shown. */
  documentDraft(): { body: string; words: string[] } | null
  /** "Add comment" on the one being written. */
  addDocumentComment(): Promise<void>
  /** Selects words of the document, comments on them and adds the comment. */
  commentOnDocument(words: string, body: string): Promise<void>
  /** Selects words of the document and picks "Add to" and the comment with this text. */
  addWordsToDocumentComment(body: string, words: string): Promise<void>
  editDocumentComment(body: string, newBody: string): Promise<void>
  resolveDocumentComment(body: string): Promise<void>
  deleteDocumentComment(body: string): Promise<void>
  /** "Show resolved comments" in the document's menu. */
  showResolvedDocumentComments(): Promise<void>
  /** "Copy for agent" on the document. */
  copyDocumentForAgent(): Promise<void>
}

// Captured before any test fakes the timers. Nothing in a scenario does real I/O, so once
// a real macrotask has passed, every promise chain that was going has run.
const realSetImmediate = globalThis.setImmediate
const nextMacrotask = () => new Promise<void>(resolve => realSetImmediate(resolve))

/** What's going runs out, then the timers that are due, then what those started. */
async function settle() {
  await nextMacrotask()
  await vi.advanceTimersByTimeAsync(0)
  await nextMacrotask()
}

/**
 * Waits for a review to start, or for what's going to run out while its run is being prepared, which a
 * held prepare stretches out. Rejects when it couldn't start by then, as the app shows a toast.
 */
async function untilStarted(starting: Promise<void>) {
  // A held prepare's later failure is no scenario's concern.
  starting.catch(() => {})
  await Promise.race([starting, settle()])
  await settle()
}

// The app's own timings, under the names the scenarios use.
export {
  CLOSED_RETENTION_MS,
  NOTIFY_DEBOUNCE_MS,
  REFOCUS_AFTER_MS as REFOCUS_SYNC_AFTER_MS,
  SAVE_DELAY_MS,
  STACK_NAMING_DEBOUNCE_MS,
  UPDATE_CHECK_EVERY_MS,
} from '~/lib/time'
export { MAX_RUNS } from '@core/actions/run'

type Started = Awaited<ReturnType<typeof startApp>>
type Preferences = Started['preferences']
type Files = ReturnType<typeof import('~/composables/useFiles').useFiles>
type StartingPoint = ReturnType<typeof import('~/composables/useStartingPoint').useStartingPoint>
type ConversationSince = ReturnType<typeof import('~/composables/useConversationSince').useConversationSince>
type TabCounts = ReturnType<typeof import('~/composables/usePrTabCounts').usePrTabCounts>
type SincePill = ReturnType<typeof import('~/composables/useSincePill').useSincePill>
type Collapsed = ReturnType<typeof import('~/composables/useCollapsed').useCollapsed>
type PrCommandsModule = typeof import('~/composables/usePrCommands')
type PrCommands = ReturnType<PrCommandsModule['usePrCommands']>
type MessageActions = ReturnType<typeof import('~/composables/useMessageActions').useMessageActions>
type PrSelection = ReturnType<typeof import('~/composables/usePrSelection').usePrSelection>
type Stacks = ReturnType<typeof import('~/composables/useStacks').useStacks>
type StackCommands = ReturnType<typeof import('~/composables/useStackCommands').useStackCommands>
type ThreadNavigation = ReturnType<typeof import('~/composables/useThreadNavigation').useThreadNavigation>
type WorktreesPage = ReturnType<typeof import('~/composables/useWorktreesPage').useWorktreesPage>
type WorktreeActions = ReturnType<typeof import('~/composables/useWorktreeActions').useWorktreeActions>
type AppDialogs = ReturnType<typeof import('~/composables/useAppDialogs').useAppDialogs>
type AgentTab = ReturnType<typeof import('~/composables/useAgentTab').useAgentTab>
type ItemActions = ReturnType<typeof import('~/composables/useItemActions').useItemActions>
type Onboarding = ReturnType<typeof import('~/composables/useOnboarding').useOnboarding>
type AgentPanel = import('~/composables/useAgentQuestions').AgentPanel
type ReplyActionsOf = typeof import('~/components/detail/useReplyActions').useReplyActions
type AskAboutLines = typeof import('~/components/files/askAboutLines').askAboutLines
type OnScreen = ReturnType<typeof import('~/composables/useThreadAndFileOnScreen').useThreadAndFileOnScreen>
type ShortcutActions = ReturnType<typeof import('~/composables/useKeyboardShortcuts').useShortcutActions>

const stepOf = { next: 1, previous: -1 } as const

const stackMenuActions: Record<StackMenuAction, (commands: StackCommands) => Promise<unknown>> = {
  'copy links': c => c.copyLinks(),
  'copy checkout': c => c.copyCheckout(),
  'copy local checkout': c => c.copyLocalCheckout(),
  'copy name': c => c.copyName(),
  refresh: c => c.refresh(),
}

const prCommandActions: Record<PrCommand, (commands: PrCommands) => unknown> = {
  'open PR view': c => c.openPrView(),
  'open PR': c => c.openPr(),
  'open thread': c => c.openThread(),
  'open on GitHub': c => c.openOnGitHub(),
  'open checks': c => c.openChecks(),
  'open file on GitHub': c => c.openFileOnGitHub(),
  'open in editor': c => c.openInEditor(),
  'open worktree': c => c.openWorktree(),
  refresh: c => c.refresh(),
  'discard pending review': c => c.discardPendingReview(),
  'copy path': c => c.copyPath(),
  'copy plain path': c => c.copyPlainPath(),
  'copy thread link': c => c.copyThreadLink(),
  'copy branch': c => c.copyBranch(),
  'copy checkout': c => c.copyCheckout(),
  'copy local checkout': c => c.copyLocalCheckout(),
  'copy PR link': c => c.copyPrLink(),
  'copy GitHub link': c => c.copyGitHubLink(),
  'copy title': c => c.copyTitle(),
  'edit description': c => c.editDescription(),
}

const bulkStates = { ready: 'open', draft: 'draft' } as const

/** The setter and the value a setting has, as the preferences hold them. */
function settingOf(
  preferences: Preferences,
  name: SettingName,
): { read(): unknown; change(value: never): Promise<void> } {
  const settings = {
    overviewFilter: [preferences.overviewFilter, preferences.setOverviewFilter],
    overviewSort: [preferences.overviewSort, preferences.setOverviewSort],
    ignoredLogins: [preferences.ignoredLogins, preferences.setIgnoredLogins],
    countedBots: [preferences.countedBots, preferences.setCountedBots],
    reviewBots: [preferences.reviewBots, preferences.setReviewBots],
    requireAllApprovals: [preferences.requireAllApprovals, preferences.setRequireAllApprovals],
    linkRules: [preferences.linkRules, preferences.setLinkRules],
    titleFormat: [preferences.titleFormat, preferences.setTitleFormat],
    prListDensity: [preferences.prListDensity, preferences.setPrListDensity],
    replyPlacement: [preferences.replyPlacement, preferences.setReplyPlacement],
    splitPreview: [preferences.splitPreview, preferences.setSplitPreview],
    showAvatars: [preferences.showAvatars, preferences.setShowAvatars],
    sidebarHidden: [preferences.sidebarHidden, preferences.setSidebarHidden],
    uiZoom: [preferences.uiZoom, preferences.setUiZoom],
    contentTextSize: [preferences.contentTextSize, preferences.setContentTextSize],
    documentReading: [preferences.documentReading, preferences.setDocumentReading],
    documentMarksHidden: [preferences.documentMarksHidden, preferences.setDocumentMarksHidden],
    imageMaxWidth: [preferences.imageMaxWidth, preferences.setImageMaxWidth],
    showInMenuBar: [preferences.showInMenuBar, preferences.setShowInMenuBar],
  } as const
  const [ref, setter] = settings[name]
  return { read: () => ref.value, change: setter }
}

let running: App | null = null

// Here rather than in `setup.ts`, which loads its own copy of this module and so never
// sees the app a test booted.
afterEach(() => {
  const app = running
  app?.shutdown()
  const missing = app?.world.github.unimplementedCalls() ?? []
  if (missing.length) throw new Error(`The app called what FakeGitHub doesn't implement: ${missing.join(', ')}`)
})

/** Starts the composables `app/app.vue` starts, in its order, and then the workspace. */
async function startApp() {
  const { useWorkspace } = await import('~/composables/useWorkspace')
  const { useChooseCheckout } = await import('~/composables/useChooseCheckout')
  const workspace = useWorkspace()
  const checkoutChooser = useChooseCheckout()
  const preferences = (await import('~/composables/usePreferences')).usePreferences()
  const drafts = (await import('~/composables/useDrafts')).useDrafts()
  ;(await import('~/composables/useTheme')).useTheme()
  ;(await import('~/composables/useNotifications')).useNotifications()
  ;(await import('~/composables/useLlm')).useLlm()
  const stackNames = (await import('~/composables/useStackNames')).useStackNames()
  ;(await import('~/composables/useMenuBar')).useMenuBar()
  const actionRuns = (await import('~/composables/useActionRuns')).useActionRuns()
  const agentQuestions = (await import('~/composables/useAgentQuestions')).useAgentQuestions()
  const agentReviews = (await import('~/composables/useAgentReviews')).useAgentReviews()
  const agentRuns = (await import('~/composables/useAgentRuns')).useAgentRuns()
  const sessionActions = (await import('~/composables/useSessionActions')).useSessionActions()
  ;(await import('~/composables/useEditor')).useEditor()
  ;(await import('~/composables/useCodeDisplay')).useCodeDisplay()
  ;(await import('~/composables/useWorktrees')).useWorktrees()
  ;(await import('~/composables/useWorktreesPage')).useWorktreesPage()
  ;(await import('~/composables/useFiles')).useFiles()
  ;(await import('~/composables/useStacks')).useStacks()
  ;(await import('~/composables/usePrSelection')).usePrSelection()
  const documents = (await import('~/composables/useDocuments')).useDocuments()
  const documentComments = (await import('~/composables/useDocumentComments')).useDocumentComments()
  const commentWriting = (await import('~/composables/useCommentWriting')).useCommentWriting()
  const prActions = (await import('~/composables/usePrActions')).usePrActions()
  const startFailures = await workspace.start()
  // The app only reports these, but a scenario that boots a broken feature has nothing to test.
  if (startFailures.length) throw new Error(`Startup failed: ${startFailures.map(errorText).join('; ')}`)
  // Not started by the app on its own: the runs start it.
  const reports = (await import('~/composables/useReports')).useReports()
  // Not started by the app on its own: the reviews start it.
  const agentFindings = (await import('~/composables/useAgentFindings')).useAgentFindings()
  // Started by Breakdown's list and the shortcuts, which a scenario doesn't mount.
  const agentParts = (await import('~/composables/useAgentParts')).useAgentParts()
  return {
    workspace,
    preferences,
    drafts,
    stackNames,
    actionRuns,
    agentQuestions,
    agentReviews,
    reports,
    agentFindings,
    agentParts,
    agentRuns,
    sessionActions,
    checkoutChooser,
    documents,
    documentComments,
    commentWriting,
    prActions,
  }
}

/**
 * Inside a component, as `app.vue` has it, because `useUpdates` starts looking when it's mounted.
 * The app only does that inside Tauri, so it's not part of every boot.
 */
async function mountUpdates(): Promise<VueWrapper> {
  const { useUpdates } = await import('~/composables/useUpdates')
  return mount(
    defineComponent({
      setup() {
        useUpdates()
        return () => null
      },
    }),
  )
}

export async function boot(world = createWorld(), options: { updates?: boolean } = {}): Promise<App> {
  running?.shutdown()
  // A fresh module graph, so module-level state starts over as it does when the app opens.
  vi.resetModules()
  setWorld(world)
  if (world.defaultActionsAdded) await addSettingToDb(world, 'defaultActionsAdded', true)

  // The window outlives the module graph, so every listener the app adds, at boot or later,
  // is taken off again on shutdown. Restoring the spy forgets what it recorded, so this runs once.
  const addListener = vi.spyOn(window, 'addEventListener')
  const removeListeners = () => {
    for (const args of addListener.mock.calls) window.removeEventListener(...args)
    addListener.mockRestore()
  }
  let started: Started
  let files: Files
  let startingPoint: StartingPoint
  let conversationSince: ConversationSince
  let tabCounts: TabCounts
  let sincePill: SincePill
  let collapsed: Collapsed
  let prCommandsModule: PrCommandsModule
  let prCommands: PrCommands
  let prSelection: PrSelection
  let messageActions: MessageActions
  let stacks: Stacks
  let stackCommands: StackCommands
  let navigation: ThreadNavigation
  let worktreesPage: WorktreesPage
  let worktreeActions: WorktreeActions
  let dialogs: AppDialogs
  let agentTab: AgentTab
  let itemActions: ItemActions
  let onboarding: Onboarding
  let shortcutActions: ShortcutActions
  let onScreen: OnScreen
  let replyActionsOf: ReplyActionsOf
  let askAboutLines: AskAboutLines
  let updatesHost: VueWrapper | null = null
  try {
    started = await startApp()
    // As the app shell does, so a change GitHub turns down shows as a toast.
    ;(await import('~/composables/useChangeToasts')).useChangeToasts()
    // What components use once the workspace is up. `startApp` already started those that start.
    files = (await import('~/composables/useFiles')).useFiles()
    onScreen = (await import('~/composables/useThreadAndFileOnScreen')).useThreadAndFileOnScreen()
    // As a thread's reply box does.
    replyActionsOf = (await import('~/components/detail/useReplyActions')).useReplyActions
    // As a new comment's box does.
    askAboutLines = (await import('~/components/files/askAboutLines')).askAboutLines
    // As the PR page's tab row does.
    ;(await import('~/composables/usePrSummary')).usePrSummary()
    startingPoint = (await import('~/composables/useStartingPoint')).useStartingPoint()
    conversationSince = (await import('~/composables/useConversationSince')).useConversationSince()
    tabCounts = (await import('~/composables/usePrTabCounts')).usePrTabCounts()
    sincePill = (await import('~/composables/useSincePill')).useSincePill()
    collapsed = (await import('~/composables/useCollapsed')).useCollapsed()
    prCommandsModule = await import('~/composables/usePrCommands')
    prCommands = prCommandsModule.usePrCommands()
    prSelection = (await import('~/composables/usePrSelection')).usePrSelection()
    messageActions = (await import('~/composables/useMessageActions')).useMessageActions()
    stacks = (await import('~/composables/useStacks')).useStacks()
    stackCommands = (await import('~/composables/useStackCommands')).useStackCommands()
    navigation = (await import('~/composables/useThreadNavigation')).useThreadNavigation()
    worktreesPage = (await import('~/composables/useWorktreesPage')).useWorktreesPage()
    worktreeActions = (await import('~/composables/useWorktreeActions')).useWorktreeActions()
    dialogs = (await import('~/composables/useAppDialogs')).useAppDialogs()
    onboarding = (await import('~/composables/useOnboarding')).useOnboarding()
    agentTab = (await import('~/composables/useAgentTab')).useAgentTab()
    itemActions = (await import('~/composables/useItemActions')).useItemActions()
    shortcutActions = (await import('~/composables/useKeyboardShortcuts')).useShortcutActions()
    if (options.updates) updatesHost = await mountUpdates()
    await settle()
  } catch (error) {
    updatesHost?.unmount()
    removeListeners()
    vi.clearAllTimers()
    throw error
  }
  const {
    workspace,
    preferences,
    drafts,
    stackNames,
    actionRuns,
    agentQuestions,
    agentReviews,
    reports,
    agentFindings,
    agentParts,
    agentRuns,
    sessionActions,
    checkoutChooser,
    documents,
    documentComments,
    commentWriting,
    prActions,
  } = started

  const threadOf = (threadKey: string) => {
    const view = workspace.findThread(threadKey)
    if (!view) throw new Error(`No thread ${threadKey}`)
    return view
  }
  const messageOf = (threadKey: string, messageId: string) => {
    const message = threadOf(threadKey).messages.find(m => m.id === messageId)
    if (!message) throw new Error(`No message ${messageId} in ${threadKey}`)
    return message
  }
  const promptOf = (prKey: string) => {
    const prompt = drafts.prompts.value.find(p => p.prKey === prKey)
    if (!prompt) throw new Error(`No push prompt for ${prKey}`)
    return prompt
  }
  const runOf = (runId: string) => {
    const run = actionRuns.runs.value.find(r => r.id === runId)
    if (!run) throw new Error(`No run ${runId}`)
    return run
  }
  const checkoutNamed = (name: string, pullRequest: PullRequest) => {
    const checkout = prActions.checkoutsOn(pullRequest).find(one => one.action.name === name)
    if (!checkout) throw new Error(`No checkout ${name}`)
    return checkout
  }
  const snapshotOf = (number: number) => {
    const found = workspace.snapshots.value.get(`o/r#${number}`)
    if (!found) throw new Error(`No PR ${number}`)
    return found
  }
  const itemOf = (number: number, key: string) => {
    const found = reports.itemOf(snapshotOf(number).pr.key, key)
    if (!found) throw new Error(`No item ${key} on PR ${number}`)
    return found
  }
  const reportOf = (number: number, key: string) => {
    const found = reports.reportOf(snapshotOf(number).pr.key, key)
    if (!found) throw new Error(`No report ${key} on PR ${number}`)
    return found
  }
  const idOf = (entry: AgentSelection) => (entry.kind === 'question' ? entry.id : entry.key)
  const findingOf = (number: number, key: string) => {
    const found = agentFindings.findingOf(snapshotOf(number).pr.key, key)
    if (!found) throw new Error(`No finding ${key} on PR ${number}`)
    return found
  }
  /**
   * Mounts what the Agent tab's detail pane shows. From this boot's module graph, as openAgentPanel's, and shallow:
   * only whether it's on screen counts.
   */
  async function mountAgentDetail(): Promise<VueWrapper | null> {
    const shown = agentTab.selected.value
    switch (shown?.kind) {
      case 'report': {
        const component = (await import('~/components/agent/Report.vue')) as { default: typeof ReportComponent }
        return mount(component.default, { props: { report: shown.report }, shallow: true })
      }
      case 'item': {
        const component = (await import('~/components/agent/Item.vue')) as { default: typeof ItemComponent }
        return mount(component.default, { props: { item: shown.item }, shallow: true })
      }
      case 'question': {
        const component = (await import('~/components/agent/QuestionDetail.vue')) as {
          default: typeof QuestionDetailComponent
        }
        return mount(component.default, { props: { conversation: shown.conversation }, shallow: true })
      }
      default:
        return null
    }
  }

  function sessionOfRun(runId: string): TerminalSession {
    const session = sessionOf(runOf(runId), preferences.agents.value)
    if (!session) throw new Error(`Run ${runId} has no session to continue`)
    return session
  }

  /** Picks a session action of the question's, as its ⋯ menu does. */
  async function runSessionAction(conversationId: string, label: string) {
    const items = sessionActions.sessionItems(agentQuestions.terminalSession(conversationId))
    const item = items.find(each => each.label === label)
    if (!item) throw new Error(`No session action ${label}`)
    item.onSelect()
    await settle()
  }

  /** What Ask agent is about. A part is one of the map Breakdown shows for the PR. */
  const askedSubject = (pullRequest: PullRequest, subject: Parameters<App['askAgent']>[1]): QuestionSubject => {
    if ('threadKey' in subject) return { kind: 'thread', threadKey: subject.threadKey }
    if ('findingKey' in subject) return { kind: 'finding', findingKey: subject.findingKey }
    if ('itemKey' in subject) return { kind: 'item', itemKey: subject.itemKey }
    if ('partId' in subject) {
      const map = agentParts.mapReviewOf(pullRequest.key)
      const part = map?.parts.find(({ id }) => id === subject.partId)
      if (!map || !part) throw new Error(`No part ${subject.partId} on ${pullRequest.key}`)
      return { kind: 'part', reviewId: map.id, partId: part.id, title: part.title }
    }

    const { path, start, end } = subject
    return {
      kind: 'lines',
      anchor: {
        path,
        place: { subject: 'lines', side: 'new', startSide: 'new', start, end },
        commit: pullRequest.headOid,
      },
    }
  }
  /** Commands act on the PR on screen, which stays put when it's already the one. */
  const showPr = async (number: number) => {
    if (workspace.currentPr.value?.number === number) return
    workspace.select({ kind: 'pr', prKey: snapshotOf(number).pr.key })
    await settle()
  }
  const documentIdOf = (path: string) => {
    const found = documents.documents.value.find(doc => doc.path === path)
    if (!found) throw new Error(`No document ${path} is listed`)
    return found.id
  }
  const shownDocumentId = () => {
    const id = documents.shownDocumentId.value
    if (!id) throw new Error('No document is shown')
    return id
  }
  /** Where words of the document shown are in its source, as selecting them gives. */
  const rangeOfWords = (words: string) => {
    const content = documents.contentOf(shownDocumentId())
    const start = content.state === 'ready' ? content.text.indexOf(words) : -1
    if (start === -1) throw new Error(`The document doesn’t say “${words}”`)
    return { start, end: start + words.length }
  }
  const documentCommentOf = (body: string) => {
    const comment = documentComments.commentsOf(shownDocumentId()).find(c => c.body === body)
    if (!comment) throw new Error(`No comment “${body}” on the document`)
    return comment
  }
  const listedFiles = () => filesOf(files.rows.value)
  const fileOf = (path: string) => {
    const file = listedFiles().find(f => f.path === path)
    if (!file) throw new Error(`No file ${path} is listed`)
    return file
  }

  const app: App = {
    // Workspace
    world,
    settle,
    async passTime(ms) {
      await vi.advanceTimersByTimeAsync(ms)
      await settle()
    },
    async restart() {
      app.shutdown()
      return boot(world, options)
    },
    shutdown() {
      removeListeners()
      updatesHost?.unmount()
      updatesHost = null
      vi.clearAllTimers()
      // Only the running app's: a stale one's shutdown mustn't silence a newer app's listener.
      if (running === app) {
        world.runs.stopListening()
        world.agents.stopListening()
        running = null
      }
    },
    phase: () => workspace.phase.value,
    failure: () => workspace.failure.value,
    async focus(focused) {
      window.dispatchEvent(new Event(focused ? 'focus' : 'blur'))
      await settle()
    },
    syncState(repo) {
      const { pending, error } = workspace.syncStates.value[repo] ?? { pending: 0, error: null }
      return { pending, error }
    },
    syncProgress: repo => workspace.syncStates.value[repo]?.progress ?? null,
    async retrySync(repo) {
      await workspace.syncRepo(repo, { initial: true })
      await settle()
    },
    loadingRepos: () => [...workspace.loadingRepos.value],
    onboardingActive: () => onboarding.active.value,
    async finishOnboarding() {
      await onboarding.finish()
      await settle()
    },
    async suggestRepos() {
      const suggestions = await workspace.suggestRepos()
      await settle()
      return suggestions
    },
    inbox: () => workspace.inboxThreads.value.map(view => ({ threadKey: view.thread.key, title: view.pr.title })),
    waiting: () => workspace.waitingThreads.value.map(view => ({ threadKey: view.thread.key })),
    isUnread: threadKey => threadOf(threadKey).unread,
    threadState: threadKey => threadOf(threadKey).state,
    async resolve(threadKey, resolved) {
      const view = threadOf(threadKey)
      if (view.thread.isResolved !== resolved) await navigation.toggleResolved(view)
      await settle()
    },
    isResolved: threadKey => threadOf(threadKey).thread.isResolved,
    async resolveAll(groupKey) {
      const group = workspace.currentGroups.value.find(g => g.key === groupKey)
      if (!group?.resolvable) throw new Error(`No section ${groupKey} to resolve`)
      // As the thread list does: one toast sums up what failed.
      const { failed, error } = await workspace.resolveThreads(group.threads.filter(view => canResolve(view.thread)))
      if (failed) useToast().add({ title: `Couldn’t resolve ${plural(failed, 'thread')}: ${error}`, color: 'error' })
      await settle()
    },
    async markDone(threadKey) {
      await navigation.markDone(threadOf(threadKey))
      await settle()
    },
    async markRead(threadKey) {
      await workspace.markRead(threadOf(threadKey))
      await settle()
    },
    async markUnread(threadKey) {
      await workspace.markUnread(threadOf(threadKey))
      await settle()
    },
    async clearOverride(threadKey) {
      await workspace.clearOverride(threadOf(threadKey))
      await settle()
    },
    setting: name => settingOf(preferences, name).read(),
    async changeSetting(name, value) {
      await settingOf(preferences, name).change(value as never)
      await settle()
    },
    repos: () => [...workspace.repos.value],
    async addRepo(input, options) {
      const problem = await workspace.addRepo(input, options)
      await settle()
      return problem
    },
    async removeRepo(repo) {
      await workspace.removeRepo(repo)
      await settle()
    },
    async select(place) {
      const folders = ['inbox', 'waiting', 'actions', 'drafts', 'documents'] as const
      const folder = folders.find(id => id === place)
      if (folder) workspace.select({ kind: 'folder', id: folder })
      else workspace.select({ kind: place === 'overview' ? 'overview' : 'worktrees' })
      await settle()
    },
    async openPr(number) {
      workspace.select({ kind: 'pr', prKey: `o/r#${number}` })
      await settle()
    },
    async openThread(threadKey) {
      await workspace.openThread(threadOf(threadKey))
      await settle()
    },
    async openInPrViewAt(threadKey, messageId) {
      await workspace.openInPrView(threadOf(threadKey), { messageId })
      await settle()
    },
    async back() {
      workspace.goBack()
      await settle()
    },
    async forward() {
      workspace.goForward()
      await settle()
    },
    openedMessage: () => workspace.openedAt.value.messageId,
    arrivedAt() {
      const arrived = workspace.arrivedAt.value
      return arrived && { prKey: arrived.key, head: arrived.head }
    },
    place() {
      const current = workspace.selection.value
      const threadKey = workspace.selectedThreadKey.value
      if (current.kind === 'folder') return { kind: 'folder', id: current.id, threadKey }
      if (current.kind === 'pr' || current.kind === 'stack')
        return { kind: current.kind, prKey: current.prKey, threadKey }
      return { kind: current.kind, threadKey }
    },
    startingPoint: () => startingPoint.choice.value,
    async pickStartingPoint(choice) {
      startingPoint.pick(choice)
      await settle()
    },
    async showTab(tab) {
      workspace.prTab.value = tab
      await settle()
    },
    conversationTab: () => ({
      listed: conversationSince.groups.value
        .flatMap(group => group.threads)
        .filter(view => view.thread.kind !== 'description')
        .map(view => view.thread.key),
      collapsed: conversationSince.groups.value
        .filter(
          group =>
            group.label &&
            collapsed.isCollapsed(collapseKeys.threadSection(group.key), group.collapsedByDefault ?? false),
        )
        .map(group => group.key),
      quiet: conversationSince.quiet.value.map(view => view.thread.key),
      line: conversationSince.quietLine.value,
      lineOpens: conversationSince.quietOpens.value,
      belowLine: conversationSince.belowLine.value.map(group => ({
        section: group.key,
        threads: group.threads.map(view => view.thread.key),
      })),
    }),
    async toggleQuietLine() {
      conversationSince.toggleQuiet()
      await settle()
    },
    tabCounts: () => ({ conversation: tabCounts.conversation.value, files: tabCounts.files.value }),
    agentTabCount: () => tabCounts.agent.value,
    pill: () => sincePill.pill.value,
    async takePill() {
      sincePill.take()
      await settle()
    },
    // Files
    prTab: () => workspace.prTab.value,
    async openFiles(number) {
      workspace.select({ kind: 'pr', prKey: `o/r#${number}` })
      workspace.prTab.value = 'files'
      await settle()
    },
    files: () => listedFiles().map(file => ({ path: file.path, seen: files.seenOf(file) })),
    selectedFile: () => files.selectedFile.value?.path ?? null,
    fileBadges: path => files.placesOf(path).map(p => p.place),
    needsCheckout: () => files.needsCheckout.value,
    async openFileIn(path, number) {
      files.openFileIn(`o/r#${number}`, path)
      await settle()
    },
    fileOnScreen() {
      const file = onScreen.file.value
      return file && { path: file.path, seen: files.seenOf(file) }
    },
    async toggleSeen(path, { advance } = { advance: false }) {
      const file = fileOf(path)
      // As the file list and the diff do: a failure shows as a toast.
      try {
        await files.toggleSeen(file, { advance })
      } catch (error) {
        useToast().add({ title: errorText(error), color: 'error' })
      }
      await settle()
    },
    async nextUnseen() {
      files.selectNextUnseen()
      await settle()
    },
    fileSource: () => files.source.value,
    async setFileSource(source) {
      await files.setSource(source)
      await settle()
    },
    async setCheckout(repo, path) {
      await workspace.setCheckout(repo, path)
      await settle()
    },
    async chooseCheckout(repo) {
      await checkoutChooser.chooseCheckout(repo)
      await settle()
    },
    checkouts: () => preferences.checkouts.value,
    fileContents: path => files.loadContents(fileOf(path)),
    commentMenu: () => files.commentMenu.value,
    async setCommentFilter(filter) {
      files.commentFilter.value = filter
      await settle()
    },
    async setHideResolved(on) {
      files.hideResolved.value = on
      await settle()
    },
    fileThreads: path => files.threadsShownFor(path).map(t => t.key),
    hiddenThreadCount: path => files.hiddenThreadCount(path),
    commentFilterMisses: () => files.commentFilterMisses.value,
    canCommentOn: path => files.canCommentOn(path),
    // Drafts
    type: (threadKey, text) => drafts.updateText(threadOf(threadKey), text),
    draftText: threadKey => drafts.drafts.value.get(threadKey)?.body ?? null,
    draftStatus(threadKey) {
      const draft = drafts.drafts.value.get(threadKey)
      return draft ? { status: draft.status, error: draft.error } : null
    },
    draftReview: threadKey => drafts.drafts.value.get(threadKey)?.review ?? null,
    replyActions(threadKey) {
      const { primary, secondary } = replyActionsOf(() => threadOf(threadKey), { ready: () => true })
      return [primary.value.label, secondary.value?.label ?? null]
    },
    async send(threadKey, how) {
      const started = await drafts.sendThreadDraft(threadOf(threadKey), how)
      await settle()
      return started !== null
    },
    async queueForPush(threadKey) {
      await drafts.queueThreadDraft(threadOf(threadKey))
      await settle()
    },
    async unqueue(threadKey) {
      await drafts.unqueueThreadDraft(threadOf(threadKey))
      await settle()
    },
    async setResolveOnSend(threadKey, on) {
      await drafts.setResolveOnSend(threadOf(threadKey), on)
      await settle()
    },
    async setReview(threadKey, verdict) {
      await drafts.setReview(threadOf(threadKey), verdict)
      await settle()
    },
    async discard(threadKey) {
      await drafts.discard(threadKey)
      await settle()
    },
    typeEdit(threadKey, messageId, text) {
      const view = threadOf(threadKey)
      const message = view.messages.find(m => m.id === messageId)
      const edit = message && editTargetOf(threadKey, message)
      if (!edit) throw new Error(`No editable message ${messageId} in ${threadKey}`)
      drafts.updateEditText(view.pr.key, edit, text)
    },
    typeNewDescription(number, text) {
      const { pr } = snapshotOf(number)
      drafts.updateEditText(pr.key, newDescriptionTarget(pr), text)
    },
    async saveEdit(threadKey, messageId) {
      const saved = await drafts.saveEdit(editKey(threadOf(threadKey).pr.key, messageId))
      await settle()
      return saved
    },
    async finishUpload(key, placeholder, insert) {
      await drafts.replaceInDraft(key, placeholder, insert)
      await settle()
    },
    async sendDraftNow(key) {
      const draft = drafts.drafts.value.get(key)
      if (!draft) throw new Error(`No draft ${key}`)
      const started = await drafts.send(draft)
      await settle()
      return started !== null
    },
    threadDraftStatus: threadKey => drafts.draftStatuses.value.get(threadKey) ?? null,
    pushPrompts: () =>
      drafts.prompts.value.map(p => ({ prKey: p.prKey, count: p.drafts.length, looksLikeRestack: p.looksLikeRestack })),
    async sendPrompt(prKey) {
      await drafts.sendPrompt(promptOf(prKey))
      await settle()
    },
    promptSendFailures: () => drafts.failedPromptSend.value?.count ?? null,
    async dismissPrompt(prKey) {
      await drafts.dismissPrompt(promptOf(prKey))
      await settle()
    },
    async setAutoSend(on) {
      await preferences.setAutoSend(on)
      await settle()
    },
    async startComment(path, place) {
      const pullRequest = workspace.currentPr.value
      if (!pullRequest) throw new Error('No PR is open')
      const key = await drafts.startNewComment(pullRequest, path, place)
      await settle()
      return key
    },
    typeComment: (key, text) => drafts.updateNewComment(key, text),
    async sendComment(key, how) {
      const started = await drafts.sendNewComment(key, how)
      await settle()
      return started !== null
    },
    async openDraft(key) {
      const draft = drafts.writtenDrafts.value.find(d => d.threadKey === key)
      if (!draft) throw new Error(`No draft ${key} is listed`)
      await navigation.openDraft(draft)
      await settle()
    },
    draftsFolder: () => drafts.writtenDrafts.value.map(d => d.threadKey),
    conversation: threadKey =>
      threadOf(threadKey).messages.map(m => ({
        author: m.actor?.login ?? '',
        body: m.body ?? '',
        sending: m.unconfirmed === true,
      })),
    // Runs
    async defineActions(actions) {
      await preferences.setActions(actions)
      await settle()
    },
    actionsOn: number =>
      prActions
        .actionsOn(snapshotOf(number).pr)
        .map(({ action, going, problem }) => ({ name: action.name, going, problem })),
    async runAction(actionId, number, options) {
      const action = preferences.actions.value.find(a => a.id === actionId)
      if (!action) throw new Error(`No action ${actionId}`)
      await prActions.start(action, snapshotOf(number).pr, options)
      await settle()
    },
    checkoutQuestion() {
      const request = dialogs.checkoutRequest.value
      return (
        request && {
          number: request.pr.number,
          actionId: request.action.id,
          options: request.options,
          choices: prActions.checkoutsOn(request.pr).map(checkout => checkout.action.name),
        }
      )
    },
    async answerCheckout(name) {
      const request = dialogs.checkoutRequest.value
      if (!request) throw new Error('No dialog asks how to check a PR out')
      const { pr, action, options } = request
      dialogs.checkoutRequest.value = null
      // Not awaited, as it can ask about switching the branch first.
      void prActions.checkOut(checkoutNamed(name, pr), pr, { action, options })
      await settle()
    },
    async checkOut(name, number) {
      const { pr } = snapshotOf(number)
      void prActions.checkOut(checkoutNamed(name, pr), pr)
      await settle()
    },
    closeCheckoutQuestion() {
      dialogs.checkoutRequest.value = null
    },
    runs: () =>
      actionRuns.runs.value.map(run => ({
        id: run.id,
        actionId: run.actionId,
        name: run.actionName,
        status: runStatus(run, actionRuns.states.value.get(run.id)),
        error: run.end?.status === 'failed' ? run.end.error : null,
        unread: actionRuns.hasNews(run),
        dismissed: run.dismissed,
        folder: run.folder,
        agent: run.agent,
        note: run.note,
        items: run.items,
        code: run.code,
        reported: run.reported,
      })),
    async runAgain(runId) {
      // Not awaited, as a checkout can ask about switching the branch first.
      void prActions.runAgain(runOf(runId))
      await settle()
    },
    canRunAgain: runId => prActions.canRunAgain(runOf(runId)),
    async continueRun(runId) {
      // Not awaited, as it can ask about the folder first.
      void sessionActions.continueSession(sessionOfRun(runId))
      await settle()
    },
    async copyRunSessionCommand(runId) {
      await sessionActions.copySessionCommand(sessionOfRun(runId))
      await settle()
    },
    async cancelRun(runId) {
      await actionRuns.cancel(runOf(runId))
      await settle()
    },
    async dismissRun(runId) {
      await actionRuns.dismiss(runOf(runId))
      await settle()
    },
    async clearFinished(number) {
      await actionRuns.clearFinished(`o/r#${number}`)
      await settle()
    },
    async markRunRead(runId) {
      await actionRuns.markRead(runOf(runId))
      await settle()
    },
    runPanelShown: () => actionRuns.panelVisible.value,
    runPanel() {
      const runs = actionRuns.currentPrRuns.value.map(run => run.id)
      return { runs, shown: runs.find(id => id === actionRuns.selectedRunId.value) ?? null }
    },
    async openRunPanel() {
      await actionRuns.openPanel()
      await settle()
    },
    async closeRunPanel() {
      await actionRuns.closePanel()
      await settle()
    },
    actionsRow: () => ({
      busy: actionRuns.busyCount.value > 0,
      unread: actionRuns.unread.value.folders.has('actions'),
    }),
    actionsFolder: () => actionRuns.folderEntryList.value.map(entryKey),
    async openFolderReview(reviewId) {
      const listed = actionRuns.folderEntryList.value.find(
        entry => entry.kind === 'review' && entry.review.id === reviewId,
      )
      if (listed?.kind !== 'review') throw new Error(`No review ${reviewId} is listed`)
      agentReviews.openReview(listed.review.prKey, listed.review.id)
      await settle()
    },
    // Agents
    async defineAgents(agents, defaultAgentId) {
      await preferences.setAgents(agents)
      if (defaultAgentId !== undefined) await preferences.setDefaultAgentId(defaultAgentId)
      await settle()
    },
    async askAgent(number, subject, question) {
      const pullRequest = snapshotOf(number).pr
      const asked = askedSubject(pullRequest, subject)
      const id = await agentQuestions.ask(pullRequest, asked, question)
      await settle()
      return id
    },
    async askAgentInComment(key) {
      await drafts.flushText(key)
      const draft = drafts.drafts.value.get(key)
      if (!draft || !isNewComment(draft)) throw new Error(`No new comment ${key}`)
      const pullRequest = workspace.snapshots.value.get(draft.prKey)?.pr
      if (!pullRequest) throw new Error(`No PR ${draft.prKey}`)

      await askAboutLines(pullRequest, draft, draft.body)
      await settle()
      const open = agentQuestions.panel.value
      if (open?.kind !== 'lines') throw new Error('The question didn’t open beside the file')
      return open.conversationId
    },
    agentPanel: () => agentQuestions.panel.value,
    async openAgentPanel(threadKey) {
      const open: AgentPanel = { kind: 'thread', prKey: threadOf(threadKey).pr.key, threadKey }
      agentQuestions.openPanel(open)
      // From this boot's module graph, so it counts in this boot's questions.
      const sidePanel = (await import('~/components/agent/SidePanel.vue')) as { default: typeof SidePanelComponent }
      // Only whether it's on screen counts here. What it draws is the stories' job.
      const panel = mount(sidePanel.default, { props: { panel: open }, shallow: true })
      await settle()
      return panel
    },
    async showAgentDetail() {
      const wrapper = await mountAgentDetail()
      await settle()
      return wrapper
    },
    async askAgain(conversationId, question) {
      await agentQuestions.askAgain(conversationId, question)
      await settle()
    },
    questions: number =>
      agentQuestions.conversations.value.filter(conversation => conversation.prKey === snapshotOf(number).pr.key),
    agentList: () => visibleRows(agentTab.entries.value, agentTab.isCollapsed).map(idOf),
    agentSelection() {
      const shown = agentTab.selected.value
      if (!shown) return null
      if (shown.kind === 'question') return shown.conversation.id
      return shown.kind === 'item' ? shown.item.key : shown.report.key
    },
    async selectOnAgentTab(entry) {
      agentTab.select(entry)
      await settle()
    },
    async toggleReport(key) {
      const entry = agentTab.entries.value.find(each => each.kind === 'report' && each.report.key === key)
      if (entry?.kind !== 'report') throw new Error(`No report ${key} in the list`)
      agentTab.toggle(entry)
      await settle()
    },
    async stopQuestion(conversationId, turnId) {
      await agentQuestions.stop(conversationId, turnId)
      await settle()
    },
    async tryAgainQuestion(conversationId, turnId) {
      await agentQuestions.tryAgain(conversationId, turnId)
      await settle()
    },
    askBlocker: number => agentQuestions.blocker(snapshotOf(number).pr),
    async useInReply(conversationId, turnId) {
      await agentQuestions.useInReply(conversationId, turnId)
      await settle()
    },
    async useInComment(conversationId, turnId) {
      await agentQuestions.useInComment(conversationId, turnId)
      await settle()
    },
    async deleteQuestion(conversationId) {
      await agentQuestions.remove(conversationId)
      await settle()
    },
    async copySessionCommand(conversationId) {
      await runSessionAction(conversationId, 'Copy session command')
    },
    sessionActions: conversationId =>
      sessionActions.sessionItems(agentQuestions.terminalSession(conversationId)).map(item => item.label),
    reviewSessionActions: reviewId =>
      sessionActions.sessionItems(agentReviews.terminalSession(reviewId)).map(item => item.label),
    runSessionAction,
    questionOutput(conversationId, turnId) {
      const turn = agentQuestions.conversations.value
        .find(conversation => conversation.id === conversationId)
        ?.turns.find(t => t.id === turnId)
      if (!turn?.runId) throw new Error(`No run for message ${turnId} in ${conversationId}`)
      return agentRuns.runOutput(turn.runId)
    },
    async defineReviewTypes(types) {
      await preferences.setReviewTypes(types)
      await settle()
    },
    async runReview(number, typeId) {
      await untilStarted(agentReviews.runReview(snapshotOf(number).pr, typeId))
    },
    reviewBlocker: number => agentReviews.blocker(snapshotOf(number).pr),
    reviews: number => agentReviews.reviews.value.filter(review => review.prKey === snapshotOf(number).pr.key),
    reports: number => reports.reportsOf(snapshotOf(number).pr.key),
    items: number => reports.itemsOf(snapshotOf(number).pr.key),
    async answerItem(number, key, kind, note) {
      await reports.answer(itemOf(number, key), kind)
      if (note) await reports.setNote(itemOf(number, key), note)
      await settle()
    },
    async deleteReport(number, key) {
      const deleted = itemActions.deleteReport(reportOf(number, key))
      dialogs.confirmRequest.value?.answer(true)
      await deleted
      await settle()
    },
    async commentOnItem(number, key) {
      await itemActions.commentOnPr(itemOf(number, key))
      await settle()
    },
    itemDraft: (number, key) => itemActions.draftOf(itemOf(number, key))?.threadKey ?? null,
    async itemChange(number, key) {
      // After boot, so it's the booted app's own module. The item's pane watches it, so it needs a scope.
      const { useCodeChange } = await import('~/composables/useCodeChange')
      const scope = effectScope()
      const { changed } = scope.run(() => useCodeChange(itemOf(number, key)))!
      await settle()
      const result = changed.value
      scope.stop()
      return result
    },
    reportSession: (number, key) => sessionActions.reportSession(reportOf(number, key))?.label ?? null,
    async openReportSession(number, key) {
      const action = sessionActions.reportSession(reportOf(number, key))
      if (!action) throw new Error(`Report ${key} has no session to go on with`)
      action.onSelect()
      await settle()
    },
    findings: number => agentFindings.findingsOf(snapshotOf(number).pr.key),
    async stopReview(number) {
      await agentReviews.stopReview(snapshotOf(number).pr.key)
      await settle()
    },
    async tryAgainReview(reviewId) {
      await untilStarted(agentReviews.tryAgain(reviewId))
    },
    reviewing: number => agentReviews.reviewing(snapshotOf(number).pr.key),
    async findingChange(number, key) {
      // After boot, so it's the booted app's own module. The finding's pane watches it, so it needs a scope.
      const { useFindingChange } = await import('~/composables/useFindingChange')
      const scope = effectScope()
      const { changed } = scope.run(() => useFindingChange(findingOf(number, key)))!
      await settle()
      const result = changed.value
      scope.stop()
      return result
    },
    async agreeFinding(number, key) {
      await agentFindings.toggleAgree(findingOf(number, key))
      await settle()
    },
    async commentOnFinding(number, key) {
      await agentFindings.toggleComment(findingOf(number, key))
      await settle()
    },
    async dismissFinding(number, key, reason, note) {
      await agentFindings.toggleDismiss(findingOf(number, key))
      await agentFindings.setReason(findingOf(number, key), reason, note)
      await settle()
    },
    async undoFinding(number, key) {
      await agentFindings.undo(findingOf(number, key))
      await settle()
    },
    async continueFindingInTerminal(number, key) {
      // Not awaited, as it can ask about the folder first.
      void sessionActions.continueInTerminal(findingOf(number, key))
      await settle()
    },
    async copyFindingForAgent(number, key) {
      await agentFindings.copyForAgent(findingOf(number, key))
      await settle()
    },
    async copyAgreedFindings(number) {
      await agentFindings.copyAgreedForAgent(snapshotOf(number).pr.key)
      await settle()
    },
    findingDrafted: (number, key) => agentFindings.hasDraft(findingOf(number, key)),
    async toggleFindingSection(number, section) {
      agentFindings.toggleSection(snapshotOf(number).pr.key, section)
      await settle()
    },
    findingSectionFolded: (number, section) => agentFindings.isFolded(snapshotOf(number).pr.key, section),
    latestVerdict: (number, threadKey) => agentReviews.verdictOn(snapshotOf(number).pr.key, threadKey),
    async useVerdictInReply(number, threadKey) {
      await agentReviews.useVerdictInReply(snapshotOf(number).pr.key, threadKey)
      await settle()
    },
    async findingsShowNoReview() {
      // From this boot's module graph, so it reads this boot's reviews.
      const findingList = (await import('~/components/agent/FindingList.vue')) as {
        default: typeof FindingListComponent
      }
      const noReview = (await import('~/components/agent/NoReview.vue')) as { default: typeof NoReviewComponent }
      // Only which state it's in counts here. What it draws is the stories' job.
      const list = mount(findingList.default, { shallow: true })
      await settle()
      const shown = list.findComponent(noReview.default).exists()
      list.unmount()
      return shown
    },
    shownParts(number) {
      const prKey = snapshotOf(number).pr.key
      const parts = agentParts.mapReviewOf(prKey)?.parts ?? []
      return partOrder(parts, group => agentParts.isFolded(prKey, group)).map(part => part.id)
    },
    async togglePartGroup(number, group) {
      agentParts.toggleGroup(snapshotOf(number).pr.key, group)
      await settle()
    },
    partGroupFolded: (number, group) => agentParts.isFolded(snapshotOf(number).pr.key, group),
    partFindings(number, partId) {
      const map = agentParts.shownMap.value
      if (map?.prKey !== snapshotOf(number).pr.key) throw new Error(`PR ${number}'s map isn't shown`)
      const part = map.parts.find(candidate => candidate.id === partId)
      if (!part) throw new Error(`No part ${partId} in the map shown`)
      return agentParts.partFindings(part).map(finding => finding.key)
    },
    agentSegment: () => preferences.agentSegment.value,
    async showAgentSegment(segment) {
      await preferences.setAgentSegment(segment)
      await settle()
    },
    newComments: (number, path) =>
      drafts
        .newCommentsOn(snapshotOf(number).pr.key, path)
        .map(draft => ({ place: draft.anchor.place, body: draft.body, commit: draft.anchor.commit })),
    // PR commands
    prInfo(number) {
      const { pr } = snapshotOf(number)
      const reviewRequests = pr.reviewRequests.map(r => (r.kind === 'user' ? r.login : r.slug))
      const labels = pr.labels.map(l => l.name)
      return { title: pr.title, status: pr.status, isDraft: pr.isDraft, reviewRequests, labels }
    },
    prHeader: () => ({
      hostName: prCommands.hostName.value,
      isMine: prCommands.isMine.value,
      canReview: prCommands.canReview.value,
      reviewRequested: prCommands.reviewRequested.value,
      canOpenInEditor: prCommands.canOpenInEditor.value,
      canCheckOut: prCommands.canCheckOut.value,
      worktree: prCommands.worktree.value?.path ?? null,
    }),
    descriptionEditRequest: () => prCommandsModule.descriptionEditRequest.value?.prKey ?? null,
    async command(name, number) {
      await showPr(number)
      const openedBefore = world.opened.length
      await prCommandActions[name](prCommands)
      await settle()
      // Hashing the path runs outside the event loop, so settling can come too early for it.
      if (name === 'open file on GitHub') {
        for (let i = 0; i < 1000 && world.opened.length === openedBefore; i++) await nextMacrotask()
      }
    },
    async shortcut(id) {
      shortcutActions[id]()
      await settle()
    },
    async setPrState(number, target) {
      await showPr(number)
      prCommands.setPrState(target)
      await settle()
    },
    async setReviewers(number, logins) {
      await showPr(number)
      // As the picker does, which goes by lower case and spells what it hands back again.
      const asked = prCommands.requestedReviewers.value
      const lower = (list: string[]) => list.map(login => login.toLowerCase())
      const { added, removed } = pickChanges(startStates(lower(asked)), startStates(lower(logins)))
      prCommands.setReviewers(spellLogins(added, asked, logins), spellLogins(removed, asked, logins))
      await settle()
    },
    async setLabels(number, before, after) {
      await showPr(number)
      const { added, removed } = pickChanges(startStates(before), startStates(after))
      prCommands.setLabels(snapshotOf(number).pr, added, removed)
      await settle()
    },
    async setLabelsAfterSwitching(opened, shown, before, after) {
      await showPr(opened)
      const pr = snapshotOf(opened).pr
      await showPr(shown)
      const { added, removed } = pickChanges(startStates(before), startStates(after))
      prCommands.setLabels(pr, added, removed)
      await settle()
    },
    async loadRepoLabels(repo) {
      await workspace.loadRepoLabels(repo)
      await settle()
    },
    repoLabels: repo => (workspace.repoLabels.value[repo] ?? []).map(l => l.name),
    async setTitle(number, title) {
      await showPr(number)
      prCommands.setTitle(snapshotOf(number).pr, title)
      await settle()
    },
    async react(threadKey, messageId, content) {
      messageActions.react(messageOf(threadKey, messageId), content)
      await settle()
    },
    reactions: (threadKey, messageId) =>
      (messageOf(threadKey, messageId).reactions ?? []).map(r => ({
        content: r.content,
        count: r.count,
        mine: r.viewerReacted,
      })),
    threadMessages: threadKey => threadOf(threadKey).messages.map(m => m.id),
    async deleteMessage(threadKey, messageId) {
      messageActions.remove(messageOf(threadKey, messageId))
      await settle()
    },
    async startReview(number, verdict) {
      await showPr(number)
      await prCommands.startReview(verdict)
      await settle()
    },
    pendingReviewComments: () => prCommands.pendingReview.value?.comments.map(c => c.id) ?? [],
    async openPendingComment(number, commentId) {
      await showPr(number)
      const comment = prCommands.pendingReview.value?.comments.find(c => c.id === commentId)
      if (!comment) throw new Error(`No pending comment ${commentId}`)
      await prCommands.openComment(comment)
      await settle()
    },
    // Bulk changes
    selectingPrs: () => prSelection.selecting.value,
    async bulkSelect(numbers) {
      workspace.select({ kind: 'overview' })
      // Leaving a screen ends selecting, so that has to have run before selecting starts.
      await settle()
      prSelection.setSelecting(true)
      prSelection.selectOnly(numbers.map(number => `o/r#${number}`))
      await settle()
    },
    bulkSelected: () => prSelection.selected.value.map(member => member.pr.number),
    async bulkChangeState(change) {
      void prSelection.setState(bulkStates[change])
      await settle()
    },
    async bulkChangeReviewers(added, removed) {
      void prSelection.changeReviewers(added, removed)
      await settle()
    },
    async bulkChangeLabels(added, removed) {
      void prSelection.changeLabels(added, removed)
      await settle()
    },
    // Stacks and their names
    async openStackPage(number) {
      workspace.openStack(`o/r#${number}`)
      await settle()
    },
    stackPage() {
      const current = workspace.selectedStack.value
      return current && { title: current.title, prs: current.members.map(m => m.pr.number) }
    },
    stackTab: () => workspace.stackTab.value,
    async showStackTab(tab) {
      workspace.stackTab.value = tab
      await settle()
    },
    currentPr: () => workspace.currentPr.value?.number ?? null,
    stackCursor() {
      const key = stacks.page.cursor.value
      return key === null ? null : Number(key.slice(key.indexOf('#') + 1))
    },
    async stackMenu(action) {
      await stackMenuActions[action](stackCommands)
      await settle()
    },
    overviewStacks: () =>
      stacks.overviewItems.value.flatMap(item =>
        item.kind === 'stack'
          ? [
              {
                root: Number(item.key.slice(item.key.indexOf('#') + 1)),
                title: item.stack.title,
                prs: item.stack.members.map(m => m.pr.number),
                open: stacks.isStackOpen(item.stack),
              },
            ]
          : [],
      ),
    async toggleOverviewStack(root) {
      const item = stacks.overviewItems.value.find(i => i.kind === 'stack' && i.key === `o/r#${root}`)
      if (item?.kind !== 'stack') throw new Error(`No stack rooted at PR ${root}`)
      stacks.toggleStack(item.stack)
      await settle()
    },
    async setNamingStyle(style) {
      await stackNames.setNamingStyle(style)
      await settle()
    },
    async regenerateStackNames() {
      await stackNames.regenerateStackNames()
      await settle()
    },
    async renameStack(name) {
      const stack = workspace.selectedStack.value
      if (!stack) throw new Error('No stack page is open')
      await stackNames.renameStack(stack, name)
      await settle()
    },
    async regenerateStackName() {
      await stackCommands.regenerateName()
      await settle()
    },
    // Notifications
    async changeNotifications(changes) {
      await preferences.setNotificationSettings(changes)
      await settle()
    },
    async clickNotification(index) {
      const clicked = world.notifications[index]
      if (clicked?.id === undefined) throw new Error(`No notification ${index}`)
      if (!world.notificationClicked) throw new Error('The app is not listening for notification clicks')
      world.notificationClicked(clicked.id)
      await settle()
    },
    // Moving between threads
    async stepThread(direction) {
      navigation.step(stepOf[direction])
      await settle()
    },
    async nextNeedingYou() {
      navigation.nextNeedingYou()
      await settle()
    },
    async stepDraft(direction) {
      navigation.stepDraft(stepOf[direction])
      await settle()
    },
    async stepRun(direction) {
      navigation.stepRun(stepOf[direction])
      await settle()
    },
    async nextUnreadRun() {
      navigation.nextUnreadRun()
      await settle()
    },
    openRun: () => actionRuns.selectedRunId.value,
    // Updates
    async checkForUpdatesFromMenu() {
      const handler = world.eventHandlers.get('menu-check-updates')
      if (!handler) throw new Error('The app is not listening for the menu')
      handler(null)
      await settle()
    },
    async chooseOnToast(label) {
      const toast = world.toasts.find(t => t.actions?.some(a => a.label === label))
      const action = toast?.actions?.find(a => a.label === label)
      if (!toast || !action) throw new Error(`No toast offers ${label}`)
      // A toast closes itself once a button on it is clicked.
      world.toasts.splice(world.toasts.indexOf(toast), 1)
      action.onClick()
      await settle()
    },
    stopRunsQuestion() {
      const request = dialogs.stopRunsRequest.value
      return request && { running: request.running, reason: request.reason }
    },
    async answerStopRuns(confirm) {
      const request = dialogs.stopRunsRequest.value
      if (!request) throw new Error('No dialog asks about the runs')
      if (confirm) {
        dialogs.stopRunsRequest.value = null
        await request.proceed()
      } else {
        request.onCancel?.()
        dialogs.stopRunsRequest.value = null
      }
      await settle()
    },
    confirmQuestion() {
      const request = dialogs.confirmRequest.value
      return (
        request && { title: request.title, description: request.description ?? null, details: request.details ?? [] }
      )
    },
    async answerConfirm(yes) {
      const request = dialogs.confirmRequest.value
      if (!request) throw new Error('No dialog asks for a yes or no')
      request.answer(yes)
      await settle()
    },
    // Worktrees
    worktrees: () =>
      worktreesPage.groups.value.map(group => ({
        id: group.id,
        rows: group.rows.map(row => ({
          path: row.worktree.path,
          branch: row.worktree.branch,
          changes: row.worktree.changes,
          pr: row.pr?.number ?? null,
          cached: row.cached,
        })),
      })),
    async refreshWorktrees() {
      await worktreesPage.refresh()
      await settle()
    },
    async openWorktreeRow(path) {
      const row = worktreesPage.rows.value.find(r => r.worktree.path === path)
      if (!row) throw new Error(`No worktree ${path} is listed`)
      worktreesPage.open(row)
      await settle()
    },
    async openWorktreeInEditor(path) {
      worktreeActions.openFolder(path)
      await settle()
    },
    async revealWorktree(path) {
      worktreeActions.reveal(path)
      await settle()
    },
    // Documents
    documents: () =>
      documents.documents.value.map(doc => ({
        path: doc.path,
        shownPath: documents.shortPathOf(doc.path),
        title: doc.title,
      })),
    shownDocument() {
      const shown = documents.documents.value.find(doc => doc.id === documents.shownDocumentId.value)
      return shown ? { path: shown.path, content: documents.contentOf(shown.id) } : null
    },
    documentsYourTurn: () => documents.groups.value.changed.map(doc => doc.path),
    documentsCount: () => documents.yourTurnCount.value,
    documentStatus: path => documentComments.statusOf(documentIdOf(path)),
    async openDocumentFromPicker() {
      await documents.chooseAndOpen()
      await settle()
    },
    async openDocumentByPath(typed) {
      const problem = await documents.openTypedPath(typed)
      await settle()
      return problem
    },
    async openWithRvu(paths) {
      world.documents.opened.push(...paths)
      const handler = world.eventHandlers.get('documents-opened')
      if (!handler) throw new Error('The app is not listening for opened files')
      handler(null)
      await settle()
    },
    async showDocument(path) {
      documents.show(documentIdOf(path))
      await settle()
    },
    async stepDocument(direction) {
      documents.step(stepOf[direction])
      await settle()
    },
    async openDocumentInFullView() {
      workspace.select({ kind: 'document', id: shownDocumentId() })
      await settle()
    },
    async removeShownDocument() {
      await documents.remove(shownDocumentId())
      await settle()
    },
    async openShownDocumentInEditor() {
      await documents.openInEditor()
      await settle()
    },
    // Comments on the document shown
    documentComments: () =>
      documentComments.commentsOf(shownDocumentId()).map(({ body, places, status }) => ({
        body,
        words: places.map(place => place.quote),
        status: status.kind === 'unsent' ? 'unsent' : `${status.kind} round ${status.round}`,
      })),
    documentWords() {
      const content = documents.contentOf(shownDocumentId())
      if (content.state !== 'ready') throw new Error('The document isn’t on screen')

      const { text } = content
      return documentComments.commentsOf(shownDocumentId()).map(comment => ({
        body: comment.body,
        state: wordsState(text, comment),
        now: comment.places.map(({ start, end }) => text.slice(start, end)),
      }))
    },
    async pickDocumentWords(words) {
      documentComments.start(shownDocumentId(), rangeOfWords(words))
      await settle()
    },
    async startDocumentComment(words, body) {
      await app.pickDocumentWords(words)
      commentWriting.updateDraft(shownDocumentId(), body)
      await settle()
    },
    documentDraft() {
      const draft = commentWriting.draftOf(shownDocumentId())
      return draft && { body: draft.body, words: draft.places.map(place => place.quote) }
    },
    async addDocumentComment() {
      await documentComments.addDraft(shownDocumentId())
      await settle()
    },
    async commentOnDocument(words, body) {
      await app.startDocumentComment(words, body)
      await app.addDocumentComment()
    },
    async addWordsToDocumentComment(body, words) {
      await documentComments.addPlace(documentCommentOf(body).id, rangeOfWords(words))
      await settle()
    },
    async editDocumentComment(body, newBody) {
      await documentComments.edit(documentCommentOf(body).id, newBody)
      await settle()
    },
    async resolveDocumentComment(body) {
      await documentComments.resolve(documentCommentOf(body).id)
      await settle()
    },
    async deleteDocumentComment(body) {
      await documentComments.remove(documentCommentOf(body).id)
      await settle()
    },
    async showResolvedDocumentComments() {
      await documentComments.setShowResolved(shownDocumentId(), true)
      await settle()
    },
    async copyDocumentForAgent() {
      await documentComments.copyForAgent(shownDocumentId())
      await settle()
    },
  }
  running = app
  return app
}
