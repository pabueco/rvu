import type { Agent } from '@core/agents/agent'
import { sectionOf, type Finding } from '@core/agents/findings'
import { generatedPaths } from '@core/agents/partChecks'
import { MAP_DONE_TOOL, REPORT_PART_TOOL } from '@core/agents/parts'
import {
  endReview,
  interruptReview,
  isReviewUnread,
  latestVerdict,
  newestReview,
  newReview,
  reviewContext,
  reviewNotification,
  verdictReply,
  type Review,
  type ReviewContext,
} from '@core/agents/review'
import { reviewPrompt } from '@core/agents/reviewPrompt'
import { CHECK_THREAD_TOOL, FINISH_REVIEW_TOOL, MARK_ADDRESSED_TOOL, reportFindingTool } from '@core/agents/reviewTools'
import { reviewAgent, reviewScope, type ReviewType } from '@core/agents/reviewType'
import { findingsFile } from '@core/agents/runFolder'
import { subjectLabel } from '@core/agents/subject'
import type { TerminalSession } from '@core/agents/variables'
import type { PullRequest } from '@core/domain/types'
import { nowIso } from '~/lib/time'
import { reviewCall, type ReviewRun } from './reviewCalls'
import { useAgentFindings } from './useAgentFindings'
import { needsCheckout, useAgentRuns, type AgentLaunch, type RunSetup } from './useAgentRuns'
import { useDrafts } from './useDrafts'
import { notify } from './useNotifications'
import { usePreferences } from './usePreferences'
import { useSessionActions } from './useSessionActions'
import { useWindowFocus } from './useWindowFocus'
import { useWorkspace } from './useWorkspace'
import { services, whenReady } from './workspace/services'

/** Why Run review can't be used, and what fixes it. */
export type ReviewBlocker = { message: string; fix: 'checkout' | 'agents' }

/** A review whose run is being prepared: its record is made once its process starts. */
interface Starting {
  typeName: string
}

const NO_REVIEW_TYPES = 'Add a review type in Settings › Agents to run reviews'

const { agents, reviewTypes, checkouts, notificationSettings, agentSegment, setAgentSegment } = usePreferences()
const runs = useAgentRuns()
const findings = useAgentFindings()
// Shared and cheap to start, and `isWatched` below needs it before any caller exists.
const windowFocused = useWindowFocus()

const reviews = shallowRef<Review[]>([])
/** Read-only, for what lists reviews outside their PR and is built once for the app: the Actions folder and row. */
export const allReviews = shallowReadonly(reviews)
/** By PR. A new map on each change, so what reads it follows. */
const starting = shallowRef(new Map<string, Starting>())

function setStarting(prKey: string, entry: Starting | null) {
  const next = new Map(starting.value)
  if (entry) next.set(prKey, entry)
  else next.delete(prKey)
  starting.value = next
}

const find = (id: string) => reviews.value.find(review => review.id === id) ?? null

const reviewsOf = (prKey: string) => reviews.value.filter(review => review.prKey === prKey)

async function save(review: Review) {
  const known = reviews.value.some(other => other.id === review.id)
  reviews.value = known
    ? reviews.value.map(other => (other.id === review.id ? review : other))
    : [...reviews.value, review]
  await services().store.saveReview(review)
}

/** Changes the review as it is now, which its run may have changed since it was read. Null once it's gone. */
async function change(id: string, edit: (review: Review) => Review): Promise<Review | null> {
  const review = find(id)
  if (!review) return null

  const changed = edit(review)
  await save(changed)
  return changed
}

const latestReview = (prKey: string) => newestReview(reviewsOf(prKey))

/** The PR's reviews that looked for findings: a map-only one looked at no lines for them. */
const findingsReviewsOf = (prKey: string) => reviewsOf(prKey).filter(review => review.scope !== 'map')

/** The review going on the PR: running, or still being prepared, when it has no record yet. */
function reviewing(prKey: string): { typeName: string; review: Review | null } | null {
  const running = reviewsOf(prKey).find(review => review.status === 'running')
  if (running) return { typeName: running.typeName, review: running }

  const preparing = starting.value.get(prKey)
  return preparing ? { ...preparing, review: null } : null
}

function blocker(pr: PullRequest): ReviewBlocker | null {
  if (!checkouts.value[pr.repo]) return { message: needsCheckout(pr.repo), fix: 'checkout' }
  if (reviewTypes.value.length === 0) return { message: NO_REVIEW_TYPES, fix: 'agents' }
  return null
}

