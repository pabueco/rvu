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

  const branchesOf = (prKey: string): Branch[] => {
    const inspection = inspectionOf(prKey)
    if (!inspection) return []

    return branches(inspection, { runs: runs.value, reports: reports.value, items: items.value }, isGoing(prKey))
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
    await whenEnded(run.id)
  }

  async function runBranch(inspecting: Going, index: number, map: StepMap) {
    await checkBranch(inspecting, index, await runStep(inspecting, index, map))
  }

  /** Stops the PR's inspection, if it's going, and cancels its runs, also one that's still being prepared. */
  async function stop(prKey: string) {
    const inspecting = goingByPr.get(prKey)
    if (!inspecting) return

    inspecting.stopped = true
    unmarkGoing(prKey)
    // Its runs by what they are, as one that's still being prepared isn't recorded yet. An earlier inspection's were
    // stopped with it, so they're the PR's only ones.
    const itsRuns = runs.value.filter(run => run.prKey === prKey && run.ofInspection && isRunning(run))
    await Promise.all(itsRuns.map(run => cancel(run)))
  }

  async function inspect(pr: PullRequest) {
    await stop(pr.key)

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
    markGoing(inspecting)
    await save(inspecting.record)

    const first = await runStep(inspecting, 0, null)
    const firstReport = first && reportOf(first)
    const map = firstReport && { name: steps[0]!.name, reportKey: firstReport.key }
    const later = steps.map((_, index) => index).slice(1)
    await Promise.all([checkBranch(inspecting, 0, first), ...later.map(index => runBranch(inspecting, index, map))])
    if (inspecting.stopped) return

    unmarkGoing(pr.key)
    const notification = inspectionNotification(pr, branchesOf(pr.key), notificationSettings.value.runs)
    if (notification) notify(notification)
  }

  return { inspectionOf, branchesOf, isGoing, inspect, stop }
}
