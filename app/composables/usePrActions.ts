import {
  actionsForRepo,
  isBackgroundPrompt,
  programOf,
  takesItems,
  takesNote,
  type Action,
  type CommandAction,
  type Program,
} from '@core/actions/action'
import { backgroundPromptText, itemsText, promptText, type PickedText } from '@core/actions/agentText'
import { builtInCheckouts, type Checkout } from '@core/actions/checkouts'
import { usesVariable } from '@core/actions/env'
import { pickableItems, type ItemRef, type PickableItem } from '@core/actions/items'
import type { ActionRun, NewRun, StartOptions } from '@core/actions/run'
import { isGoing } from '@core/actions/runState'
import { threadForAgent } from '@core/domain/threadForAgent'
import type { PullRequest } from '@core/domain/types'
import { folderName } from '@core/domain/worktrees'
import { prNumberOf } from '@core/views/runList'
import { checkoutIcon } from '~/lib/actionModes'
import { DEFAULT_ACTIONS } from '~/lib/actionPresets'
import { errorText } from '~/lib/errorText'
import { inAgentFolder, type AgentFolder } from './agentFolders'
import { actionsPreference, defaultActionsAddedPreference } from './preferences/settings'
import { useActionRuns, type LaunchOptions } from './useActionRuns'
import { useAppDialogs } from './useAppDialogs'
import { usePreferences } from './usePreferences'
import { useReports } from './useReports'
import { useRunPlace } from './useRunPlace'
import { useWorkspace } from './useWorkspace'
import { resetWaitingActions, startKey, useWaitingActions } from './useWaitingActions'
import { useWorktrees } from './useWorktrees'
import { whenReady } from './workspace/services'

/** An action that was started and whose run isn't listed yet. */
interface PreparingAction {
  action: Action
  prKey: string
  /** The id its run gets, or null if it doesn't start. */
  runId: Promise<string | null>
}

/**
 * By PR and action: finding the folder and reading the items takes a moment, and fetching the PR and preparing a folder
 * for it can take long.
 */
export const preparing = shallowRef<ReadonlyMap<string, PreparingAction>>(new Map())

function donePreparing(key: string) {
  preparing.value = new Map([...preparing.value].filter(([other]) => other !== key))
}

/** The PR's actions that are getting ready, for the run panel. */
const preparingOn = (prKey: string): Action[] =>
  [...preparing.value.values()].filter(one => one.prKey === prKey).map(({ action }) => action)

/** Forgets the starts that are on their way. */
export function resetPrActions() {
  preparing.value = new Map()
  resetWaitingActions()
}

/** One of the viewer's actions, as it stands on a PR. */
export interface PrAction {
  action: Action
  /** Working or needing the viewer. */
  going: boolean
  /** Why it can't run. */
  problem: string | null
}

/** What an action is given besides the PR. */
interface Given {
  note: string
  items: ItemRef[]
}

/** What starts once the PR is checked out. */
interface NextAction {
  action: Action
  options: StartOptions
}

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
  given: { pr: PullRequest; note: string; items: readonly PickedText[] },
  at: AgentFolder | null,
): Pick<LaunchOptions, 'env' | 'prompt'> {
  if (action.does === 'command') {
    return { env: { RVU_ITEMS: itemsText(given.items), RVU_NOTE: given.note }, prompt: null }
  }

  const task = { ...given, prompt: action.prompt }
  if (!at) return { env: { RVU_PROMPT: promptText(task) }, prompt: null }

  const { description, code, inCopy } = at
  return { env: {}, prompt: backgroundPromptText({ ...task, description, code, inCopy }) }
}

/** Once, for new and existing users alike, beside the actions they have. */
async function addDefaultActions() {
  await defaultActionsAddedPreference.load()
  if (defaultActionsAddedPreference.ref.value) return

  // Not left to the runs, whose load may still be going: saving without the viewer's own would lose them.
  await actionsPreference.load()
  const added = DEFAULT_ACTIONS.map(action => ({ ...action, id: crypto.randomUUID(), repos: null }))
  await actionsPreference.set([...actionsPreference.ref.value, ...added])
  await defaultActionsAddedPreference.set(true)
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(addDefaultActions)
}

