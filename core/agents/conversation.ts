import type { AgentSelection } from '../domain/agentSelection'
import type { NotificationContent, NotificationSettings } from '../domain/notifications'
import { previewOf } from '../domain/preview'
import type { NewCommentAnchor } from '../domain/types'
import type { Agent } from './agent'
import type { CodeLines, Reference } from './references'

export type QuestionSubject =
  | { kind: 'thread'; threadKey: string }
  | { kind: 'lines'; anchor: NewCommentAnchor }
  /** An item of a report. */
  | { kind: 'item'; itemKey: string }

/**
 * The code a question about lines shows: the lines as they are at the commit they were picked on, the anchor's head,
 * or for the old side the merge base its runs read, as Files diffs from. Before any run, the PR's base. Null for a
 * question about a whole file.
 */
export function askedCode(
  { path, place, commit }: NewCommentAnchor,
  turns: readonly Turn[],
  prBase: string,
): { lines: CodeLines; base: string; head: string } | null {
  if (place.subject !== 'lines') return null

  const base = turns.find(turn => turn.base)?.base ?? prBase
  const at = place.side === 'old' ? 'base' : 'head'

  return { lines: { path, at, start: place.start, end: place.end }, base, head: commit }
}

/**
 * Where an answer can go on GitHub: a thread's into its reply, an answer about lines into a comment on them.
 * An item has its own way to comment, so answers about it offer none.
 */
export function answerUse(subject: QuestionSubject): 'reply' | 'comment' | null {
  switch (subject.kind) {
    case 'thread':
      return 'reply'
    case 'lines':
      return 'comment'
    case 'item':
      return null
  }
}

export type TurnStatus = 'queued' | 'running' | 'answered' | 'failed' | 'stopped' | 'interrupted'

export interface Answer {
  text: string
  references: Reference[]
  at: string
}

export interface Turn {
  id: string
  question: string
  askedAt: string
  status: TurnStatus
  /** Set when it starts. */
  agentId: string | null
  runId: string | null
  sessionId: string | null
  worktree: string | null
  /** The run's merge base and head, which its references to lines are read at. */
  base: string | null
  head: string | null
  startedAt: string | null
  answer: Answer | null
  /** For a run that exited without answering. */
  exitCode: number | null
  /** For a run that couldn't start. */
  error: string | null
}

export interface Conversation {
  id: string
  prKey: string
  subject: QuestionSubject
  createdAt: string
  readAt: string | null
  turns: Turn[]
}

/** An answer saved before references: its regions are lines, each with the turn's own commit. */
type LegacyAnswer = Omit<Answer, 'references'> & { regions: CodeLines[] }

type StoredTurn = Omit<Turn, 'answer'> & { answer: Answer | LegacyAnswer | null }

function storedAnswer(answer: Answer | LegacyAnswer): Answer {
  if ('references' in answer) return answer

  const references = answer.regions.map(({ path, at, start, end }) => ({
    kind: 'lines' as const,
    path,
    at,
    start,
    end,
  }))
  return { text: answer.text, references, at: answer.at }
}

/** A conversation as saved by any version. */
export function storedConversation(stored: unknown): Conversation {
  const conversation = stored as Omit<Conversation, 'turns'> & { turns: StoredTurn[] }
  const turns = conversation.turns.map(turn => ({ ...turn, answer: turn.answer && storedAnswer(turn.answer) }))

  return { ...conversation, turns }
}

export function newConversation(id: string, prKey: string, subject: QuestionSubject, firstTurn: Turn): Conversation {
  return { id, prKey, subject, createdAt: firstTurn.askedAt, readAt: null, turns: [firstTurn] }
}

export function newTurn(id: string, question: string, now: string): Turn {
  return {
    id,
    question,
    askedAt: now,
    status: 'queued',
    agentId: null,
    runId: null,
    sessionId: null,
    worktree: null,
    base: null,
    head: null,
    startedAt: null,
    answer: null,
    exitCode: null,
    error: null,
  }
}

