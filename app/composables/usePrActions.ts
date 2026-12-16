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
import { usesVariable } from '@core/actions/env'
import { pickableItems, type ItemRef, type PickableItem } from '@core/actions/items'
import type { ActionRun, NewRun, StartOptions } from '@core/actions/run'
import { isGoing } from '@core/actions/runState'
import type { Agent } from '@core/agents/agent'
import { threadForAgent } from '@core/domain/threadForAgent'
import type { PullRequest } from '@core/domain/types'
import { useActionRuns } from './useActionRuns'
import { useAgentFindings } from './useAgentFindings'
import { useAppDialogs } from './useAppDialogs'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'

/** The starts whose run isn't listed yet, by PR and action: finding the folder and reading the items takes a moment. */
const preparing = shallowRef<ReadonlySet<string>>(new Set())

const startKey = (action: Action, pr: PullRequest) => `${pr.key} ${action.id}`

function setPreparing(key: string, isPreparing: boolean) {
  const next = new Set(preparing.value)
  if (isPreparing) next.add(key)
  else next.delete(key)
  preparing.value = next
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

/** What can run on a PR, and the one way to start it. */
export function usePrActions() {
  const { actions, agents, defaultAgentId, checkouts } = usePreferences()
  const { snapshots, findThread, threadsOfPr } = useWorkspace()
  const { findingOf, findingsOf, textForAgent } = useAgentFindings()
  const { runs, states, launch, showGoing } = useActionRuns()
  const { checkedOutIn } = useWorktrees()
  const { checkoutRequest } = useAppDialogs()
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
   * Starts the action where the PR is checked out, or asks to check it out first. One that's already going on the
   * PR is shown instead, unless the viewer wrote a note or asked for another. While one gets ready, this does nothing.
   */
  async function start(action: Action, pr: PullRequest, options: StartOptions = {}) {
    const key = startKey(action, pr)
    if (preparing.value.has(key)) return

    const given = givenTo(action, pr, options)
    const going = goingRun(action, pr)
    if (going && !given.note && !options.fresh) {
      showGoing(going)
      return
    }

    const program = programOf(action)
    if (!program) {
      refuse(problemOf(action) ?? `Couldn’t start ${action.name}.`)
      return
    }

    const checkout = checkouts.value[pr.repo]
    if (!checkout) {
      refuse(`Set a checkout for ${pr.repo} to run actions.`)
      return
    }

    let prepared: Awaited<ReturnType<typeof prepare>>
    setPreparing(key, true)
    try {
      const folder = (await checkedOutIn(pr)) ?? (action.checksOutPr ? checkout : null)
      if (!folder) {
        checkoutRequest.value = { pr, action, options: { ...options, ...given } }
        return
      }
      prepared = await prepare(folder, action, program, pr, given)
    } finally {
      setPreparing(key, false)
    }

    // Lists the run before it awaits anything, so it's going from here on.
    await launch(prepared.run, pr, { env: prepared.env, sessionId: prepared.sessionId })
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

    await start(definedAction(run) ?? actionOfRun(run), pr, { note: run.note, items: run.items, fresh: true })
  }

  return { preparing, actionsOn, itemsOn, start, runAgain, canRunAgain }
}
