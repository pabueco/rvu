import type { Agent } from '@core/agents/agent'
import { numberedDiff } from '@core/agents/diff'
import {
  applyUpdate,
  candidatesAt,
  carryRegions,
  linkedThread,
  matchEarlier,
  newFinding,
  nextKey,
  reportedAgain,
  sectionOf,
  type Finding,
  type ReviewPoint,
} from '@core/agents/findings'
import { reportedSession, toolReply, type ToolCall, type ToolReply } from '@core/agents/mcp'
import { checkPart, generatedPaths, mapDoneReply, uncoveredLines } from '@core/agents/partChecks'
import { MAP_DONE_TOOL, parsePart, REPORT_PART_TOOL, type Part, type PartInput } from '@core/agents/parts'
import { checkRegions, type Region, type RegionInput } from '@core/agents/regions'
import {
  endReview,
  interruptReview,
  isReviewUnread,
  judgedThreads,
  latestVerdict,
  newestReview,
  newReview,
  reviewContext,
  reviewNotification,
  verdictReply,
  withFinish,
  withMapped,
  withPart,
  withVerdict,
  type Review,
  type ReviewContext,
  type ThreadVerdict,
} from '@core/agents/review'
import { reviewPrompt } from '@core/agents/reviewPrompt'
import {
  CHECK_THREAD_TOOL,
  checkFindingRegions,
  checkUpdate,
  checkVerdictThread,
  FINISH_REVIEW_TOOL,
  parseFinding,
  parseFinish,
  parseUpdate,
  parseVerdict,
  reportFindingTool,
  UPDATE_FINDING_TOOL,
  type FindingInput,
} from '@core/agents/reviewTools'
import { reviewAgent, reviewScope, type ReviewScope, type ReviewType } from '@core/agents/reviewType'
import { findingsFile, verdictsFile } from '@core/agents/runFolder'
import { subjectLabel } from '@core/agents/subject'
import { fillSession, sessionCommand } from '@core/agents/variables'
import type { LineRegion } from '@core/domain/changeUnderThread'
import type { PullRequest } from '@core/domain/types'
import { nowIso } from '~/lib/time'
import { herdrOpenTab } from '~/platform/agents'
import { useAgentFindings } from './useAgentFindings'
import { needsCheckout, useAgentRuns, type AgentLaunch, type RunSetup } from './useAgentRuns'
import { useCopy } from './useCopy'
import { useDrafts } from './useDrafts'
import { notify } from './useNotifications'
import { usePreferences } from './usePreferences'
import { useWindowFocus } from './useWindowFocus'
import { useWorkspace } from './useWorkspace'
import { historyOf } from './workspace/history'
import { services, whenReady } from './workspace/services'

/** Why Run review can't be used, and what fixes it. */
export type ReviewBlocker = { message: string; fix: 'checkout' | 'agents' }

/** A review whose run is being prepared: its record is made once its process starts. */
interface Starting {
  typeName: string
  since: string
  stopped: boolean
}

/** What a running review's tool calls need: which review, of which type, read at which commits. */
interface ReviewRun {
  reviewId: string
  type: ReviewType
  scope: ReviewScope
  setup: RunSetup
  /** The earlier findings' regions, carried to the run's head, by key. */
  carried: ReadonlyMap<string, (LineRegion | null)[]>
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

const threadsOf = (prKey: string) => useWorkspace().threads.value.filter(view => view.pr.key === prKey)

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

/** The review going on the PR: running, or still being prepared, when `stopped` says Stop was pressed. */
function reviewing(prKey: string): { typeName: string; since: string; review: Review | null; stopped: boolean } | null {
  const running = reviewsOf(prKey).find(review => review.status === 'running')
  if (running) return { typeName: running.typeName, since: running.startedAt, review: running, stopped: false }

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
  setStarting(pr.key, { typeName: type.name, since: nowIso(), stopped: false })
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

async function launchOf(reviewId: string, type: ReviewType, agent: Agent, setup: RunSetup): Promise<AgentLaunch> {
  const { pr, base, head, own } = setup
  const scope = reviewScope(type)
  const maps = scope !== 'findings'
  const finds = scope !== 'map'
  // A map-only review looks for no findings, so what earlier reviews found is nothing to it.
  const earlier = finds ? findings.findingsOf(pr.key).filter(finding => sectionOf(finding) !== 'addressed') : []
  const carried = finds ? await carryEarlier(earlier, setup) : new Map<string, (LineRegion | null)[]>()
  const since = finds ? await sinceLastReview(setup) : NO_SINCE
  const judged = finds && type.checkBotComments ? judgedThreads(reviewsOf(pr.key), threadsOf(pr.key)) : []
  const run: ReviewRun = { reviewId, type, scope, setup, carried }
  // A review is a new conversation, so it never continues a session.
  const sessionId = crypto.randomUUID()

  const earlierNow = earlier.map(finding => ({ finding, now: carried.get(finding.key) ?? [] }))
  const files = {
    ...(earlier.length > 0 ? findingsFile(earlierNow) : {}),
    ...(since.head !== null ? { 'since.txt': since.text } : {}),
    ...(judged.length > 0 ? verdictsFile(judged) : {}),
  }
  const tools = [
    ...(maps ? [REPORT_PART_TOOL, MAP_DONE_TOOL] : []),
    ...(finds ? [reportFindingTool(type.kinds)] : []),
    ...(earlier.length > 0 ? [UPDATE_FINDING_TOOL] : []),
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
        since: since.head,
        rebased: since.rebased,
        judged: judged.length > 0,
      }),
    files,
    tools,
    onStart: () => recordStart(run, agent, sessionId),
    onCall: call => reviewCall(run, call),
    onEnd: end =>
      void endRun(reviewId, end).catch((e: unknown) => console.error('Couldn’t save how a review ended', e)),
  }
}