export const withTurn = (conversation: Conversation, turn: Turn): Conversation => ({
  ...conversation,
  turns: [...conversation.turns, turn],
})

export const updateTurn = (conversation: Conversation, turnId: string, change: (turn: Turn) => Turn): Conversation => ({
  ...conversation,
  turns: conversation.turns.map(turn => (turn.id === turnId ? change(turn) : turn)),
})

/** The next queued turn, when none is running. */
export function nextToRun(conversation: Conversation): Turn | null {
  if (conversation.turns.some(turn => turn.status === 'running')) return null
  return conversation.turns.find(turn => turn.status === 'queued') ?? null
}

type EarlierMessages = { question: string; answer: string }[]

export type RunPlan =
  | { kind: 'continue'; command: string; sessionId: string }
  | { kind: 'start'; command: string; sessionId: string; earlier: EarlierMessages }
  | { kind: 'fork'; command: string; sessionId: string; forkedFrom: string; earlier: EarlierMessages }

/** The session that made a report, which a chat about one of its items forks. */
export interface SessionOrigin {
  agentId: string
  sessionId: string
  folder: string
}

/** A session a message can go to, and the folder it has to run in for that. */
interface UsableSession {
  kind: 'continue' | 'fork'
  command: string
  sessionId: string
  folder: string
}

const turnsBefore = ({ turns }: Conversation, turnId: string): Turn[] =>
  turns.slice(
    0,
    turns.findIndex(turn => turn.id === turnId),
  )

/**
 * The session of the last answer, when the same agent gave it and can continue it. A message that failed since may work
 * the next time, but after a second one the agent may not have that session any more. Messages that never ran don't
 * count, as no session knows of them. For the first message that runs, the one the conversation comes from, to fork. A
 * later one never forks, as the first may have failed because that session is gone.
 */
export function usableSession(
  conversation: Conversation,
  turnId: string,
  agent: Agent,
  origin: SessionOrigin | null,
): UsableSession | null {
  const ran = turnsBefore(conversation, turnId).filter(turn => turn.runId !== null)

  if (ran.length === 0) {
    if (!agent.forkCommand || origin?.agentId !== agent.id) return null
    return { kind: 'fork', command: agent.forkCommand, sessionId: origin.sessionId, folder: origin.folder }
  }

  const answered = ran.findLastIndex(({ status }) => status === 'answered')
  const failures = ran.slice(answered + 1).filter(({ status }) => status === 'failed').length
  const last = ran[answered]
  if (!last || failures > 1 || !agent.continueCommand || last.agentId !== agent.id) return null

  const { sessionId, worktree } = last
  return sessionId && worktree
    ? { kind: 'continue', command: agent.continueCommand, sessionId, folder: worktree }
    : null
}

/**
 * Continues or forks the `usableSession` if the run works in its folder. Otherwise starts a new one, which is told the
 * conversation so far. A session from another folder would keep that folder's rules: rvu's worktree allows what the
 * developer's own folder doesn't.
 */
export function planRun(
  conversation: Conversation,
  turnId: string,
  agent: Agent,
  run: { folder: string; newSessionId: string },
  /** The session that made the item's report, for a chat about one. */
  origin: SessionOrigin | null,
): RunPlan {
  const session = usableSession(conversation, turnId, agent, origin)
  const usable = session?.folder === run.folder ? session : null

  if (usable?.kind === 'continue') return { kind: 'continue', command: usable.command, sessionId: usable.sessionId }

  const earlier = turnsBefore(conversation, turnId).flatMap(turn =>
    turn.answer ? [{ question: turn.question, answer: turn.answer.text }] : [],
  )
  const sessionId = run.newSessionId

  if (usable) return { kind: 'fork', command: usable.command, sessionId, forkedFrom: usable.sessionId, earlier }
  return { kind: 'start', command: agent.startCommand, sessionId, earlier }
}

export interface TurnRun {
  agentId: string
  runId: string
  sessionId: string
  worktree: string
  base: string
  head: string
  at: string
}