/** Throws an Error whose message is for the user. Starts nothing while a review is going on the PR. */
async function runReview(pr: PullRequest, typeId: string) {
  const type = reviewTypes.value.find(candidate => candidate.id === typeId)
  if (!type) throw new Error('That review type isn’t there any more.')
  const agent = reviewAgent(type, agents.value)
  if (!agent) throw new Error(`${type.name}’s agent is gone. Pick one in Settings › Agents.`)
  if (reviewing(pr.key)) return

  const reviewId = crypto.randomUUID()
  setStarting(pr.key, { typeName: type.name })
  try {
    await runs.startRun(pr, setup => launchOf(reviewId, type, agent, setup))
  } catch (e) {
    // Its record may have been made just before its process failed to start. The start error is the one to show.
    await change(reviewId, review => endReview(review, { exitCode: null, stopped: false }, nowIso())).catch(
      (saveError: unknown) => console.error('Couldn’t save a review that failed to start', saveError),
    )
    throw e
  } finally {
    if (!find(reviewId)) setStarting(pr.key, null)
  }
}

function launchOf(reviewId: string, type: ReviewType, agent: Agent, setup: RunSetup): AgentLaunch {
  const { pr, base, head, own } = setup
  const scope = reviewScope(type)
  const maps = scope !== 'findings'
  const finds = scope !== 'map'
  // A map-only review looks for no findings, so what earlier reviews found is nothing to it.
  const earlier = finds ? findings.findingsOf(pr.key).filter(finding => sectionOf(finding) !== 'addressed') : []
  const since = finds ? sinceLastReview(setup) : null
  const run: ReviewRun = { reviewId, type, scope, setup }
  // A review is a new conversation, so it never continues a session.
  const sessionId = crypto.randomUUID()

  const files = earlier.length > 0 ? findingsFile(earlier) : {}
  const tools = [
    ...(maps ? [REPORT_PART_TOOL, MAP_DONE_TOOL] : []),
    ...(finds ? [reportFindingTool(type.kinds)] : []),
    ...(earlier.length > 0 ? [MARK_ADDRESSED_TOOL] : []),
    ...(finds && type.checkBotComments ? [CHECK_THREAD_TOOL] : []),
    FINISH_REVIEW_TOOL,
  ]

  return {
    command: agent.startCommand,
    sessionId,
    prompt: runDir =>
      reviewPrompt({
        pr,
        base,
        head,
        own,
        runDir,
        type,
        earlier: earlier.length > 0,
        since,
        generated: generatedPaths(setup.files),
        description: setup.description,
      }),
    files,
    tools,
    onStart: () => {
      recordStart(run, agent, sessionId)
      return true
    },
    onCall: call => reviewCall(run, call, { find, change }),
    onSession: async reported => {
      await change(reviewId, review => ({ ...review, sessionId: reported }))
    },
    onEnd: end =>
      void endRun(reviewId, end).catch((e: unknown) => console.error('Couldn’t save how a review ended', e)),
  }
}

/**
 * The head the last review read, when this one reads another. After a rebase it's no ancestor, but
 * `git diff` from it still shows what changed. The last review is the last that looked for findings:
 * a map-only one looked at no lines for them.
 */
function sinceLastReview({ pr, head }: RunSetup): string | null {
  const last = newestReview(findingsReviewsOf(pr.key))
  return last && last.head !== head ? last.head : null
}

/** Makes the review's record as its process starts. */
function recordStart({ reviewId, type, scope, setup }: ReviewRun, agent: Agent, sessionId: string) {
  const review = newReview({
    id: reviewId,
    prKey: setup.pr.key,
    typeId: type.id,
    typeName: type.name,
    scope,
    agentId: agent.id,
    runId: setup.runId,
    sessionId,
    worktree: setup.worktree,
    own: setup.own,
    base: setup.base,
    head: setup.head,
    startedAt: nowIso(),
  })
  save(review).catch((e: unknown) => console.error('Couldn’t save a started review', e))
  setStarting(setup.pr.key, null)
}

/** In front of the viewer, so its news is no news to them: Agent › Breakdown or Findings on its PR, in a focused window. */
function isWatched(prKey: string): boolean {
  const { currentPr, prTab } = useWorkspace()
  return (
    windowFocused.value &&
    currentPr.value?.key === prKey &&
    prTab.value === 'agent' &&
    agentSegment.value !== 'questions'
  )
}

/** Ended reviews the viewer is looking at, which are read at once. */
const watchedUnread = computed(() => reviews.value.filter(review => isReviewUnread(review) && isWatched(review.prKey)))

