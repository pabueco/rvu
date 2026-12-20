import { disagrees, isIn, reportOfRun, type Item, type Report } from '../agents/reports'
import type { NotificationContent, NotificationSettings, NotificationTarget } from '../domain/notifications'
import type { PullRequest } from '../domain/types'
import { plural } from '../domain/words'
import { isBackgroundPrompt, type Action, type PromptAction } from './action'
import { isRunning, type ActionRun } from './run'

/** What Inspect runs, by action id. */
export interface InspectionSetting {
  steps: string[]
  checkActionId: string | null
}

export const NO_INSPECTION: InspectionSetting = { steps: [], checkActionId: null }

/** The names the one-time step replaces: the actions Behavior and Problems took over from. */
const REPLACED_NAMES = ['Review', 'Explain this PR']

/** The steps and the check that can run, in order: background prompts that still exist. */
export function inspectionActions(
  setting: InspectionSetting,
  actions: readonly Action[],
): { steps: PromptAction[]; check: PromptAction | null } {
  const backgroundPrompt = (id: string | null) => {
    const action = actions.find(candidate => candidate.id === id)
    return action && isBackgroundPrompt(action) ? action : null
  }

  return {
    steps: setting.steps.flatMap(id => backgroundPrompt(id) ?? []),
    check: backgroundPrompt(setting.checkActionId),
  }
}

/** The one-time step: Behavior, Problems and Check added, Review and Explain copies gone, and the setting naming the new ones. */
export function withInspectionDefaults(
  actions: readonly Action[],
  defaults: { steps: PromptAction[]; check: PromptAction },
): { actions: Action[]; setting: InspectionSetting } {
  const kept = actions.filter(({ name }) => !REPLACED_NAMES.includes(name))

  return {
    actions: [...kept, ...defaults.steps, defaults.check],
    setting: { steps: defaults.steps.map(({ id }) => id), checkActionId: defaults.check.id },
  }
}

export interface InspectionStep {
  actionId: string
  /** As the action was named when it ran. */
  name: string
  runId: string | null
  checkRunId: string | null
}

/** The newest inspection of a PR. Whether it's still going is known only while the app runs. */
export interface Inspection {
  prKey: string
  at: string
  /** The PR's head when it started. */
  head: string
  steps: InspectionStep[]
}

type StripState = 'notRun' | 'running' | 'done' | 'pushedSince'

/** What the strip says of the PR: no inspection yet, one going, or one that ended on the PR's head or before a push. */
export function stripState(inspection: Inspection | null, going: boolean, headNow: string): StripState {
  if (!inspection) return 'notRun'
  if (going) return 'running'

  return inspection.head === headNow ? 'done' : 'pushedSince'
}

/** Whether a step was stopped or failed, which the user may want to start over. */
export const endedEarly = (all: readonly Branch[]): boolean =>
  all.some(({ phase }) => phase === 'stopped' || phase === 'failed')

export type BranchPhase = 'waiting' | 'working' | 'checking' | 'done' | 'failed' | 'stopped'

type BranchProblem = 'failed' | 'noReport' | 'checkFailed' | 'checkStopped'

const isCheckProblem = (problem: BranchProblem | null): problem is 'checkFailed' | 'checkStopped' =>
  problem === 'checkFailed' || problem === 'checkStopped'

/** One step and its check, as they stand. */
export interface Branch {
  name: string
  phase: BranchPhase
  runId: string | null
  report: Report | null
  items: Item[]
  /** What went wrong, for a branch that ended early. */
  problem: BranchProblem | null
  /** The run to look at for the problem: the check's when that failed, else the step's. */
  problemRunId: string | null
}

/** What the inspection knows of its runs and what they reported. */
interface Known {
  runs: readonly ActionRun[]
  reports: readonly Report[]
  items: readonly Item[]
}

export function newInspection(
  pr: Pick<PullRequest, 'key' | 'headOid'>,
  steps: readonly PromptAction[],
  at: string,
): Inspection {
  return {
    prKey: pr.key,
    at,
    head: pr.headOid,
    steps: steps.map(({ id, name }) => ({ actionId: id, name, runId: null, checkRunId: null })),
  }
}

/** Each step as it stands. A step that never started waits while the inspection goes, and is stopped after. */
export function branches(inspection: Inspection, known: Known, going: boolean): Branch[] {
  return inspection.steps.map(step => branchOf(step, known, going))
}

