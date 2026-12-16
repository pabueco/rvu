import {
  actionProblem,
  actionsForRepo,
  agentFor,
  takesItems,
  takesNote,
  type Action,
  type CommandAction,
} from '@core/actions/action'
import { itemsText, promptText } from '@core/actions/agentText'
import { builtInCheckouts, type Checkout } from '@core/actions/checkouts'
import { usesVariable } from '@core/actions/env'
import { pickableItems, type ItemRef, type PickableItem } from '@core/actions/items'
import { isRunning, type ActionRun, type NewRun, type StartOptions } from '@core/actions/run'
import { isGoing, runStatus, type RunStatus } from '@core/actions/runState'
import type { TerminalSession } from '@core/actions/session'
import type { Agent } from '@core/agents/agent'
import { threadForAgent } from '@core/domain/threadForAgent'
import type { PullRequest } from '@core/domain/types'
import { folderName, trimEndSlash } from '@core/domain/worktrees'
import { prNumberOf } from '@core/views/runList'
import type { WatchSource } from 'vue'
import { useActionRuns } from './useActionRuns'
import { useAgentFindings } from './useAgentFindings'
import { useAppDialogs, type CheckoutRequest } from './useAppDialogs'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'
import { whenReady } from './workspace/services'

/**
 * The starts whose run isn't listed yet, by PR and action, each with the id its run gets: finding the
 * folder and reading the items takes a moment.
 */
const preparing = shallowRef<ReadonlyMap<string, Promise<string | null>>>(new Map())

const startKey = (action: Action, pr: PullRequest) => `${pr.key} ${action.id}`

function donePreparing(key: string) {
  preparing.value = new Map([...preparing.value].filter(([other]) => other !== key))
}

/** An action whose PR is being checked out. */
interface WaitingAction extends CheckoutRequest {
  /** The run that checks it out. */
  runId: string
  /** Where that ends up, as in `Checkout`. */
  folder: string | null
  /** Counts up with each request, as checkouts don't start in the order they're asked for. */
  order: number
}

let requests = 0

/** One per action and PR. Not stored, so quitting or reloading the page forgets them. */
let waiting: readonly WaitingAction[] = []

const waitingFor = (key: string) => waiting.find(({ action, pr }) => startKey(action, pr) === key)

function stopWaiting(key: string) {
  waiting = waiting.filter(({ action, pr }) => startKey(action, pr) !== key)
}