/** Each finding's regions carried to the run's head. Where git can't compare, such as with a head pushed over, they go as found. */
async function carryEarlier(earlier: Finding[], setup: RunSetup): Promise<Map<string, (LineRegion | null)[]>> {
  const history = historyOf(setup.pr.repo)
  const newer = { base: setup.base, files: setup.files }

  // Diffs are kept, so findings found at one head read it once.
  async function diffsOf({ base, head }: ReviewPoint) {
    const older = { base, files: await history.diff(base, head) }
    const between = base === setup.base ? null : await history.diff(head, setup.head)
    return { older, between }
  }

  async function carry(finding: Finding): Promise<(LineRegion | null)[]> {
    const diffs = await diffsOf(finding.found).catch(() => null)
    if (!diffs) return finding.regions.map(() => null)

    return carryRegions(finding.regions, diffs.older, newer, diffs.between)
  }

  return new Map(await Promise.all(earlier.map(async finding => [finding.key, await carry(finding)] as const)))
}

interface Since {
  head: string | null
  text: string
  rebased: boolean
}

const NO_SINCE: Since = { head: null, text: '', rebased: false }

/**
 * since.txt is written only when the head moved and the merge base didn't: then the plain diff from the
 * last reviewed head is exactly what the PR changed since. Otherwise the prompt says it was rebased.
 * The last review is the last that looked for findings: a map-only one looked at no lines for them.
 */
async function sinceLastReview({ pr, base, head }: RunSetup): Promise<Since> {
  const last = newestReview(findingsReviewsOf(pr.key))
  if (!last || last.head === head) return NO_SINCE

  const history = historyOf(pr.repo)
  // A head git no longer has was pushed over, as a rebase does.
  const lastBase = await history.mergeBase(pr.baseOid, last.head).catch(() => null)
  if (lastBase !== base) return { ...NO_SINCE, rebased: true }

  return { head: last.head, text: numberedDiff(await history.diff(last.head, head)), rebased: false }
}

/** Makes the review's record as its process starts, unless it was stopped while its run was being prepared. */
function recordStart({ reviewId, type, scope, setup }: ReviewRun, agent: Agent, sessionId: string): boolean {
  const preparing = starting.value.get(setup.pr.key)
  if (preparing?.stopped) return false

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
    // From when Run review was pressed, so the clock runs on as the run gets going.
    startedAt: preparing?.since ?? nowIso(),
  })
  save(review).catch((e: unknown) => console.error('Couldn’t save a started review', e))
  setStarting(setup.pr.key, null)
  return true
}

/** Where the review reads the code: its own base and head, never the PR's newer ones. */
const pointOf = ({ reviewId, type, setup }: ReviewRun): ReviewPoint => ({
  reviewId,
  typeName: type.name,
  base: setup.base,
  head: setup.head,
  own: setup.own,
  at: nowIso(),
})

const refuse = (text: string): ToolReply => ({ text, isError: true })

async function reviewCall(run: ReviewRun, call: ToolCall): Promise<ToolReply> {
  // Whatever the call's outcome: the session is the one to continue.
  const reported = reportedSession(call.meta)
  if (reported && find(run.reviewId)?.sessionId !== reported) {
    await change(run.reviewId, review => ({ ...review, sessionId: reported }))
  }

  switch (call.tool) {
    case 'report_part':
      return reportPart(run, call.arguments)
    case 'map_done':
      return mapDone(run)
    case 'report_finding':
      return reportFinding(run, call.arguments)
    case 'update_finding':
      return updateFinding(run, call.arguments)
    case 'check_thread':
      return checkThread(run, call.arguments)
    case 'finish_review':
      return finishReview(run, call.arguments)
    default:
      return refuse(`Unknown tool ${call.tool}.`)
  }
}