export const startTurn = (turn: Turn, run: TurnRun): Turn => ({
  ...turn,
  status: 'running',
  agentId: run.agentId,
  runId: run.runId,
  sessionId: run.sessionId,
  worktree: run.worktree,
  base: run.base,
  head: run.head,
  startedAt: run.at,
})

/** Keeps the status: the run is still going until it ends. */
export const answerTurn = (turn: Turn, answer: Answer): Turn => ({ ...turn, answer })

/** The session the agent reported, in place of the one rvu chose. */
export const reportSession = (turn: Turn, sessionId: string): Turn => ({ ...turn, sessionId })

export function endTurn(turn: Turn, end: { exitCode: number | null; stopped: boolean }): Turn {
  if (turn.answer) return { ...turn, status: 'answered', exitCode: end.exitCode }
  if (end.stopped) return { ...turn, status: 'stopped', exitCode: end.exitCode }

  return { ...turn, status: 'failed', exitCode: end.exitCode }
}

/** For a run that couldn't start. */
export const failTurn = (turn: Turn, error: string): Turn => ({ ...turn, status: 'failed', error })

const RETRYABLE: readonly TurnStatus[] = ['failed', 'stopped', 'interrupted']

/**
 * A message that ended without its answer goes back to queued, with nothing of the failed run kept, so its
 * session is never reused. Any other stays as it is.
 */
export const retryTurn = (turn: Turn): Turn =>
  RETRYABLE.includes(turn.status) ? newTurn(turn.id, turn.question, turn.askedAt) : turn

/** After a load: running and queued turns become answered (if they have an answer) or interrupted. */
export function interruptTurns(conversation: Conversation): Conversation {
  const settle = (turn: Turn): Turn => {
    if (turn.status !== 'running' && turn.status !== 'queued') return turn
    return { ...turn, status: turn.answer ? 'answered' : 'interrupted' }
  }

  return { ...conversation, turns: conversation.turns.map(settle) }
}

export function lastAnswer(conversation: Conversation): Answer | null {
  return conversation.turns.findLast(turn => turn.answer)?.answer ?? null
}

/** The newest answered turn's session and agent, for Copy session command. */
export function latestSession(
  conversation: Conversation,
): { sessionId: string; agentId: string; worktree: string } | null {
  const turn = conversation.turns.findLast(({ status }) => status === 'answered')
  if (!turn?.sessionId || !turn.agentId || !turn.worktree) return null

  return { sessionId: turn.sessionId, agentId: turn.agentId, worktree: turn.worktree }
}

export function lastActivity(conversation: Conversation): string {
  const times = conversation.turns.flatMap(turn => (turn.answer ? [turn.askedAt, turn.answer.at] : [turn.askedAt]))

  return times.reduce((newest, time) => (time > newest ? time : newest), conversation.createdAt)
}

export function isUnread(conversation: Conversation): boolean {
  const answer = lastAnswer(conversation)
  if (!answer) return false

  return conversation.readAt === null || answer.at > conversation.readAt
}

/** Where the Agent tab shows it: a chat with its item, any other on its own. */
const entryOf = ({ id, subject }: Conversation): AgentSelection =>
  subject.kind === 'item' ? { kind: 'item', key: subject.itemKey } : { kind: 'question', id }

/** Only an answer or a run that ended without one is news. Stopping and interrupting are the viewer's own doing. */
export function questionNotification(
  conversation: Conversation,
  turn: Turn,
  place: string,
  setting: NotificationSettings['runs'],
): NotificationContent | null {
  const target = { kind: 'agent', prKey: conversation.prKey, entry: entryOf(conversation) } as const

  if (turn.status === 'answered' && setting === 'always') {
    return { title: `Agent answered · ${place}`, body: previewOf(turn.answer?.text), target }
  }
  if (turn.status === 'failed' && setting !== 'never') {
    return { title: `The agent stopped without answering · ${place}`, body: previewOf(turn.question), target }
  }

  return null
}