/** Forgets the starts that are on their way. */
export function resetPrActions() {
  preparing.value = new Map()
  waiting = []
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

/** The command that starts an action, and the agent behind it for a prompt. */
interface Program {
  command: string
  agent: Agent | null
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

let initialized = false

/** Looks at the waiting actions whenever their checkouts may have changed. */
function init(checkoutRuns: WatchSource[], startWaiting: () => void) {
  if (initialized) return
  initialized = true
  whenReady(() => void watch(checkoutRuns, startWaiting))
}

/** What can run on a PR, and the one way to start it. */
export function usePrActions() {
  const { actions, agents, defaultAgentId, checkouts } = usePreferences()
  const { snapshots, findThread, threadsOfPr, providerOf } = useWorkspace()
  const { findingOf, findingsOf, textForAgent } = useAgentFindings()
  const { runs, states, launch, showGoing } = useActionRuns()
  const { worktrees, checkedOutIn, isOwnCopy } = useWorktrees()
  const { checkoutRequest, confirm } = useAppDialogs()
  const toast = useToast()

  const goingRun = (action: Action, pr: PullRequest) =>
    runs.value.find(run => run.actionId === action.id && run.prKey === pr.key && isGoing(run, states.value.get(run.id)))

  const problemOf = (action: Action) => actionProblem(action, agents.value, defaultAgentId.value)

  const actionsOn = (pr: PullRequest): PrAction[] =>
    actionsForRepo(actions.value, pr.repo).map(action => ({
      action,
      going: preparing.value.has(startKey(action, pr)) || goingRun(action, pr) !== undefined,
      problem: problemOf(action),
    }))

  const itemsOn = (pr: PullRequest): PickableItem[] => pickableItems(threadsOfPr(pr.key), findingsOf(pr.key))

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

  function programOf(action: Action): Program | null {
    if (action.does === 'command') return { command: action.command, agent: null }

    const agent = agentFor(action, agents.value, defaultAgentId.value)
    return agent?.terminalStartCommand ? { command: agent.terminalStartCommand, agent } : null
  }

  /** The comment or finding as it reads now. Null once it's gone. */
  async function textOf(ref: ItemRef, pr: PullRequest): Promise<string | null> {
    if (ref.kind === 'comment') {
      const view = findThread(ref.key)
      return view && threadForAgent(view)
    }

    const finding = findingOf(pr.key, ref.key)
    return finding && textForAgent(finding, pr)
  }

  /** The run in that folder, and what it's started with, once the items are read. */
  async function prepare(folder: string, action: Action, program: Program, pr: PullRequest, { note, items }: Given) {
    const read = await Promise.all(items.map(async ref => ({ ref, text: await textOf(ref, pr) })))
    const found = read.flatMap(({ ref, text }) => (text === null ? [] : [{ ref, text }]))
    const texts = found.map(item => item.text)

    const { command, agent } = program
    const sessionId = crypto.randomUUID()
    const knowsSession = usesVariable(command, 'RVU_SESSION_ID')
    const run: NewRun & { folder: string } = {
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
    }
    const env: Record<string, string> =
      action.does === 'prompt'
        ? { RVU_PROMPT: promptText({ prompt: action.prompt, pr, note, items: texts }) }
        : { RVU_ITEMS: itemsText(texts), RVU_NOTE: note }

    return { run, env, sessionId }
  }

  const refuse = (title: string) => toast.add({ title, color: 'error' })

  /**
   * Starts the action in the folder, or without one where the PR is checked out, or asks to check it out first. One
   * that's already going on the PR is shown instead, unless the viewer wrote a note or asked for another. While one
   * gets ready, this starts no other. Returns the id of the run that's going then, if there is one.
   */
  async function startIn(
    knownFolder: string | null,
    action: Action,
    pr: PullRequest,
    options: StartOptions,
  ): Promise<string | null> {
    const key = startKey(action, pr)
    const underway = preparing.value.get(key)
    if (underway) return underway

    const given = givenTo(action, pr, options)
    const going = goingRun(action, pr)
    if (going && !given.note && !options.fresh) {
      showGoing(going)
      return going.id
    }

    const program = programOf(action)
    if (!program) {
      refuse(problemOf(action) ?? `Couldn’t start ${action.name}.`)
      return null
    }

    const checkout = checkouts.value[pr.repo]
    if (!checkout) {
      refuse(`Set a checkout for ${pr.repo} to run actions.`)
      return null
    }

    const prepareAndLaunch = async (): Promise<string | null> => {
      let prepared: Awaited<ReturnType<typeof prepare>>
      try {
        const folder = knownFolder ?? (await checkedOutIn(pr)) ?? (action.checksOutPr ? checkout : null)
        if (!folder) {
          checkoutRequest.value = { pr, action, options: { ...options, ...given } }
          return null
        }
        prepared = await prepare(folder, action, program, pr, given)
      } finally {
        donePreparing(key)
      }

      // Started directly, it has nothing left to wait for.
      stopWaiting(key)
      // Lists the run before it awaits anything, so it's going from here on.
      return launch(prepared.run, pr, { env: prepared.env, sessionId: prepared.sessionId })
    }

    // Getting ready always takes a moment, so this is marked before it's done.
    const started = prepareAndLaunch()
    preparing.value = new Map(preparing.value).set(key, started)
    return started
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

  /** The folder as `git` prints it: for the main checkout, that can differ from the path in Settings, as links are resolved. */
  function gitPath(folder: string, repo: string): string {
    const path = trimEndSlash(folder)
    const checkout = checkouts.value[repo]
    const main = worktrees.value[repo]?.find(worktree => worktree.isMain)
    return main && checkout && path === trimEndSlash(checkout) ? main.path : path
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

  /** Checks the PR out in a run of its own. `next` starts once that's done. */
  async function checkOut(checkout: Checkout, pr: PullRequest, next?: Omit<CheckoutRequest, 'pr'>) {
    if (!next) {
      await startCheckout(checkout, pr)
      return
    }

    const order = ++requests
    const runId = await startCheckout(checkout, pr)
    if (!runId) return

    // Asked for again, the action still waits once, with what it was given last. That may have been meanwhile.
    const key = startKey(next.action, pr)
    if ((waitingFor(key)?.order ?? 0) > order) return

    const one: WaitingAction = { ...next, pr, runId, folder: checkout.folder, order }
    stopWaiting(key)
    waiting = [...waiting, one]
    // The run may have ended by now, as when it couldn't start.
    await startAfterCheckout(one)
  }

  /** Where the PR is by now. Null after a checkout that didn't work, whatever it left behind. */
  async function checkedOutAfter(status: RunStatus, { pr, folder }: WaitingAction): Promise<string | null> {
    if (status === 'succeeded') return folder ?? checkedOutIn(pr)
    return status === 'idle' ? checkedOutIn(pr) : null
  }

  /** Starts the action once its PR is checked out, or says that it won't be. Until then it keeps waiting. */
  async function startAfterCheckout(one: WaitingAction) {
    const { action, pr, options } = one
    const run = runs.value.find(({ id }) => id === one.runId)
    const state = states.value.get(one.runId)
    if (!run || isGoing(run, state)) return

    const status = runStatus(run, state)
    const folder = await checkedOutAfter(status, one)
    // An agent can rest before it's done, as when it only just opened.
    if (!folder && status === 'idle') return

    // Another look may have settled it while the folder was looked up.
    if (!waiting.includes(one)) return
    stopWaiting(startKey(action, pr))

    if (folder) await startIn(folder, action, pr, options)
    else refuse(`${action.name} didn’t start: #${pr.number} isn’t checked out.`)
  }

  init([runs, states], () => {
    for (const one of waiting) void startAfterCheckout(one)
  })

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

  /** Asks before a session goes on in a folder of the viewer's that has another branch by now. */
  async function mayContinueIn({ folder, run }: TerminalSession, pr: PullRequest): Promise<boolean> {
    // rvu's copy has no branch, and an action that checks the PR out started on another one.
    if (isOwnCopy(folder) || (run && definedAction(run)?.checksOutPr)) return true
    if ((await checkedOutIn(pr)) === gitPath(folder, pr.repo)) return true

    return confirm({
      title: `${folderName(folder)} is on another branch now`,
      description: 'Continue there anyway?',
      confirm: 'Continue',
    })
  }

  /**
   * Goes on with an agent's session in the run panel, in the folder it ran in, or shows it when it's still open
   * there. False when the viewer decided against it, or it couldn't start.
   */
  async function continueSession(session: TerminalSession): Promise<boolean> {
    const { agent, command, folder, prKey, name, run } = session
    const pr = snapshots.value.get(prKey)?.pr
    if (!pr) {
      refuse('That PR isn’t stored any more, so its session can’t continue.')
      return false
    }

    const openRun = () => runs.value.find(other => isRunning(other) && other.agent?.sessionId === agent.sessionId)
    if (!openRun() && !(await mayContinueIn(session, pr))) return false

    // Looked up again, as a second click may have started it meanwhile.
    const open = openRun()
    if (open) {
      showGoing(open)
      return true
    }

    const continued: NewRun & { folder: string } = {
      actionId: run?.actionId ?? 'session',
      actionName: name,
      command,
      mode: 'terminal',
      prKey,
      prTitle: pr.title,
      folder,
      agent,
      note: run?.note ?? '',
      items: run?.items ?? [],
    }
    const runId = await launch(continued, pr, { env: {}, sessionId: agent.sessionId })
    return runs.value.some(({ id, end }) => id === runId && end === null)
  }

  return { actionsOn, itemsOn, start, runAgain, canRunAgain, continueSession, checkoutsOn, checkOut }
}