/** With a scope that maps, findings and the finish wait for map_done. */
function waitsForMap(run: ReviewRun): boolean {
  return run.scope !== 'findings' && find(run.reviewId)?.mapped === null
}

async function reportPart(run: ReviewRun, args: unknown): Promise<ToolReply> {
  const parsed = parsePart(args)
  if (!parsed.ok) return refuse(parsed.error)

  const input = parsed.value
  // Changes, then each move's two sides, so the checked regions split back by position.
  const regions: RegionInput[] = [...input.changes, ...input.moves.flatMap(move => [move.from, move.to])]
  const sourceOf = await runs.readRegions(run.setup, regions)
  const checked = checkRegions(regions, sourceOf)
  if (!checked.ok) return refuse(checked.errors.join('\n'))

  const review = find(run.reviewId)
  if (!review) return refuse('This review is over.')

  const part = withCheckedRegions(input, checked.regions)
  const problems = checkPart(part, {
    partIds: new Set([...review.parts.map(({ id }) => id), part.id]),
    files: run.setup.files,
    // A base region names its file at base, which for a renamed file is its old path.
    linesOf: region => (sourceOf(region.path, region.at).text ?? '').split('\n').slice(region.start - 1, region.end),
  })
  if (problems.length > 0) return refuse(problems.join('\n'))

  const { review: withNew, replaced } = withPart(review, part)
  // Once mapped, the coverage follows the parts, so what map_done said never goes stale.
  const mapped = withNew.mapped && { ...withNew.mapped, uncovered: uncoveredLines(run.setup.files, withNew.parts) }
  await save(mapped ? withMapped(withNew, mapped) : withNew)
  return toolReply(checked, `${replaced ? 'Replaced' : 'Recorded'} ${part.id}.`)
}

/** The part as reported, with its regions as checked, which come in the order reportPart read them. */
function withCheckedRegions(input: PartInput, checked: Region[]): Part {
  const changes = checked.slice(0, input.changes.length)
  const sides = checked.slice(input.changes.length)
  const moves = input.moves.map((move, index) => ({ ...move, from: sides[index * 2]!, to: sides[index * 2 + 1]! }))

  return { ...input, changes, moves }
}

async function mapDone(run: ReviewRun): Promise<ToolReply> {
  const parts = find(run.reviewId)?.parts ?? []
  if (parts.length === 0) return refuse('Report the parts first, with report_part.')

  const { files } = run.setup
  const mapped = { uncovered: uncoveredLines(files, parts), generated: generatedPaths(files) }
  await change(run.reviewId, review => withMapped(review, mapped))
  return { text: mapDoneReply(mapped.uncovered), isError: false }
}

async function reportFinding(run: ReviewRun, args: unknown): Promise<ToolReply> {
  if (waitsForMap(run)) return refuse('Finish the map first: call map_done, then look for findings.')

  const parsed = parseFinding(args, run.type.kinds)
  if (!parsed.ok) return refuse(parsed.error)

  const input = parsed.value
  const checked = checkFindingRegions(input.regions, await runs.readRegions(run.setup, input.regions))
  if (!checked.ok) return refuse(checked.errors.join('\n'))

  // parseFinding asks for at least one region.
  const first = checked.regions[0]!
  const earlier = await reportedBefore(run, input, first)
  if (earlier) return { text: reportedAgainReply(earlier), isError: false }

  const prKey = run.setup.pr.key
  const at = nextKey(findings.findingsOf(prKey))
  const threadKey = linkedThread(input.thread, first, threadsOf(prKey))
  await findings.add(newFinding({ ...input, regions: checked.regions }, { prKey, ...at }, pointOf(run), threadKey))
  return toolReply(checked, `Recorded as ${at.key}.`)
}

/** The earlier finding the report repeats, noted as reported again, or null for a new one. */
async function reportedBefore(run: ReviewRun, input: FindingInput, first: Region): Promise<Finding | null> {
  const prKey = run.setup.pr.key
  const earlier = findings.findingsOf(prKey).filter(finding => isEarlier(run, finding))
  const candidates = candidatesAt(earlier, run.setup.head, run.carried)
  const repeated = matchEarlier({ kind: input.kind, sameAs: input.sameAs, first }, candidates)
  if (!repeated) return null

  await findings.change(prKey, repeated.key, finding => reportedAgain(finding, pointOf(run)))
  return repeated
}

/** Matching and updating are for what earlier reviews found: two findings of one review are two problems. */
const isEarlier = (run: ReviewRun, finding: Finding) => finding.found.reviewId !== run.reviewId