function branchOf(step: InspectionStep, known: Known, going: boolean): Branch {
  const { name, runId } = step
  const report = runId === null ? null : reportOfRun(runId, known.reports, known.items)
  const items = report ? known.items.filter(item => isIn(item, report)) : []

  const { phase, problem } = stateOf(step, report, items, known.runs, going)
  const problemRunId = isCheckProblem(problem) ? step.checkRunId : runId

  return { name, runId, report, items, phase, problem, problemRunId }
}

type BranchState = Pick<Branch, 'phase' | 'problem'>

const state = (phase: BranchPhase, problem: BranchProblem | null = null): BranchState => ({ phase, problem })

type RunEnd = 'working' | 'stopped' | 'failed' | 'ended'

/** Whether a run still works, or how it ended. A run that isn't known counts as ended. */
function runEnd(runId: string, runs: readonly ActionRun[]): RunEnd {
  const run = runs.find(({ id }) => id === runId)
  if (run && isRunning(run)) return 'working'

  const status = run?.end?.status
  if (status === 'cancelled') return 'stopped'
  if (status === 'failed' || status === 'interrupted') return 'failed'

  return 'ended'
}

/** How far the step's run got, and once it reported items, its check. */
function stateOf(
  { runId, checkRunId }: InspectionStep,
  report: Report | null,
  items: Item[],
  runs: readonly ActionRun[],
  going: boolean,
): BranchState {
  if (runId === null) return state(going ? 'waiting' : 'stopped')

  const end = runEnd(runId, runs)
  if (end === 'working') return state('working')
  if (end === 'stopped') return state('stopped')
  if (end === 'failed') return state('failed', 'failed')
  if (!report) return state('failed', 'noReport')
  if (!items.length) return state('done')

  return checkStateOf(checkRunId, runs, going)
}

/** A check that hasn't started yet is coming while the inspection goes. */
function checkStateOf(checkRunId: string | null, runs: readonly ActionRun[], going: boolean): BranchState {
  if (checkRunId === null) return state(going ? 'checking' : 'done')

  switch (runEnd(checkRunId, runs)) {
    case 'working':
      return state('checking')
    case 'stopped':
      return state('stopped', 'checkStopped')
    case 'failed':
      return state('failed', 'checkFailed')
    case 'ended':
      return state('done')
  }
}

const PROBLEM_TEXT: Record<BranchProblem, string> = {
  failed: 'failed',
  noReport: 'ended without a report',
  checkFailed: 'check failed',
  checkStopped: 'check stopped',
}

/** How a step stands, after its name: "9", "9, checking", "working", or what went wrong. */
export function branchStatus({ phase, items, problem }: Branch): string {
  if (isCheckProblem(problem)) return `${items.length}, ${PROBLEM_TEXT[problem]}`
  if (problem) return PROBLEM_TEXT[problem]

  switch (phase) {
    case 'checking':
      return `${items.length}, checking`
    case 'done':
      return String(items.length)
    default:
      return phase
  }
}

const branchText = (branch: Branch): string => `${branch.name} ${branchStatus(branch)}`

const disagreementCount = (all: readonly Branch[]): number => all.flatMap(({ items }) => items).filter(disagrees).length

/** "Behavior 9 · Problems 3 · 1 disagreement", "Behavior 9, checking · Problems working", "Problems failed". */
export function inspectionLine(all: readonly Branch[]): string {
  const disagreements = disagreementCount(all)
  const parts = all.map(branchText)

  return (disagreements ? [...parts, plural(disagreements, 'disagreement')] : parts).join(' · ')
}

/** What opening the inspection shows: the first report of its steps on the Agent tab, else the first step's run. */
export function inspectionOpening(
  prKey: string,
  all: readonly Branch[],
): Extract<NotificationTarget, { kind: 'agent' | 'run' }> | null {
  const reported = all.find(({ report }) => report)?.report
  if (reported) return { kind: 'agent', prKey, entry: { kind: 'report', key: reported.key } }

  const runId = all[0]?.runId
  return runId ? { kind: 'run', runId } : null
}

/**
 * What to say once the inspection's last run has ended, or null when Settings asks for quiet. Under "only when they
 * fail or need you", a disagreement needs the user.
 */
export function inspectionNotification(
  pr: Pick<PullRequest, 'key' | 'number' | 'title'>,
  all: readonly Branch[],
  runs: NotificationSettings['runs'],
): NotificationContent | null {
  if (runs === 'never') return null

  const needsYou = all.some(({ phase }) => phase === 'failed') || disagreementCount(all) > 0
  if (runs === 'failures' && !needsYou) return null

  return {
    title: `Inspection of #${pr.number}`,
    body: `${pr.title} · ${inspectionLine(all)}`,
    target: inspectionOpening(pr.key, all) ?? { kind: 'inbox' },
  }
}