/** What can run on a PR, and the one way to start it. */
export function usePrActions() {
  init()
  const { actions, agents, defaultAgentId, checkouts } = usePreferences()
  const { snapshots, findThread, threadsOfPr, providerOf } = useWorkspace()
  const { itemOf, itemsOf, reportsOf, textForAgent } = useReports()
  const { runs, states, launch, showGoing } = useActionRuns()
  const { gitPath } = useWorktrees()
  const { choosePlace } = useRunPlace()
  const { choose, confirm } = useAppDialogs()
  const { waitFor, stopWaiting } = useWaitingActions((folder, action, pr, options) =>
    startIn(folder, action, pr, options),
  )
  const toast = useToast()

  const goingRun = (action: Action, pr: PullRequest) =>
    runs.value.find(run => run.actionId === action.id && run.prKey === pr.key && isGoing(run, states.value.get(run.id)))

  const programFor = (action: Action) => programOf(action, agents.value, defaultAgentId.value)

  const actionsOn = (pr: PullRequest): PrAction[] =>
    actionsForRepo(actions.value, pr.repo).map(action => {
      const program = programFor(action)

      return {
        action,
        going: preparing.value.has(startKey(action, pr)) || goingRun(action, pr) !== undefined,
        problem: program.ok ? null : program.problem,
      }
    })

  const itemsOn = (pr: PullRequest): PickableItem[] =>
    pickableItems(threadsOfPr(pr.key), reportsOf(pr.key), itemsOf(pr.key))

  /** Only what the action takes, so its run doesn't say it got more. */
  function givenTo(action: Action, pr: PullRequest, { note = '', items }: StartOptions): Given {
    const ticked = () =>
      itemsOn(pr)
        .filter(item => item.ticked)
        .map(item => item.ref)

    return {
      note: takesNote(action) ? note.trim() : '',
      items: takesItems(action) ? (items ?? ticked()) : [],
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

  /** The run in that folder, and what it's started with, once the items are read. */
  async function prepare(
    folder: string,
    at: AgentFolder | null,
    action: Action,
    program: Extract<Program, { ok: true }>,
    pr: PullRequest,
    { note, items }: Given,
  ): Promise<{ run: NewRun; options: LaunchOptions }> {
    const read = await Promise.all(items.map(async ref => ({ ref, text: await textOf(ref, pr) })))
    const found = read.flatMap(({ ref, text }) => (text === null ? [] : [{ ref, text }]))

    const { command, agent } = program
    const sessionId = crypto.randomUUID()
    const knowsSession = usesVariable(command, 'RVU_SESSION_ID')
    const run: NewRun = {
      actionId: action.id,
      actionName: action.name,
      command,
      mode: action.mode,
      prKey: pr.key,
      prTitle: pr.title,
      folder,
      agent: agent && { id: agent.id, name: agent.name, sessionId: knowsSession ? sessionId : null },
      note,
      items: found.map(item => item.ref),
      code: at && at.code,
    }

    return { run, options: { sessionId, ...inputFor(action, { pr, note, items: found }, at) } }
  }

  const refuse = (title: string) => toast.add({ title, color: 'error' })

  /**
   * Starts the action in the folder, or without one where the PR is checked out, or asks to check it out first. A
   * prompt in the background needs no checkout, as it can read the PR in rvu's own copy. One that's
   * already going on the PR is shown instead, unless the viewer wrote a note or asked for another. While one gets
   * ready, this starts no other. Returns the id of the run that's going then, if there is one.
   */
  async function startIn(
    knownFolder: string | null,
    action: Action,
    pr: PullRequest,
    options: StartOptions,
  ): Promise<string | null> {
    const key = startKey(action, pr)
    const underway = preparing.value.get(key)
    if (underway) return underway.runId

    const given = givenTo(action, pr, options)
    const going = goingRun(action, pr)
    if (going && !given.note && !options.fresh) {
      showGoing(going)
      return going.id
    }

    const program = programFor(action)
    if (!program.ok) {
      refuse(program.problem)
      return null
    }

    const checkout = checkouts.value[pr.repo]
    if (!checkout) {
      refuse(`Set a checkout for ${pr.repo} to run actions.`)
      return null
    }

    const launchIn = async (folder: string, at: AgentFolder | null): Promise<string | null> => {
      const prepared = await prepare(folder, at, action, program, pr, given)

      donePreparing(key)
      // Started directly, it has nothing left to wait for.
      stopWaiting(key)
      // Lists the run before it awaits anything, so it's going from here on.
      return launch(prepared.run, pr, prepared.options)
    }

    /** Null when it has to be checked out first, or the viewer decided against it. */
    const launchWhereItBelongs = async (): Promise<string | null> => {
      const inBackground = isBackgroundPrompt(action)
      if (knownFolder && !inBackground) return launchIn(knownFolder, null)

      const place = await choosePlace(pr, `Where should ${action.name} run?`, { copyWillDo: inBackground })
      if (!place) return null
      if (inBackground) return inAgentFolder(pr, place.folder, at => launchIn(at.folder, at))

      const folder = place.folder ?? (action.checksOutPr ? checkout : null)
      if (folder) return launchIn(folder, null)

      void askCheckout(pr, { action, options: { ...options, ...given } })
      return null
    }

    const prepareAndLaunch = async (): Promise<string | null> => {
      try {
        const runId = await launchWhereItBelongs()
        if (runId) return runId
      } catch (e) {
        refuse(`Couldn’t start ${action.name}: ${errorText(e)}`)
      }

      donePreparing(key)
      return null
    }

    // Getting ready always takes a moment, so this is marked before it's done.
    const runId = prepareAndLaunch()
    preparing.value = new Map(preparing.value).set(key, { action, prKey: pr.key, runId })
    return runId
  }

  async function start(action: Action, pr: PullRequest, options: StartOptions = {}) {
    await startIn(null, action, pr, options)
  }

  /** The ways to check the PR out: the main checkout first, a new worktree, then the viewer's own actions. */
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

  /** The id of the run that checks the PR out, which is the one already doing so if there is one. */
  async function startCheckout({ action, folder }: Checkout, pr: PullRequest): Promise<string | null> {
    // The viewer's own starts where any action that checks the PR out does.
    if (folder === null) return startIn(null, action, pr, {})

    const main = checkouts.value[pr.repo] ?? null
    const switchesBranch = folder === main && !goingRun(action, pr)
    if (switchesBranch && !(await maySwitchBranch(folder, pr.repo))) return null

    return startIn(main, action, pr, {})
  }

  /** Asks how to check the PR out, for an action that can only start once it is. */
  async function askCheckout(pr: PullRequest, next: NextAction) {
    const checkout = await choose({
      title: `Check out #${pr.number} first`,
      description: `“${next.action.name}” starts when that’s done.`,
      choices: checkoutsOn(pr).map(one => ({
        label: one.action.name,
        icon: checkoutIcon(one),
        folder: one.folder === null ? undefined : folderName(one.folder),
        value: one,
      })),
    })
    if (checkout) await checkOut(checkout, pr, next)
  }

  /** Checks the PR out in a run of its own. `next` starts once that's done. */
  async function checkOut(checkout: Checkout, pr: PullRequest, next?: NextAction) {
    if (!next) {
      await startCheckout(checkout, pr)
      return
    }

    const runId = await startCheckout(checkout, pr)
    if (!runId) return

    await waitFor({ ...next, pr, runId, folder: checkout.folder })
  }

  const definedAction = (run: ActionRun) => actions.value.find(action => action.id === run.actionId)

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

  return { actionsOn, itemsOn, preparingOn, start, runAgain, canRunAgain, checkoutsOn, checkOut }
}