async function endRun(reviewId: string, end: { exitCode: number | null; stopped: boolean }) {
  const review = await change(reviewId, running => endReview(running, end, nowIso()))
  if (!review || isWatched(review.prKey)) return

  const pr = useWorkspace().snapshots.value.get(review.prKey)?.pr
  if (!pr) return

  const toCheck = findings.toCheckCount(review.prKey)
  const notification = reviewNotification(review, toCheck, pr, notificationSettings.value.runs)
  if (notification) notify(notification)
}

/** Starts a new review of the same type, which gets what this one reported as earlier findings. */
async function tryAgain(reviewId: string) {
  const review = find(reviewId)
  if (!review) return

  const pr = useWorkspace().snapshots.value.get(review.prKey)?.pr
  if (!pr) throw new Error('That PR isn’t stored any more.')
  await runReview(pr, review.typeId)
}

/** Stops the review's process. One still being prepared has none yet, and starts. */
async function stopReview(prKey: string) {
  const running = reviewing(prKey)?.review
  if (running) await runs.stopRun(running.runId)
}

/** The review's session to continue in a terminal, or null when its agent can't continue one. */
function terminalSession(reviewId: string): TerminalSession | null {
  const review = find(reviewId)
  const resumeCommand = agents.value.find(agent => agent.id === review?.agentId)?.terminalContinueCommand
  return review && resumeCommand ? { worktree: review.worktree, resumeCommand, sessionId: review.sessionId } : null
}

/** Agrees, and continues the review's session through the terminal command, or copies its command. */
async function continueInTerminal(finding: Finding) {
  const session = terminalSession(finding.found.reviewId)
  if (!session || !(await useSessionActions().continueSession(session))) return

  await findings.agreeWith(finding, null)
}

const verdictOn = (prKey: string, threadKey: string) =>
  latestVerdict(reviewsOf(prKey), findings.findingsOf(prKey), threadKey)

const reviewContextOf = (prKey: string): ReviewContext | null =>
  reviewContext(reviewsOf(prKey), findings.findingsOf(prKey))

/**
 * From a notification or the Actions folder: Agent › Breakdown on the PR for a map-only review, else Findings.
 * By the review it's about, not the PR's latest, which may have started since.
 */
export function openReview(prKey: string, reviewId: string) {
  const { openPr, prTab } = useWorkspace()
  openPr(prKey)
  prTab.value = 'agent'
  void setAgentSegment(find(reviewId)?.scope === 'map' ? 'breakdown' : 'findings')
}

/** Puts these in place of the reviews in memory, without storing them, and with none starting. For stories. */
export function setReviews(seeded: Review[]) {
  reviews.value = seeded
  starting.value = new Map()
}

/** Settles what the last page left running: nothing outlives the page that started it. */
async function load() {
  const { store } = services()
  const stored = await store.listReviews()
  const at = nowIso()
  reviews.value = stored.map(review => interruptReview(review, at))

  const running = stored.filter(review => review.status === 'running')
  for (const review of running) await store.saveReview(interruptReview(review, at))
  // Not awaited: each process gets a few seconds to stop, which would hold up every later feature's start.
  for (const review of running) {
    runs.stopRun(review.runId).catch((e: unknown) => console.error('Couldn’t stop an agent run', e))
  }

  // Coming into view is reading it.
  watch(watchedUnread, seen => {
    for (const review of seen) void change(review.id, unread => ({ ...unread, readAt: nowIso() }))
  })
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(load)
}

/** Reviews of PRs: running them, what their agents report, and where they show. */
export function useAgentReviews() {
  init()
  const toast = useToast()

  /** Puts the verdict's reason and places into the thread's reply, as an answer's Use in a reply does. */
  async function useVerdictInReply(prKey: string, threadKey: string) {
    const latest = verdictOn(prKey, threadKey)
    if (!latest) return

    const view = useWorkspace().findThread(threadKey)
    if (!view) throw new Error('That thread isn’t there any more.')

    await useDrafts().appendToReply(view, verdictReply(latest.verdict))
    // Said either way: the box that took it can be out of sight.
    toast.add({ title: `Added to your reply in ${subjectLabel({ kind: 'thread', threadKey }, view)}` })
  }

  return {
    reviews: allReviews,
    latestReview,
    findingsReviewsOf,
    reviewing,
    blocker,
    runReview,
    stopReview,
    tryAgain,
    terminalSession,
    continueInTerminal,
    verdictOn,
    useVerdictInReply,
    reviewContextOf,
    openReview,
  }
}
