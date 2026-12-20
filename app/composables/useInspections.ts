import type { PromptAction } from '@core/actions/action'
import {
  branches,
  inspectionActions,
  inspectionNotification,
  newInspection,
  type Branch,
  type Inspection,
  type InspectionStep,
} from '@core/actions/inspection'
import { isRunning, type ActionRun, type InspectionPart } from '@core/actions/run'
import { isIn } from '@core/agents/reports'
import type { PullRequest } from '@core/domain/types'
import { nowIso } from '~/lib/time'
import { useActionRuns } from './useActionRuns'
import { useAttempt } from './useAttempt'
import { notify } from './useNotifications'
import { usePrActions } from './usePrActions'
import { usePreferences } from './usePreferences'
import { useReports } from './useReports'
import { useRunPlace } from './useRunPlace'
import { services, whenReady } from './workspace/services'

/** The newest inspection of each PR. */
const inspections = shallowRef<readonly Inspection[]>([])
/** The PRs whose inspection is going. Not stored, so after a restart none is, and nothing resumes. */
const going = shallowRef<ReadonlySet<string>>(new Set())

/** An inspection while it goes: what its runs are started with, and whether it was stopped. */
interface Going {
  record: Inspection
  pr: PullRequest
  /** Where every run reads the PR. Null is rvu's copy. */
  readsIn: string | null
  steps: PromptAction[]
  check: PromptAction | null
  stopped: boolean
}

/** By PR, for Stop. */
const goingByPr = new Map<string, Going>()

/** What the later steps are told of the first one's report. */
type StepMap = Extract<InspectionPart, { kind: 'step' }>['map']

const inspectionOf = (prKey: string) => inspections.value.find(inspection => inspection.prKey === prKey) ?? null

const isGoing = (prKey: string) => going.value.has(prKey)

function markGoing(inspecting: Going) {
  const { prKey } = inspecting.record
  goingByPr.set(prKey, inspecting)
  going.value = new Set([...going.value, prKey])
}

function unmarkGoing(prKey: string) {
  goingByPr.delete(prKey)
  going.value = new Set([...going.value].filter(key => key !== prKey))
}

/** In place of the PR's earlier one. */
async function save(inspection: Inspection) {
  inspections.value = [...inspections.value.filter(({ prKey }) => prKey !== inspection.prKey), inspection]
  await services().store.saveInspection(inspection)
}

/** Records what a step started. Once a newer inspection of the PR took its place, there's nothing to record it in. */
async function changeStep(inspecting: Going, index: number, change: Partial<InspectionStep>) {
  const { record } = inspecting
  if (inspectionOf(record.prKey) !== record) return

  inspecting.record = {
    ...record,
    steps: record.steps.map((step, at) => (at === index ? { ...step, ...change } : step)),
  }
  await save(inspecting.record)
}

async function load() {
  inspections.value = await services().store.listInspections()
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(load)
}

/** Puts these in place of what's in memory, without storing them. For stories. */
export function setInspections(seeded: readonly Inspection[], goingPrs: readonly string[] = []) {
  inspections.value = seeded
  going.value = new Set(goingPrs)
  goingByPr.clear()
}

/**
 * Inspect: the first step alone, then the others side by side, and a check of each step's report with its items. Its
 * runs are ordinary runs, which say nothing of their own.
 */
