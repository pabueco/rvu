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
  newestFirst,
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
import { findingForAgent, findingPlace } from '@core/agents/findingText'
import { partForAgent } from '@core/agents/partText'
import { refused, unknownTool, type ToolCall, type ToolReply } from '@core/agents/mcp'
import { followUpPrompt, questionPrompt, subjectText, type SubjectContext } from '@core/agents/prompt'
import type { Report } from '@core/agents/reports'
import { READING_TOOLS } from '@core/agents/reportTools'
import { subjectLabel, subjectPlace } from '@core/agents/subject'
import { forkEnv } from '@core/agents/variables'
import type { NewCommentAnchor, PullRequest } from '@core/domain/types'
import { stepItem } from '@core/views/navigation'
import { isQuestion } from '@core/views/questionList'
import { errorText } from '~/lib/errorText'
import { nowIso } from '~/lib/time'
import { answerReading } from './reportCalls'
import { openFinding, useAgentFindings } from './useAgentFindings'
import { allReviews, useAgentReviews } from './useAgentReviews'
import { needsCheckout, useAgentRuns, type AgentLaunch, type RunSetup } from './useAgentRuns'
import { useDrafts } from './useDrafts'
import { notify } from './useNotifications'
import { usePreferences } from './usePreferences'
import { useReports } from './useReports'
import { useWindowFocus } from './useWindowFocus'
import { useWorkspace } from './useWorkspace'
import { services, whenReady } from './workspace/services'

/** What the side panel beside a thread or some lines is about. */
export type AgentPanel =
  { kind: 'thread'; prKey: string; threadKey: string } | { kind: 'lines'; prKey: string; conversationId: string }

/** Why Ask agent can't be used, and what fixes it. */
export type AskBlocker = { message: string; fix: 'checkout' | 'agents' }

const NO_AGENT = 'Add an agent in Settings › Agents to ask questions'
const SESSION_OPEN = 'This session is open in the terminal. Go on there, or quit it first.'

const { agents, defaultAgentId, checkouts, notificationSettings, setAgentSegment } = usePreferences()
const runs = useAgentRuns()
// Shared and cheap to start, and `isWatched` below needs it before any caller exists.
const windowFocused = useWindowFocus()

const conversations = shallowRef<Conversation[]>([])
/** One for the whole app: the question Agent › Questions shows. */
const selectedId = ref<string | null>(null)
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

/** A finding's one follow-up. */
const followUpOf = (prKey: string, findingKey: string) =>
  conversations.value.find(
    ({ prKey: key, subject }) => key === prKey && subject.kind === 'finding' && subject.findingKey === findingKey,
  ) ?? null

/** A part's one conversation. Every map numbers its parts from p1, so the review tells them apart. */
const conversationOfPart = (reviewId: string, partId: string) =>
  conversations.value.find(
    ({ subject }) => subject.kind === 'part' && subject.reviewId === reviewId && subject.partId === partId,
  ) ?? null

/** An item's one chat. */
const chatOf = (prKey: string, itemKey: string) =>
  conversations.value.find(
    ({ prKey: key, subject }) => key === prKey && subject.kind === 'item' && subject.itemKey === itemKey,
  ) ?? null

