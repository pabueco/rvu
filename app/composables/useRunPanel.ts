import type { ActionRun } from '@core/actions/run'
import { matchesRole } from '@core/views/roleFilter'
import { folderRuns, panelRuns } from '@core/views/runList'
import { groupByStackAndPr } from '@core/views/threadGroups'
import { findRun, runs } from './workspace/runRecords'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'

// Which runs are listed, which one shows, and whether the panel is open.

const { runPanelOpen, setRunPanelOpen, folderViews, folderFilters, setFolderFilter } = usePreferences()

/** One for the whole app: only that run's terminal is on screen. */
const selectedRunId = ref<string | null>(null)
/** The PRs a run opened the panel for, whatever the setting says. */
const openedFor = shallowRef<ReadonlySet<string>>(new Set())
/** A new object each time, so asking twice for the same run still counts. */
const focusRequest = shallowRef<{ runId: string } | null>(null)

/** The PR on screen's runs, for the panel. */
const currentPrRuns = computed(() => {
  const pr = useWorkspace().currentPr.value
  return pr ? panelRuns(runs.value, pr.key) : []
})

/** The folder shows the selected run's terminal in its own detail pane, so the panel would show it twice. */
const inActionsFolder = computed(() => {
  const selection = useWorkspace().selection.value
  return selection.kind === 'folder' && selection.id === 'actions'
})

/** What the Actions folder lists, as its filter has it. */
const folderRunList = computed(() => folderRuns(runs.value, folderFilters.value.actions, useWorkspace().roleOf.value))

/** The same, by stack and PR, while the folder is grouped. */
const folderRunTree = computed(() => {
  const { stackOf } = useWorkspace()
  return folderViews.value.actions === 'grouped'
    ? groupByStackAndPr(folderRunList.value, run => run.prKey, stackOf.value)
    : null
})

const panelOpenFor = (prKey: string) => runPanelOpen.value || openedFor.value.has(prKey)

/** Where the panel can show: on a PR, which the Actions folder's own detail pane already does for its runs. */
const panelAvailable = computed(() => useWorkspace().currentPr.value !== null && !inActionsFolder.value)

const panelVisible = computed(() => {
  const pr = useWorkspace().currentPr.value
  return panelAvailable.value && pr !== null && panelOpenFor(pr.key)
})

/** The run whose terminal is on screen, if any. */
const shownRunId = computed(() => {
  const list = inActionsFolder.value ? runs.value : panelVisible.value ? currentPrRuns.value : []
  return list.some(run => run.id === selectedRunId.value) ? selectedRunId.value : null
})

/** Whether the run can show where the viewer is: on its PR, or in the Actions folder. */
const canShowHere = (run: ActionRun) => inActionsFolder.value || useWorkspace().currentPr.value?.key === run.prKey

/** Another PR's run would only take away the terminal on screen. Its own PR selects it on the next visit. */
function selectIfOnScreen(run: ActionRun) {
  if (canShowHere(run)) selectedRunId.value = run.id
}

/** Selects the run and opens the panel for its PR, which is where it shows outside the Actions folder. */
function showRun(run: ActionRun) {
  selectIfOnScreen(run)
  openedFor.value = new Set(openedFor.value).add(run.prKey)
}

/** Shows a run that's already going, with the keyboard in its terminal. */
function showGoing(run: ActionRun): ActionRun {
  showRun(run)
  if (run.mode === 'terminal') focusRequest.value = { runId: run.id }
  return run
}

const openPanel = () => setRunPanelOpen(true)

async function closePanel() {
  const pr = useWorkspace().currentPr.value
  if (pr) openedFor.value = new Set([...openedFor.value].filter(key => key !== pr.key))
  await setRunPanelOpen(false)
}

async function togglePanel() {
  if (!panelAvailable.value) return
  await (panelVisible.value ? closePanel() : openPanel())
}

/** Started by `useActionRuns` once the runs are loaded. */
export function watchRunSelection() {
  // A new PR on screen, or the selected run leaving its list, selects the newest one there.
  // The Actions folder lists every run, and its selection is the viewer's.
  watch(
    [currentPrRuns, inActionsFolder],
    ([list, inFolder]) => {
      if (inFolder || list.some(run => run.id === selectedRunId.value)) return
      selectedRunId.value = list[0]?.id ?? null
    },
    { immediate: true },
  )
}

/** From a notification: the Actions folder with that run selected, which works even once its PR has closed. */
export async function openRun(runId: string) {
  const { select, roleOf } = useWorkspace()
  select({ kind: 'folder', id: 'actions' })
  const run = findRun(runId)
  if (!run) return
  // It was asked for, so the list shouldn't hide it.
  if (!matchesRole(folderFilters.value.actions, roleOf.value(run.prKey))) await setFolderFilter('actions', 'all')
  selectedRunId.value = run.id
}

/** The run panel beside a PR, and the Actions folder's list. */
export function useRunPanel() {
  return {
    selectedRunId,
    focusRequest,
    openedFor,
    currentPrRuns,
    inActionsFolder,
    folderRunList,
    folderRunTree,
    panelAvailable,
    panelVisible,
    panelOpenFor,
    shownRunId,
    canShowHere,
    selectIfOnScreen,
    showRun,
    showGoing,
    openPanel,
    closePanel,
    togglePanel,
  }
}
