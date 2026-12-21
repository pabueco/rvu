import {
  actionsForRepo,
  isBackgroundPrompt,
  programOf,
  takesItems,
  takesNote,
  TERMINAL_ACTION,
  type Action,
  type CommandAction,
  type Program,
  type PromptAction,
} from '@core/actions/action'
import { backgroundPromptText, itemsText, promptText, type PickedText } from '@core/actions/agentText'
import { builtInCheckouts, type Checkout } from '@core/actions/checkouts'
import { usesVariable } from '@core/actions/env'
import { withInspectionDefaults } from '@core/actions/inspection'
import { pickableItems, type ItemRef, type PickableItem } from '@core/actions/items'
import type { ActionRun, InspectionPart, NewRun, StartOptions } from '@core/actions/run'
import { isGoing, runStatus, type RunStatus } from '@core/actions/runState'
import { threadForAgent } from '@core/domain/threadForAgent'
import type { PullRequest } from '@core/domain/types'
import { folderName } from '@core/domain/worktrees'
import { prNumberOf } from '@core/views/runList'
import { checkoutIcon } from '~/lib/actionModes'
import { INSPECTION_DEFAULTS, type PresetPrompt } from '~/lib/actionPresets'
import { inAgentFolder, type AgentFolder } from './agentFolders'
import { actionsPreference, inspectionDefaultsAddedPreference, inspectionPreference } from './preferences/settings'
import { useActionRuns, type RunStart } from './useActionRuns'
import { useAppDialogs } from './useAppDialogs'
import { usePreferences } from './usePreferences'
import { useReports } from './useReports'
import { useRunPanel } from './useRunPanel'
import { useRunPlace } from './useRunPlace'
import { useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'
import { whenReady } from './workspace/services'

/**
 * The newest start of an action on a PR that waits for the PR to be checked out, by `waitingKey`. An earlier one gives
 * up. Not stored, so quitting or reloading the page forgets them.
 */
const waiting = new Map<string, symbol>()

const waitingKey = (action: Action, pr: PullRequest) => `${pr.key} ${action.id}`

/** Forgets the starts that wait for a checkout. */
export function resetPrActions() {
  waiting.clear()
}

/** One of the user's actions, as it stands on a PR. */
export interface PrAction {
  action: Action
  /** Working or needing the user. */
  going: boolean
  /** Why it can't run. */
  problem: string | null
}

/** What an action is given besides the PR. */
interface Given {
  note: string
  items: ItemRef[]
}

/** Where it works, or for a prompt in the background what it reads: a folder, or without one rvu's copy. */
type Place = { kind: 'works'; folder: string } | { kind: 'reads'; folder: string | null }

/** The command as it ran, for an action that's deleted. Whether it checked the PR out isn't stored. */
const actionOfRun = (run: ActionRun): CommandAction => ({
  id: run.actionId,
  name: run.actionName,
  does: 'command',
  command: run.command,
  mode: run.mode,
  checksOutPr: false,
  repos: null,
})

/** How the action's text reaches what it starts: on stdin for a prompt in the background, else in its variables. */
function inputFor(
  action: Action,
  given: { pr: PullRequest; note: string; items: readonly PickedText[]; inspection?: InspectionPart },
  at: AgentFolder | null,
): Pick<RunStart, 'env' | 'prompt'> {
  if (action.does === 'command') {
    return { env: { RVU_ITEMS: itemsText(given.items), RVU_NOTE: given.note }, prompt: null }
  }

  const task = { ...given, prompt: action.prompt }
  if (!at) return { env: { RVU_PROMPT: promptText(task) }, prompt: null }

  const { description, code, inCopy } = at
  return { env: {}, prompt: backgroundPromptText({ ...task, description, code, inCopy }) }
}

/** The action's run as it's listed, before its folder is prepared and its items are read. */
function newRun(
  action: Action,
  { command, agent }: Extract<Program, { ok: true }>,
  pr: PullRequest,
  { note, items }: Given,
  folder: string | null,
  inspection: InspectionPart | undefined,
): NewRun {
  return {
    actionId: action.id,
    actionName: action.name,
    command,
    mode: action.mode,
    prKey: pr.key,
    prTitle: pr.title,
    folder,
    agent: agent && { id: agent.id, name: agent.name, sessionId: null },
    note,
    items,
    code: null,
    ofInspection: inspection !== undefined,
  }
}

/** Once, for new and existing users alike, beside the actions they have. Review and Explain make way for them. */
async function addInspectionDefaults() {
  await inspectionDefaultsAddedPreference.load()
  if (inspectionDefaultsAddedPreference.ref.value) return

  // Not left to the runs, whose load may still be going: saving without the user's own would lose them.
  await actionsPreference.load()
  const withId = (action: PresetPrompt): PromptAction => ({ ...action, id: crypto.randomUUID(), repos: null })
  const { actions, setting } = withInspectionDefaults(actionsPreference.ref.value, {
    steps: INSPECTION_DEFAULTS.steps.map(withId),
    check: withId(INSPECTION_DEFAULTS.check),
  })
  await actionsPreference.set(actions)
  await inspectionPreference.set(setting)
  await inspectionDefaultsAddedPreference.set(true)
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(addInspectionDefaults)
}

/** What can run on a PR, and the one way to start it. */
export function usePrActions() {
  init()
  const { actions, agents, defaultAgentId, checkouts } = usePreferences()
  const { snapshots, findThread, threadsOfPr, providerOf } = useWorkspace()
  const { itemOf, itemsOf, reportsOf, textForAgent } = useReports()
  const { runs, states, starting, launch } = useActionRuns()
  const { showGoing } = useRunPanel()
  const { gitPath, checkedOutIn } = useWorktrees()
  const { choosePlace } = useRunPlace()
  const { choose, confirm } = useAppDialogs()
  const toast = useToast()

  const goingRuns = (action: Action, pr: PullRequest) =>
    runs.value.filter(
      run => run.actionId === action.id && run.prKey === pr.key && isGoing(run, states.value.get(run.id)),
    )

  const programFor = (action: Action) => programOf(action, agents.value, defaultAgentId.value)

  const actionsOn = (pr: PullRequest): PrAction[] =>
    actionsForRepo(actions.value, pr.repo).map(action => {
      const program = programFor(action)

      return {
        action,
        going: goingRuns(action, pr).length > 0,
        problem: program.ok ? null : program.problem,
      }
    })

  const itemsOn = (pr: PullRequest): PickableItem[] =>
    pickableItems(threadsOfPr(pr.key), reportsOf(pr.key), itemsOf(pr.key))

  /** Only what the action takes, so its run doesn't say it got more. */
  function givenTo(action: Action, pr: PullRequest, { note = '', items, inspection }: StartOptions): Given {
    const ticked = () =>
      itemsOn(pr)
        .filter(item => item.ticked)
        .map(item => item.ref)

    return {
      note: takesNote(action) ? note.trim() : '',
      // The check is about its items, whatever its action says.
      items: takesItems(action) || inspection?.kind === 'check' ? (items ?? ticked()) : [],
    }
  }

  /** The comment or item as it reads now. Null once it's gone. */
  async function textOf(ref: ItemRef, pr: PullRequest): Promise<string | null> {
    if (ref.kind === 'comment') {
      const view = findThread(ref.key)
      return view && threadForAgent(view)
    }

    const item = itemOf(pr.key, ref.key)
    return item && textForAgent(item, pr)
  }

  /** The items that still exist, as they read now. */
  async function readItems(items: ItemRef[], pr: PullRequest): Promise<PickedText[]> {
    const read = await Promise.all(items.map(async ref => ({ ref, text: await textOf(ref, pr) })))
    return read.flatMap(({ ref, text }) => (text === null ? [] : [{ ref, text }]))
  }

  /**
   * The run to show instead of starting another: one that's still starting, whatever the new one comes with, or one
   * that's going, unless the user wrote a note or asked for another. An inspection's runs are always new, each with
   * its own items.
   */
  function runInstead(
    action: Action,
    pr: PullRequest,
    { note }: Given,
    { fresh, inspection }: StartOptions,
  ): ActionRun | null {
    if (inspection) return null

    const going = goingRuns(action, pr)
    const isStarting = going.find(run => starting.value.has(run.id))
    if (isStarting) return isStarting

    return note || fresh ? null : (going[0] ?? null)
  }

  function refuse(title: string): null {
    toast.add({ title, color: 'error' })
    return null
  }

  /** Asks how to check the PR out, for an action that can only start once it is. */
  const chooseCheckout = (action: Action, pr: PullRequest): Promise<Checkout | null> =>
    choose({
      title: `Check out #${pr.number} first`,
      description: `“${action.name}” starts when that’s done.`,
      choices: checkoutsOn(pr).map(checkout => ({
        label: checkout.action.name,
        icon: checkoutIcon(checkout),
        folder: checkout.folder === null ? undefined : folderName(checkout.folder),
        value: checkout,
      })),
    })

  /**
   * Where the PR is once the run has checked it out. Null when it ended without doing so. `known` is where that ends up,
   * as in `Checkout`.
   */
  function checkedOutBy(run: ActionRun, known: string | null, pr: PullRequest): Promise<string | null> {
    const folderAfter = async (status: RunStatus): Promise<string | null> => {
      if (status === 'succeeded') return known ?? checkedOutIn(pr)
      return status === 'idle' ? checkedOutIn(pr) : null
    }

    return new Promise(resolve => {
      const look = async () => {
        const current = runs.value.find(({ id }) => id === run.id) ?? run
        const state = states.value.get(run.id)
        if (isGoing(current, state)) return

        const status = runStatus(current, state)
        const folder = await folderAfter(status)
        // An agent can rest before it's done, as when it only just opened.
        if (!folder && status === 'idle') return

        stop()
        resolve(folder)
      }

      const stop = watch([runs, states], () => void look())
      void look()
    })
  }

  /** Asks how to check the PR out and waits for it. Null when the user decided against it, or it didn't work. */
  async function checkOutFor(action: Action, pr: PullRequest): Promise<string | null> {
    const checkout = await chooseCheckout(action, pr)
    if (!checkout || !(await mayCheckOut(checkout, pr))) return null

    // Only set by now, so a start that the user gave up leaves an earlier one waiting.
    const key = waitingKey(action, pr)
    const token = Symbol(key)
    waiting.set(key, token)
    const run = await startCheckout(checkout, pr)
    const folder = run && (await checkedOutBy(run, checkout.folder, pr))
    if (waiting.get(key) !== token) return null

    waiting.delete(key)
    if (run && !folder) refuse(`${action.name} didn’t start: #${pr.number} isn’t checked out.`)
    return folder
  }

  /** Null when the user decided against it, or the PR couldn't be checked out. */
  async function placeFor(
    action: Action,
    pr: PullRequest,
    { folder: given, readsIn }: StartOptions,
  ): Promise<Place | null> {
    if (given) return { kind: 'works', folder: given }
    if (readsIn !== undefined) return { kind: 'reads', folder: readsIn }

    const reads = isBackgroundPrompt(action)
    const place = await choosePlace(pr, `Where should ${action.name} run?`, { copyWillDo: reads })
    if (!place) return null
    if (reads) return { kind: 'reads', folder: place.folder }

    const found = place.folder ?? (action.checksOutPr ? checkouts.value[pr.repo] : null)
    // Started directly, an earlier one has nothing left to wait for.
    if (found) waiting.delete(waitingKey(action, pr))

    const folder = found ?? (await checkOutFor(action, pr))
    return folder ? { kind: 'works', folder } : null
  }

  /**
   * Starts the action where the PR is checked out, or asks to check it out first. A prompt in the background needs no
   * checkout, as it can read the PR in rvu's copy. Returns the run that's going then, if there is one.
   */
  async function start(action: Action, pr: PullRequest, options: StartOptions = {}): Promise<ActionRun | null> {
    const given = givenTo(action, pr, options)
    const going = runInstead(action, pr, given, options)
    if (going) return showGoing(going)

    const program = programFor(action)
    if (!program.ok) return refuse(program.problem)
    if (!checkouts.value[pr.repo]) return refuse(`Set a checkout for ${pr.repo} to run actions.`)

    const place = await placeFor(action, pr, options)
    if (!place) return null
    // Pressed twice, the first may have started it while this one looked for the folder.
    const meanwhile = runInstead(action, pr, given, options)
    if (meanwhile) return showGoing(meanwhile)

    const run = newRun(action, program, pr, given, place.folder, options.inspection)
    const sessionId = crypto.randomUUID()
    const knowsSession = usesVariable(program.command, 'RVU_SESSION_ID')
    return launch(run, pr, async begin => {
      const items = await readItems(given.items, pr)
      const startIn = (folder: string, at: AgentFolder | null) =>
        begin({
          folder,
          code: at && at.code,
          items: items.map(item => item.ref),
          agent: run.agent && { ...run.agent, sessionId: knowsSession ? sessionId : null },
          sessionId,
          ...inputFor(action, { pr, note: given.note, items, inspection: options.inspection }, at),
        })

      if (place.kind === 'works') await startIn(place.folder, null)
      else await inAgentFolder(pr, place.folder, at => startIn(at.folder, at))
    })
  }

  /** The ways to check the PR out: the main checkout first, a new worktree, then the user's own actions. */
  function checkoutsOn(pr: PullRequest): Checkout[] {
    const folder = checkouts.value[pr.repo]
    if (!folder) return []

    const { main, worktree } = builtInCheckouts(pr, folder, providerOf(pr.repo))
    const own = actionsForRepo(actions.value, pr.repo).filter(action => action.checksOutPr)
    return [main, worktree, ...own.map(action => ({ action, folder: null }))]
  }

  /** Asks before another branch takes the place of the one that runs are working on. */
  async function maySwitchBranch(folder: string, repo: string): Promise<boolean> {
    const path = gitPath(folder, repo)
    const isThere = (run: ActionRun) => run.folder !== null && gitPath(run.folder, repo) === path
    const going = runs.value.filter(run => isThere(run) && isGoing(run, states.value.get(run.id)))
    if (!going.length) return true

    return confirm({
      title: `Switch the branch in ${folderName(folder)}?`,
      description: 'Still going in that folder:',
      details: going.map(run => `${run.actionName} on #${prNumberOf(run.prKey)}`),
      confirm: 'Switch',
    })
  }

  /** Whether the user agrees to it, as the one to the main checkout can switch a branch that's in use. */
  async function mayCheckOut({ action, folder }: Checkout, pr: PullRequest): Promise<boolean> {
    const switchesBranch = folder !== null && folder === checkouts.value[pr.repo] && !goingRuns(action, pr).length
    return !switchesBranch || maySwitchBranch(folder, pr.repo)
  }

  /** The user's own start where any action that checks the PR out does, and rvu's in the main checkout. */
  const startCheckout = ({ action, folder }: Checkout, pr: PullRequest) =>
    start(action, pr, folder === null ? {} : { folder: checkouts.value[pr.repo] })

  /** Checks the PR out in a run of its own, or shows the one already doing so. */
  const checkOut = async (checkout: Checkout, pr: PullRequest): Promise<ActionRun | null> =>
    (await mayCheckOut(checkout, pr)) ? startCheckout(checkout, pr) : null

  const definedAction = (run: ActionRun) =>
    [...actions.value, TERMINAL_ACTION].find(action => action.id === run.actionId)

  /** A deleted prompt can't: its run only kept the agent's command. */
  const canRunAgain = (run: ActionRun): boolean => definedAction(run) !== undefined || run.agent === null

  /** The action as it's defined now, so a fixed command takes effect, or as it ran if it's gone. */
  async function runAgain(run: ActionRun) {
    const pr = snapshots.value.get(run.prKey)?.pr
    if (!pr) {
      refuse('That PR isn’t stored any more, so it can’t run again.')
      return
    }

    const builtIn = checkoutsOn(pr).find(({ action, folder }) => folder !== null && action.id === run.actionId)
    if (builtIn) {
      await checkOut(builtIn, pr)
      return
    }

    await start(definedAction(run) ?? actionOfRun(run), pr, { note: run.note, items: run.items, fresh: true })
  }

  return { actionsOn, itemsOn, start, runAgain, canRunAgain, checkoutsOn, checkOut }
}