/** The conversation a new message on this subject goes to, or null when it starts one. */
function existingOf(prKey: string, subject: QuestionSubject): Conversation | null {
  if (subject.kind === 'thread') return conversationOfThread(subject.threadKey)
  if (subject.kind === 'finding') return followUpOf(prKey, subject.findingKey)
  if (subject.kind === 'item') return chatOf(prKey, subject.itemKey)
  if (subject.kind === 'part') return conversationOfPart(subject.reviewId, subject.partId)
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

/** The current PR's questions, most recent activity first. */
const prQuestions = computed(() => {
  const prKey = useWorkspace().currentPr.value?.key
  return newestFirst(
    conversations.value.filter(conversation => conversation.prKey === prKey && isQuestion(conversation)),
  )
})

/** The current PR's question Agent › Questions shows. */
const selectedQuestion = computed(() => prQuestions.value.find(c => c.id === selectedId.value) ?? null)

/** The question a panel shows, or null before a thread's first message. */
function panelConversation(open: AgentPanel): Conversation | null {
  return open.kind === 'thread' ? conversationOfThread(open.threadKey) : find(open.conversationId)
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

/**
 * From the store, where a run is saved before it starts: importing `useActionRuns` would be a cycle, as its
 * notifications open questions.
 */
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

async function startRun(conversation: Conversation, turn: Turn) {
  // Known before anything is awaited, as the report can be deleted meanwhile.
  const report = reportAskedAbout(conversation)
  const reporter = agents.value.find(({ id }) => id === report?.agent?.id)
  const agent = reporter ?? defaultAgent(agents.value, defaultAgentId.value)
  if (!agent) throw new Error(NO_AGENT)
  const pr = useWorkspace().snapshots.value.get(conversation.prKey)?.pr
  if (!pr) throw new Error('That PR isn’t stored any more.')

  const origin = report && sessionOfReport(report)
  // A chat about an item stays where its session is. Any other question goes where the PR is.
  const session = conversation.subject.kind === 'item' ? usableSession(conversation, turn.id, agent, origin) : null
  const launchOf = async (setup: RunSetup): Promise<AgentLaunch> => {
    const here = { folder: setup.worktree, newSessionId: crypto.randomUUID() }
    const plan = planRun(conversation, turn.id, agent, here, origin)
    // Run twice at once, a session fails or splits in two, depending on the agent. Forking one that's open is fine.
    if (plan.kind === 'continue' && (await isOpenInTerminal(plan.sessionId))) throw new Error(SESSION_OPEN)

    const run = {
      agentId: agent.id,
      runId: setup.runId,
      sessionId: plan.sessionId,
      worktree: setup.worktree,
      base: setup.base,
      head: setup.head,
    }

    return {
      command: plan.command,
      sessionId: plan.sessionId,
      prompt: await promptFor(conversation, turn.question, plan, setup),
      files: {},
      env: plan.kind === 'fork' ? forkEnv(plan.forkedFrom) : {},
      tools: [ANSWER_TOOL, ...READING_TOOLS],
      answers: {
        onCall: async call => answerReading(pr.key, call) ?? (await answerCall(conversation.id, turn.id, call)),
        onSession: async sessionId => {
          await changeTurn(conversation.id, turn.id, running => reportSession(running, sessionId))
        },
      },
      onStart: () => markStarted(conversation.id, turn.id, { ...run, at: nowIso() }),
      onEnd: end =>
        void finishTurn(conversation.id, turn.id, end).catch((e: unknown) =>
          console.error('Couldn’t save how an answer ended', e),
        ),
    }
  }

  await runs.startRun(pr, launchOf, session?.folder)
}

/** Starts the turn unless it was stopped or deleted while its run was being prepared. */
function markStarted(conversationId: string, turnId: string, run: TurnRun): boolean {
  if (turnOf(conversationId, turnId)?.status !== 'queued') return false

  changeTurn(conversationId, turnId, queued => startTurn(queued, run)).catch((e: unknown) =>
    console.error('Couldn’t save a started question', e),
  )
  return true
}

/** The prompt, once the run folder it names exists. A continued session already has the rules. */
async function promptFor(
  { subject, prKey }: Conversation,
  question: string,
  plan: RunPlan,
  setup: RunSetup,
): Promise<(runDir: string) => string> {
  const { pr, base, head, own } = setup
  if (plan.kind === 'continue') return runDir => followUpPrompt({ question, base, head, runDir })

  const about = subjectText(subject, await contextOf(prKey, subject, setup))

  return runDir =>
    questionPrompt({
      pr,
      description: setup.description,
      base,
      head,
      own,
      runDir,
      subject: about,
      question,
      earlier: plan.earlier,
      forked: plan.kind === 'fork',
      review: useAgentReviews().reviewContextOf(prKey),
    })
}

async function contextOf(prKey: string, subject: QuestionSubject, setup: RunSetup): Promise<SubjectContext> {
  const nothing: SubjectContext = { thread: null, lines: null, finding: null, part: null, item: null }

  switch (subject.kind) {
    case 'thread':
      return { ...nothing, thread: useWorkspace().findThread(subject.threadKey) }
    case 'lines':
      return { ...nothing, lines: await linesOf(subject.anchor, setup) }
    case 'finding':
      return { ...nothing, finding: findingTextOf(prKey, subject.findingKey, setup) }
    case 'part':
      return { ...nothing, part: partTextOf(subject, setup) }
    case 'item':
      return { ...nothing, item: await itemTextOf(prKey, subject.itemKey, setup) }
  }
}

/** The item as the prompt gives it, with its code as its agent read it, which the folder may not hold any more. */
async function itemTextOf(prKey: string, itemKey: string, { pr }: RunSetup): Promise<string | null> {
  const { itemOf, textForAgent } = useReports()
  const item = itemOf(prKey, itemKey)
  return item && textForAgent(item, pr)
}

/** The finding as the prompt gives it, with no code: the agent has the checkout to read. Null once it's gone. */
function findingTextOf(prKey: string, findingKey: string, { pr }: RunSetup): string | null {
  const finding = useAgentFindings().findingOf(prKey, findingKey)
  return finding && findingForAgent(finding, pr, () => null)
}

/** The part as the prompt gives it, from the review whose map it's in. Null once either is gone. */
function partTextOf({ reviewId, partId }: { reviewId: string; partId: string }, { pr }: RunSetup): string | null {
  const review = allReviews.value.find(({ id }) => id === reviewId)
  const part = review?.parts.find(({ id }) => id === partId)
  return review && part ? partForAgent(part, review, pr) : null
}

async function linesOf({ path, place }: NewCommentAnchor, setup: RunSetup): Promise<string | null> {
  if (place.subject !== 'lines') return null

  const text = await runs.fileAt(setup, path, place.side === 'old' ? 'base' : 'head')
  if (text === null) return null

  return text
    .split('\n')
    .slice(place.start - 1, place.end)
    .join('\n')
}

/** Keeps the answer as the agent gave it: only the call's shape is checked. */
async function answerCall(conversationId: string, turnId: string, call: ToolCall): Promise<ToolReply> {
  if (call.tool !== ANSWER_TOOL.name) return unknownTool(call)

  const parsed = parseAnswer(call.arguments)
  if (!parsed.ok) return refused(parsed.error)

  await changeTurn(conversationId, turnId, running => answerTurn(running, { ...parsed.answer, at: nowIso() }))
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

/** "a.ts:3", a part's or an item's title, or the PR's title for a thread not on code. */
function placeOf({ subject, prKey }: Conversation): string {
  const { findThread, snapshots } = useWorkspace()
  if (subject.kind === 'part') return subject.title
  if (subject.kind === 'finding') {
    const finding = useAgentFindings().findingOf(prKey, subject.findingKey)
    if (finding) return findingPlace(finding)
  }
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
  if (turn?.status === 'running' && turn.runId) await runs.stopRun(turn.runId)
}

async function remove(conversationId: string) {
  const conversation = find(conversationId)
  if (!conversation) return

  // Out of the list before its run stops, so the run's end can't save it again.
  conversations.value = conversations.value.filter(c => c.id !== conversationId)
  if (selectedId.value === conversationId) selectedId.value = null
  const running = conversation.turns.find(turn => turn.status === 'running')
  if (running?.runId) await runs.stopRun(running.runId)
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

const unreadCount = (prKey: string) =>
  conversations.value.filter(
    conversation => conversation.prKey === prKey && isQuestion(conversation) && isUnread(conversation),
  ).length

function step(direction: 1 | -1) {
  const next = stepItem(
    { items: prQuestions.value, keyOf: conversation => conversation.id, currentKey: selectedId.value, lastIndex: 0 },
    direction,
  )
  if (next) selectedId.value = next.id
}

/** From a notification or a panel: Agent › Questions on its PR, with it selected. A follow-up opens its finding. */
export function openQuestion(conversationId: string) {
  const conversation = find(conversationId)
  if (!conversation) return
  if (conversation.subject.kind === 'finding') {
    openFinding(conversation.prKey, conversation.subject.findingKey)
    return
  }

  const { openPr, prTab } = useWorkspace()
  openPr(conversation.prKey)
  prTab.value = 'agent'
  void setAgentSegment('questions')
  selectedId.value = conversationId
}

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
    runs.stopRun(runId).catch((e: unknown) => console.error('Couldn’t stop an agent run', e))
  }

  // A PR's questions open with its newest one, and so does deleting the one shown.
  watch(
    [prQuestions, selectedId],
    ([list, selected]) => {
      if (!list.some(conversation => conversation.id === selected)) selectedId.value = list[0]?.id ?? null
    },
    { immediate: true },
  )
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

    await useDrafts().appendToReply(view, answerForGitHub(answer))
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
    await useDrafts().startNewComment(pr, path, place, answerForGitHub(answer))
    toast.add({ title: `Started a comment on ${subjectPlace(subject, null)}` })
  }

  return {
    conversations: shallowReadonly(conversations),
    prQuestions,
    selectedId,
    selectedQuestion,
    panel: shallowReadonly(panel),
    panelConversation,
    conversationOfThread,
    followUpOf,
    chatOf,
    conversationOfPart,
    blocker,
    ask,
    askAgain,
    tryAgain,
    stop,
    remove,
    openPanel,
    closePanel,
    unreadCount,
    step,
    useInReply,
    useInComment,
    terminalSession,
    isWorkingIn,
  }
}