function reportedAgainReply({ key, decision }: Finding): string {
  if (decision?.kind === 'dismissed')
    return `That's ${key}, which the developer dismissed: noted, and it stays dismissed.`

  return `That's ${key}, reported before: noted as still there. Use update_finding for earlier findings.`
}

async function updateFinding(run: ReviewRun, args: unknown): Promise<ToolReply> {
  const parsed = parseUpdate(args)
  if (!parsed.ok) return refuse(parsed.error)

  const prKey = run.setup.pr.key
  const update = parsed.value
  const problem = checkUpdate(update, key => {
    const finding = findings.findingOf(prKey, key)
    return finding && isEarlier(run, finding) ? sectionOf(finding) : null
  })
  if (problem) return refuse(problem)

  const checked = checkRegions(update.regions, await runs.readRegions(run.setup, update.regions))
  if (!checked.ok) return refuse(checked.errors.join('\n'))

  const updated = { status: update.status, note: update.note, regions: checked.regions }
  await findings.change(prKey, update.key, finding => applyUpdate(finding, updated, pointOf(run)))
  return toolReply(checked, `Updated ${update.key}.`)
}

async function checkThread(run: ReviewRun, args: unknown): Promise<ToolReply> {
  const parsed = parseVerdict(args)
  if (!parsed.ok) return refuse(parsed.error)

  const input = parsed.value
  const threads = threadsOf(run.setup.pr.key)
  const problem = checkVerdictThread(input.thread, threads)
  if (problem) return refuse(problem)

  const checked = checkRegions(input.regions, await runs.readRegions(run.setup, input.regions))
  if (!checked.ok) return refuse(checked.errors.join('\n'))

  const judgedAt = threads.find(view => view.thread.key === input.thread)?.lastMessage?.at ?? ''
  const verdict: ThreadVerdict = {
    threadKey: input.thread,
    verdict: input.verdict,
    reason: input.reason,
    regions: checked.regions,
    threadAt: judgedAt,
    at: nowIso(),
  }
  await change(run.reviewId, review => withVerdict(review, verdict))
  return toolReply(checked, 'Verdict recorded.')
}

async function finishReview(run: ReviewRun, args: unknown): Promise<ToolReply> {
  if (waitsForMap(run)) return refuse('Finish the map first: call map_done.')

  const parsed = parseFinish(args)
  if (!parsed.ok) return refuse(parsed.error)

  await change(run.reviewId, review => withFinish(review, parsed.value))
  return { text: 'Review finished. You can stop now.', isError: false }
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

/** While its run is prepared, the review never starts; once it runs, its process is stopped. */
async function stopReview(prKey: string) {
  const preparing = starting.value.get(prKey)
  if (preparing) {
    setStarting(prKey, { ...preparing, stopped: true })
    return
  }

  const running = reviewing(prKey)?.review
  if (running) await runs.stopRun(running.runId)
}

const output = (review: Review) => runs.runOutput(review.runId)

/** The review's session, with its agent's command to continue it in a terminal, or null when the agent has none. */
function terminalSession(reviewId: string) {
  const review = find(reviewId)
  const terminalCommand = agents.value.find(agent => agent.id === review?.agentId)?.terminalCommand
  return review && terminalCommand ? { review, terminalCommand } : null
}

function sessionCommandOf(reviewId: string): string | null {
  const session = terminalSession(reviewId)
  return session && sessionCommand(session.review.worktree, session.terminalCommand, session.review.sessionId)
}

/** A tab of Herdr where the review ran, continuing its session. */
async function openInHerdr(reviewId: string) {
  const session = terminalSession(reviewId)
  const pr = session && useWorkspace().snapshots.value.get(session.review.prKey)?.pr
  if (!session || !pr) return

  const { review, terminalCommand } = session
  await herdrOpenTab(
    `Review · ${review.typeName} · #${pr.number}`,
    review.worktree,
    fillSession(terminalCommand, review.sessionId),
  )
}

/** Agrees, and continues the review's session in Herdr when installed, else copies the command. */
async function continueInTerminal(finding: Finding) {
  const { reviewId } = finding.found
  const command = sessionCommandOf(reviewId)
  if (!command) return

  const herdr = runs.herdrInstalled.value
  if (herdr) await openInHerdr(reviewId)
  else if (!(await useCopy()(command, 'session command'))) return
  await findings.agreeWith(finding, { kind: 'terminal', herdr })
}

const verdictOn = (prKey: string, threadKey: string) => latestVerdict(reviewsOf(prKey), threadKey)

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
    output,
    sessionCommandOf,
    openInHerdr,
    continueInTerminal,
    verdictOn,
    useVerdictInReply,
    reviewContextOf,
    openReview,
  }
}
