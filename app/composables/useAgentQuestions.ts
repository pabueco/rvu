import { BACKGROUND_ENV } from '@core/actions/env'
import { isRunning } from '@core/actions/run'
import { continuedBy, type TerminalSession } from '@core/actions/session'
import { defaultAgent } from '@core/agents/agent'
import { ANSWER_TOOL, answerForGitHub, parseAnswer } from '@core/agents/answer'
import {
  answerTurn,
  endTurn,
  failTurn,
  interruptTurns,
  isUnread,
  latestSession,
  newConversation,
  newTurn,
  nextToRun,
  planRun,
  questionNotification,
  reportSession,
  retryTurn,
  startTurn,
  updateTurn,
  usableSession,
  withTurn,
  type Conversation,
  type QuestionSubject,
  type RunPlan,
  type SessionOrigin,
  type Turn,
  type TurnRun,
} from '@core/agents/conversation'
import { unknownTool, type ToolCall, type ToolReply } from '@core/agents/mcp'
import { followUpPrompt, questionPrompt, subjectText, type SubjectContext } from '@core/agents/prompt'
import type { CodeVersion } from '@core/agents/references'
import type { Report } from '@core/agents/reports'
import { READING_TOOLS } from '@core/agents/reportTools'
import { subjectLabel, subjectPlace } from '@core/agents/subject'
import { forkEnv } from '@core/agents/variables'
import type { NewCommentAnchor, PullRequest } from '@core/domain/types'
import { errorText } from '~/lib/errorText'
import { nowIso } from '~/lib/time'
import { cleanUpCopies, inAgentFolder, needsCheckout, type AgentFolder } from './agentFolders'
import { answerReading } from './reportCalls'
import type { RunPlace } from './useAppDialogs'
import { useDrafts } from './useDrafts'
import { notify } from './useNotifications'
import { usePreferences } from './usePreferences'
import { useReports } from './useReports'
import { useRunPlace } from './useRunPlace'
import { useWindowFocus } from './useWindowFocus'
import { useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'
import { historyOf } from './workspace/history'
import { startProcess, stopProcess } from './workspace/runProcess'
import { services, whenReady } from './workspace/services'

/** What the side panel is about: the thread, the lines or the item it's beside. */
export type AgentPanel =
  | { kind: 'thread'; prKey: string; threadKey: string }
  | { kind: 'lines'; prKey: string; conversationId: string }
  | { kind: 'item'; prKey: string; itemKey: string }

/** Why Ask agent can't be used, and what fixes it. */
export type AskBlocker = { message: string; fix: 'checkout' | 'agents' }

const NO_AGENT = 'Add an agent in Settings › Agents to ask questions'
const SESSION_OPEN = 'This session is open in the terminal. Go on there, or quit it first.'

const { agents, defaultAgentId, checkouts, notificationSettings } = usePreferences()
// Shared and cheap to start, and `isWatched` below needs it before any caller exists.
const windowFocused = useWindowFocus()

const conversations = shallowRef<Conversation[]>([])
const panel = shallowRef<AgentPanel | null>(null)
/**
 * The conversations components on screen show, once for each component: one beside another pane can mount
 * before the last one unmounts.
 */
const shownIds = shallowRef<readonly string[]>([])
/** Conversations whose next turn is being started, so asking again meanwhile doesn't start it twice. */
const starting = new Set<string>()

const find = (id: string) => conversations.value.find(conversation => conversation.id === id) ?? null

const conversationOfThread = (threadKey: string) =>
  conversations.value.find(({ subject }) => subject.kind === 'thread' && subject.threadKey === threadKey) ?? null

/** An item's one chat. */
const chatOf = (prKey: string, itemKey: string) =>
  conversations.value.find(
    ({ prKey: key, subject }) => key === prKey && subject.kind === 'item' && subject.itemKey === itemKey,
  ) ?? null

/** The conversation a new message on this subject goes to, or null when it starts one. */
function existingOf(prKey: string, subject: QuestionSubject): Conversation | null {
  if (subject.kind === 'thread') return conversationOfThread(subject.threadKey)
  if (subject.kind === 'item') return chatOf(prKey, subject.itemKey)
  return null
}

function apply(conversation: Conversation) {
  conversations.value = [...conversations.value.filter(c => c.id !== conversation.id), conversation]
}

async function save(conversation: Conversation) {
  apply(conversation)
  await services().store.saveConversation(conversation)
}

/** Changes the conversation as it is now, which a run may have changed since it was read. Null once it's gone. */
async function change(id: string, edit: (conversation: Conversation) => Conversation): Promise<Conversation | null> {
  const conversation = find(id)
  if (!conversation) return null

  const changed = edit(conversation)
  await save(changed)
  return changed
}

const changeTurn = (id: string, turnId: string, edit: (turn: Turn) => Turn) =>
  change(id, conversation => updateTurn(conversation, turnId, edit))

const turnOf = (id: string, turnId: string) => find(id)?.turns.find(turn => turn.id === turnId) ?? null

/** The question a panel shows, or null before a thread's or an item's first message. */
function panelConversation(open: AgentPanel): Conversation | null {
  switch (open.kind) {
    case 'thread':
      return conversationOfThread(open.threadKey)
    case 'lines':
      return find(open.conversationId)
    case 'item':
      return chatOf(open.prKey, open.itemKey)
  }
}

/** In front of the viewer, so its news is no news to them. */
const isWatched = (id: string) => windowFocused.value && shownIds.value.includes(id)

/** Questions with news the viewer is looking at, which are read at once. */
const watchedUnread = computed(() => conversations.value.filter(c => isWatched(c.id) && isUnread(c)))

function blocker(pr: PullRequest): AskBlocker | null {
  if (!checkouts.value[pr.repo]) return { message: needsCheckout(pr.repo), fix: 'checkout' }
  if (!defaultAgent(agents.value, defaultAgentId.value)) return { message: NO_AGENT, fix: 'agents' }
  return null
}

/** The subject's conversation gets the message as its next turn; lines always start a new one. Returns its id. */
async function ask(pr: PullRequest, subject: QuestionSubject, question: string): Promise<string> {
  const turn = newTurn(crypto.randomUUID(), question, nowIso())
  const existing = existingOf(pr.key, subject)
  const conversation = existing ? withTurn(existing, turn) : newConversation(crypto.randomUUID(), pr.key, subject, turn)

  await save(conversation)
  void schedule(conversation.id)
  return conversation.id
}

async function askAgain(conversationId: string, question: string) {
  const changed = await change(conversationId, conversation =>
    withTurn(conversation, newTurn(crypto.randomUUID(), question, nowIso())),
  )
  if (changed) void schedule(conversationId)
}

async function tryAgain(conversationId: string, turnId: string) {
  const changed = await changeTurn(conversationId, turnId, retryTurn)
  if (changed) void schedule(conversationId)
}

/** Starts the conversation's next queued turn, unless one is running. A turn that can't start fails, and the next one goes. */
async function schedule(conversationId: string) {
  const conversation = find(conversationId)
  const turn = conversation && nextToRun(conversation)
  if (!turn || starting.has(conversationId)) return

  starting.add(conversationId)
  try {
    await startRun(conversation, turn)
  } catch (e) {
    await changeTurn(conversationId, turn.id, failed => failTurn(failed, errorText(e)))
  } finally {
    starting.delete(conversationId)
  }
  // Starts nothing while this one runs. If it couldn't start, the next queued one goes.
  await schedule(conversationId)
}

/** From the store, as a question left from before a restart can start before the runs are in memory. */
async function isOpenInTerminal(sessionId: string): Promise<boolean> {
  const actionRuns = await services().store.listRuns()
  return actionRuns.some(run => isRunning(run) && run.agent?.sessionId === sessionId)
}

/** The report whose item the conversation is about. Null for any other, and once it's deleted. */
function reportAskedAbout({ prKey, subject }: Conversation): Report | null {
  if (subject.kind !== 'item') return null

  const { itemOf, reportOf } = useReports()
  const item = itemOf(prKey, subject.itemKey)
  return item && reportOf(prKey, item.reportKey)
}

/** The session that made the report, if rvu knows it. */
function sessionOfReport({ agent, folder }: Report): SessionOrigin | null {
  return agent?.sessionId && folder ? { agentId: agent.id, sessionId: agent.sessionId, folder } : null
}

/** Where the conversation goes on: where it was, as long as the PR is there, or else where the viewer wants it. */
async function choosePlaceFor({ turns }: Conversation, pr: PullRequest): Promise<RunPlace | null> {
  const { isOwnCopy, isCheckedOutIn } = useWorktrees()
  const folder = turns.findLast(({ worktree }) => worktree !== null)?.worktree
  if (folder && (isOwnCopy(folder) || (await isCheckedOutIn(folder, pr)))) return { folder }

  return useRunPlace().choosePlace(pr, `Where should the agent read #${pr.number}?`, { copyWillDo: true })
}

/** rvu's copy takes the place of a folder that's gone. */
async function placeOfSession(folder: string, pr: PullRequest): Promise<RunPlace> {
  const { refresh, isGone } = useWorktrees()
  await refresh(pr.repo)
  return { folder: isGone(folder, pr.repo) ? null : folder }
}

async function startRun(conversation: Conversation, turn: Turn) {
  // Known before anything is awaited, as the report can be deleted meanwhile.
  const report = reportAskedAbout(conversation)
  const reporter = agents.value.find(({ id }) => id === report?.agent?.id)
  const agent = reporter ?? defaultAgent(agents.value, defaultAgentId.value)
  if (!agent) throw new Error(NO_AGENT)
  const pr = useWorkspace().snapshots.value.get(conversation.prKey)?.pr
  if (!pr) throw new Error('That PR isn’t stored any more.')

  const origin = report && sessionOfReport(report)
  // A chat about an item stays where its session is, wherever the PR is by now.
  const session = conversation.subject.kind === 'item' ? usableSession(conversation, turn.id, agent, origin) : null
  const place = session ? await placeOfSession(session.folder, pr) : await choosePlaceFor(conversation, pr)
  if (!place) {
    await changeTurn(conversation.id, turn.id, queued => endTurn(queued, { exitCode: null, stopped: true }))
    return
  }

  await inAgentFolder(pr, place.folder, async at => {
    const { folder, code } = at
    const here = { folder, newSessionId: crypto.randomUUID() }
    const plan = planRun(conversation, turn.id, agent, here, origin)
    // Run twice at once, a session fails or splits in two, depending on the agent. Forking one that's open is fine.
    if (plan.kind === 'continue' && (await isOpenInTerminal(plan.sessionId))) throw new Error(SESSION_OPEN)
    const prompt = await promptFor(conversation, turn.question, plan, pr, at)

    // From here on nothing is awaited until the process is known, so one that's stopped or deleted can't be missed.
    const runId = crypto.randomUUID()
    const isStarted = markStarted(conversation.id, turn.id, {
      agentId: agent.id,
      runId,
      sessionId: plan.sessionId,
      worktree: folder,
      base: code.base,
      head: code.head,
      at: nowIso(),
    })
    if (!isStarted) return

    await startProcess({
      runId,
      // The head it reads, which may not be the PR's newest.
      pr: { ...pr, headOid: code.head },
      command: plan.command,
      folder,
      sessionId: plan.sessionId,
      tools: [ANSWER_TOOL, ...READING_TOOLS],
      env: { ...BACKGROUND_ENV, ...(plan.kind === 'fork' ? forkEnv(plan.forkedFrom) : {}) },
      input: { kind: 'stdin', text: prompt },
      owner: {
        onCall: async call => answerReading(pr.key, call) ?? (await answerCall(conversation.id, turn.id, call)),
        onSession: async sessionId => {
          await changeTurn(conversation.id, turn.id, running => reportSession(running, sessionId))
        },
        onEnd: async ({ exitCode }, stopped) => {
          if (useWorktrees().isOwnCopy(folder)) cleanUpCopies()
          await finishTurn(conversation.id, turn.id, { exitCode, stopped })
        },
      },
    })
  })
}

/** Starts the turn unless it was stopped or deleted while its run was being prepared. */
function markStarted(conversationId: string, turnId: string, run: TurnRun): boolean {
  if (turnOf(conversationId, turnId)?.status !== 'queued') return false

  changeTurn(conversationId, turnId, queued => startTurn(queued, run)).catch((e: unknown) =>
    console.error('Couldn’t save a started question', e),
  )
  return true
}

/** A continued session already has the rules. */
async function promptFor(
  { subject }: Conversation,
  question: string,
  plan: RunPlan,
  pr: PullRequest,
  { code, inCopy, description }: AgentFolder,
): Promise<string> {
  if (plan.kind === 'continue') return followUpPrompt({ question, code })

  return questionPrompt({
    pr,
    description,
    code,
    inCopy,
    subject: subjectText(subject, await contextOf(subject, pr, code)),
    question,
    earlier: plan.earlier,
    forked: plan.kind === 'fork',
  })
}

async function contextOf(subject: QuestionSubject, pr: PullRequest, code: CodeVersion): Promise<SubjectContext> {
  const nothing: SubjectContext = { thread: null, lines: null, item: null }

  switch (subject.kind) {
    case 'thread':
      return { ...nothing, thread: useWorkspace().findThread(subject.threadKey) }
    case 'lines':
      return { ...nothing, lines: await linesOf(subject.anchor, pr, code) }
    case 'item':
      return { ...nothing, item: await itemTextOf(subject.itemKey, pr) }
  }
}

/** The item as the prompt gives it, with its code as its agent read it, which the folder may not hold any more. */
async function itemTextOf(itemKey: string, pr: PullRequest): Promise<string | null> {
  const { itemOf, textForAgent } = useReports()
  const item = itemOf(pr.key, itemKey)
  return item && textForAgent(item, pr)
}

async function linesOf({ path, place }: NewCommentAnchor, pr: PullRequest, code: CodeVersion): Promise<string | null> {
  if (place.subject !== 'lines') return null

  const text = await historyOf(pr.repo).fileText(place.side === 'old' ? code.base : code.head, path)
  if (text === null) return null

  return text
    .split('\n')
    .slice(place.start - 1, place.end)
    .join('\n')
}

/** Keeps the answer as the agent gave it: only the call's shape is checked. */
async function answerCall(conversationId: string, turnId: string, call: ToolCall): Promise<ToolReply> {
  if (call.tool !== ANSWER_TOOL.name) return unknownTool(call)

  const answer = parseAnswer(call.arguments)
  await changeTurn(conversationId, turnId, running => answerTurn(running, { ...answer, at: nowIso() }))
  return { text: 'Answer received.', isError: false }
}

async function finishTurn(conversationId: string, turnId: string, end: { exitCode: number | null; stopped: boolean }) {
  const conversation = await changeTurn(conversationId, turnId, running => endTurn(running, end))
  if (!conversation) return

  notifyEnd(conversation, turnId)
  await schedule(conversationId)
}

function notifyEnd(conversation: Conversation, turnId: string) {
  const turn = conversation.turns.find(t => t.id === turnId)
  if (!turn || isWatched(conversation.id)) return

  const notification = questionNotification(conversation, turn, placeOf(conversation), notificationSettings.value.runs)
  if (notification) notify(notification)
}

/** "a.ts:3", an item's title, or the PR's title for a thread not on code. */
function placeOf({ subject, prKey }: Conversation): string {
  const { findThread, snapshots } = useWorkspace()
  if (subject.kind === 'item') {
    const item = useReports().itemOf(prKey, subject.itemKey)
    if (item) return item.title
  }
  const thread = subject.kind === 'thread' ? (findThread(subject.threadKey)?.thread ?? null) : null
  return subjectPlace(subject, thread) ?? snapshots.value.get(prKey)?.pr.title ?? prKey
}

/**
 * The session to continue in a terminal, once an answer has named one and its agent can continue it. None while a
 * message is being answered, which may be in that session.
 */
function terminalSession(conversationId: string): TerminalSession | null {
  const conversation = find(conversationId)
  if (!conversation || !isSettled(conversation)) return null

  const session = latestSession(conversation)
  if (!session) return null

  return continuedBy(agents.value, session.agentId, session.sessionId, {
    folder: session.worktree,
    prKey: conversation.prKey,
    name: `Question · ${placeOf(conversation)}`,
    run: null,
  })
}

/** Whether a message is being answered in that session, which can't go on elsewhere meanwhile. */
function isWorkingIn(sessionId: string): boolean {
  return conversations.value.some(conversation =>
    conversation.turns.some(turn => turn.status === 'running' && turn.sessionId === sessionId),
  )
}

/** A message whose run hasn't started ends as stopped, and its run never starts. */
async function stop(conversationId: string, turnId: string) {
  const turn = turnOf(conversationId, turnId)
  if (turn?.status === 'running' && turn.runId) await stopProcess(turn.runId)
}

async function remove(conversationId: string) {
  const conversation = find(conversationId)
  if (!conversation) return

  // Out of the list before its run stops, so the run's end can't save it again.
  conversations.value = conversations.value.filter(c => c.id !== conversationId)
  const running = conversation.turns.find(turn => turn.status === 'running')
  if (running?.runId) await stopProcess(running.runId)
  await services().store.deleteConversation(conversationId)
}

/** For a component showing a conversation: counts it as on screen while mounted, so its news is read at once. */
export function useConversationShown(id: MaybeRefOrGetter<string | null>) {
  let shown: string | null = null

  function forget() {
    const at = shown === null ? -1 : shownIds.value.indexOf(shown)
    if (at >= 0) shownIds.value = shownIds.value.filter((_, index) => index !== at)
    shown = null
  }

  watch(
    () => toValue(id),
    next => {
      forget()
      if (next !== null) shownIds.value = [...shownIds.value, next]
      shown = next
    },
    { immediate: true },
  )
  onUnmounted(forget)
}

function openPanel(open: AgentPanel) {
  panel.value = open
}

function closePanel() {
  panel.value = null
}

/** The answer's text, with the question it answers. */
function answerOf(conversationId: string, turnId: string) {
  const conversation = find(conversationId)
  const answer = conversation?.turns.find(turn => turn.id === turnId)?.answer
  return conversation && answer?.text ? { conversation, text: answer.text, references: answer.references } : null
}

const textForGitHub = (answer: NonNullable<ReturnType<typeof answerOf>>): string =>
  answerForGitHub(answer, useReports().gitHubNames(answer.conversation.prKey))

/** Puts these in place of the questions in memory, without storing them. For stories. */
export function setQuestions(seeded: Conversation[]) {
  conversations.value = seeded
}

const isSettled = (conversation: Conversation) =>
  conversation.turns.every(turn => turn.status !== 'running' && turn.status !== 'queued')

const runIdsOf = (turns: Turn[]) => turns.flatMap(turn => (turn.runId ? [turn.runId] : []))

/** Settles what the last page left running: nothing outlives the page that started it. */
async function load() {
  const { store } = services()
  const stored = await store.listConversations()
  conversations.value = stored.map(interruptTurns)

  const unsettled = stored.filter(conversation => !isSettled(conversation))
  for (const conversation of unsettled) await store.saveConversation(interruptTurns(conversation))

  // Not awaited: each process gets a few seconds to stop, which would hold up every later feature's start.
  const running = unsettled.flatMap(conversation => conversation.turns).filter(turn => turn.status === 'running')
  for (const runId of runIdsOf(running)) {
    stopProcess(runId).catch((e: unknown) => console.error('Couldn’t stop an agent run', e))
  }

  // Coming into view is reading it.
  watch(watchedUnread, seen => {
    for (const conversation of seen) void change(conversation.id, c => ({ ...c, readAt: nowIso() }))
  })
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(load)
}

/** What a question is: its messages and answers, kept and queued, and where it shows. */
export function useAgentQuestions() {
  init()
  const toast = useToast()

  /** Puts the answer into the thread's reply: through its box when one is on screen, else into its draft. */
  async function useInReply(conversationId: string, turnId: string) {
    const answer = answerOf(conversationId, turnId)
    const subject = answer?.conversation.subject
    if (!answer || subject?.kind !== 'thread') return

    const view = useWorkspace().findThread(subject.threadKey)
    if (!view) throw new Error('That thread isn’t there any more.')

    await useDrafts().appendToReply(view, textForGitHub(answer))
    // Said either way: the box that took it can be out of sight, beside a file in a long diff.
    toast.add({ title: `Added to your reply in ${subjectLabel(subject, view)}` })
  }

  /** Starts a draft comment on the lines asked about, with the answer as its text. */
  async function useInComment(conversationId: string, turnId: string) {
    const answer = answerOf(conversationId, turnId)
    const subject = answer?.conversation.subject
    if (!answer || subject?.kind !== 'lines') return

    const pr = useWorkspace().snapshots.value.get(answer.conversation.prKey)?.pr
    if (!pr) throw new Error('That PR isn’t stored any more.')

    const { path, place } = subject.anchor
    await useDrafts().startNewComment(pr, path, place, textForGitHub(answer))
    toast.add({ title: `Started a comment on ${subjectPlace(subject, null)}` })
  }

  return {
    conversations: shallowReadonly(conversations),
    panel: shallowReadonly(panel),
    panelConversation,
    conversationOfThread,
    chatOf,
    blocker,
    ask,
    askAgain,
    tryAgain,
    stop,
    remove,
    openPanel,
    closePanel,
    useInReply,
    useInComment,
    terminalSession,
    isWorkingIn,
  }
}