export function useInspections() {
  init()
  const { actions, inspection: setting, notificationSettings } = usePreferences()
  const { runs, reportOf, whenEnded, cancel } = useActionRuns()
  const { reports, items } = useReports()
  const { start } = usePrActions()
  const { choosePlace } = useRunPlace()
  const toast = useToast()
  const attempt = useAttempt()

  const branchesOf = (prKey: string): Branch[] => {
    const inspection = inspectionOf(prKey)
    if (!inspection) return []

    return branches(inspection, { runs: runs.value, reports: reports.value, items: items.value }, isGoing(prKey))
  }

  /** One started while Stop came, before Stop could see it, is cancelled once it's known. */
  async function cancelIfStopped(inspecting: Going, runId: string) {
    if (!inspecting.stopped) return

    const run = runs.value.find(({ id }) => id === runId)
    if (run && isRunning(run)) await cancel(run)
  }

  /** Runs the step and gives its run once it has ended. Null when it didn't start. */
  async function runStep(inspecting: Going, index: number, map: StepMap): Promise<ActionRun | null> {
    if (inspecting.stopped) return null

    const action = inspecting.steps[index]!
    const run = await start(action, inspecting.pr, {
      readsIn: inspecting.readsIn,
      inspection: { kind: 'step', name: action.name, map },
    })
    if (!run) return null

    await changeStep(inspecting, index, { runId: run.id })
    await cancelIfStopped(inspecting, run.id)
    return whenEnded(run.id)
  }

  /** Checks the step's report with its items, once its run succeeded with one that has any. */
  async function checkBranch(inspecting: Going, index: number, ended: ActionRun | null) {
    const { check } = inspecting
    if (inspecting.stopped || !check || ended?.end?.status !== 'succeeded') return

    const report = reportOf(ended)
    const itsItems = report ? items.value.filter(item => isIn(item, report)) : []
    if (!itsItems.length) return

    const run = await start(check, inspecting.pr, {
      readsIn: inspecting.readsIn,
      inspection: { kind: 'check' },
      items: itsItems.map(({ key }) => ({ kind: 'item', key })),
    })
    if (!run) return

    await changeStep(inspecting, index, { checkRunId: run.id })
    await cancelIfStopped(inspecting, run.id)
    await whenEnded(run.id)
  }

  async function runBranch(inspecting: Going, index: number, map: StepMap) {
    await checkBranch(inspecting, index, await runStep(inspecting, index, map))
  }

  /** The first step alone, then the others side by side. A failing branch lets the others end before it's told. */
  async function runBranches(inspecting: Going) {
    const first = await runStep(inspecting, 0, null)
    // A first step that failed leaves the others nothing to link to.
    const firstReport = first?.end?.status === 'succeeded' ? reportOf(first) : null
    const map = firstReport && { name: inspecting.steps[0]!.name, reportKey: firstReport.key }
    const later = inspecting.steps.map((_, index) => index).slice(1)

    const ended = await Promise.allSettled([
      checkBranch(inspecting, 0, first),
      ...later.map(index => runBranch(inspecting, index, map)),
    ])
    const failure = ended.find(result => result.status === 'rejected')
    if (failure) throw failure.reason
  }

  /**
   * Marks the PR's going inspection stopped and no longer going, at once, and gives its runs to cancel: by what they
   * are, as one that's still being prepared isn't recorded yet. An earlier inspection's were cancelled with it.
   */
  function halt(prKey: string): ActionRun[] {
    const inspecting = goingByPr.get(prKey)
    if (!inspecting) return []

    inspecting.stopped = true
    unmarkGoing(prKey)
    return runs.value.filter(run => run.prKey === prKey && run.ofInspection && isRunning(run))
  }

  const cancelAll = (toCancel: ActionRun[]) => Promise.all(toCancel.map(run => cancel(run)))

  /** Stops the PR's inspection, if it's going, and cancels its runs. */
  async function stop(prKey: string) {
    await cancelAll(halt(prKey))
  }

  /** Runs the inspection until its last run ends, in place of one that's going. A failure ends it with a toast. */
  async function inspect(pr: PullRequest) {
    const { steps, check } = inspectionActions(setting.value, actions.value)
    if (!steps.length) {
      toast.add({ title: 'Choose the inspection’s steps in Settings › Inspection first.', color: 'error' })
      return
    }

    const place = await choosePlace(pr, 'Where should the inspection read the PR?', { copyWillDo: true })
    if (!place) return

    const inspecting: Going = {
      record: newInspection(pr, steps, nowIso()),
      pr,
      readsIn: place.folder,
      steps,
      check,
      stopped: false,
    }
    // Together, so of two started at once only the later one goes on.
    const earlier = halt(pr.key)
    markGoing(inspecting)

    const went = await attempt(
      async () => {
        await cancelAll(earlier)
        await save(inspecting.record)
        await runBranches(inspecting)
      },
      message => `Couldn’t finish the inspection of #${pr.number}: ${message}`,
    )
    // Stopped, or a newer one took its place.
    if (goingByPr.get(pr.key) !== inspecting) return

    unmarkGoing(pr.key)
    const notification = went && inspectionNotification(pr, branchesOf(pr.key), notificationSettings.value.runs)
    if (notification) notify(notification)
  }

  return { inspectionOf, branchesOf, isGoing, inspect, stop }
}
