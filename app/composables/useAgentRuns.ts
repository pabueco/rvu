import { BACKGROUND_ENV, prEnv } from '@core/actions/env'
import { changedLines, type ChangedLines } from '@core/agents/diff'
import { mcpConfig, type McpTool, type ToolCall, type ToolReply } from '@core/agents/mcp'
import type { Version } from '@core/agents/regions'
import { prDataFiles, type PrData } from '@core/agents/runFolder'
import { agentEnv } from '@core/agents/variables'
import type { FileChange } from '@core/domain/prFiles'
import type { PullRequest } from '@core/domain/types'
import { errorText } from '~/lib/errorText'
import {
  agentRunCancel,
  agentRunDirWrite,
  agentRunOutput,
  agentRunStart,
  agentWorktreePrepare,
  agentWorktreeRemove,
  agentWorktreesList,
  mcpClose,
  mcpOpen,
  mcpPort,
  mcpReply,
  onAgentRunEnded,
  onMcpCall,
} from '~/platform/agents'
import type { RunEnded } from '~/platform/runs'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { historyOf } from './workspace/history'
import { whenReady } from './workspace/services'
import { stackContaining } from './workspace/views'

/** Where a run works: rvu's worktree of the PR, at the head it's at, and the diff from the merge base. */
export interface RunSetup {
  runId: string
  pr: PullRequest
  worktree: string
  base: string
  head: string
  files: FileChange[]
  changed: ChangedLines
}

export interface AgentLaunch {
  command: string
  sessionId: string
  /** Built once the run folder exists, as it names it. */
  prompt: (runDir: string) => string
  /** Added to the PR's data in the run folder. */
  files: Record<string, string>
  tools: McpTool[]
  onCall: (call: ToolCall) => Promise<ToolReply>
  onEnd: (end: { exitCode: number | null; stopped: boolean }) => void
}

/** A run this page started that hasn't ended. */
interface LiveRun {
  prKey: string
  token: string
  onCall: AgentLaunch['onCall']
  onEnd: AgentLaunch['onEnd']
  /** Asked to stop, so its end isn't the agent's own doing. */
  stopping: boolean
}

const RUN_OVER: ToolReply = { text: 'This run is over.', isError: true }

const { checkouts } = usePreferences()

const live = new Map<string, LiveRun>()

const runningOn = (prKey: string) => [...live.values()].some(run => run.prKey === prKey)

export const needsCheckout = (repo: string) => `Needs a local checkout of ${repo}`

/** 32 random bytes as hex: the run's MCP URL is all an agent needs to call rvu's tools. */
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Throws an Error whose message is for the user, e.g. "Needs a local checkout of o/r". */
async function prepareRun(pr: PullRequest): Promise<RunSetup> {
  const checkout = checkouts.value[pr.repo]
  if (!checkout) throw new Error(needsCheckout(pr.repo))

  const history = historyOf(pr.repo)
  await history.ensure([pr.headOid, pr.baseOid])
  // A run that's going works where the worktree is, so it only moves to the PR's head when none is.
  const worktree = await agentWorktreePrepare(checkout, pr.repo, pr.number, pr.headOid, !runningOn(pr.key))
  const base = await history.mergeBase(pr.baseOid, worktree.head)
  const files = await history.diff(base, worktree.head)

  return {
    runId: crypto.randomUUID(),
    pr,
    worktree: worktree.path,
    base,
    head: worktree.head,
    files,
    changed: changedLines(files),
  }
}

/** What the run folder says about the PR, from the local data. */
function prData({ pr, base, head, files }: RunSetup): PrData {
  const { snapshots, threads, viewer } = useWorkspace()
  const description = snapshots.value.get(pr.key)?.events.find(event => event.kind === 'description')
  const stack = stackContaining(pr.key)

  return {
    pr,
    description: description?.body ?? null,
    stack: stack ? stack.members.map(member => member.pr.number).reverse() : null,
    base,
    head,
    files,
    threads: threads.value.filter(view => view.pr.key === pr.key),
    viewer: viewer.value?.login ?? '',
  }
}

async function launchRun(setup: RunSetup, launch: AgentLaunch): Promise<void> {
  const { runId, pr } = setup
  const token = newToken()
  const mcpUrl = `http://127.0.0.1:${await mcpPort()}/mcp/${token}`
  const runDir = await agentRunDirWrite(runId, {
    ...prDataFiles(prData(setup)),
    ...launch.files,
    'mcp.json': mcpConfig(mcpUrl),
  })

  await mcpOpen(token, runId, launch.tools)
  // Before it starts, so neither its first call nor a quick end can come too early.
  live.set(runId, { prKey: pr.key, token, onCall: launch.onCall, onEnd: launch.onEnd, stopping: false })
  try {
    await agentRunStart({
      runId,
      command: launch.command,
      cwd: setup.worktree,
      env: {
        ...prEnv(pr),
        ...BACKGROUND_ENV,
        ...agentEnv({ sessionId: launch.sessionId, mcpUrl, mcpConfig: `${runDir}/mcp.json`, runDir }),
      },
      stdin: launch.prompt(runDir),
    })
  } catch (e) {
    live.delete(runId)
    await mcpClose(token)
    throw e
  }
}

async function stopRun(runId: string): Promise<void> {
  const run = live.get(runId)
  if (run) run.stopping = true
  await agentRunCancel(runId)
}

async function fileAt(
  setup: Pick<RunSetup, 'pr' | 'base' | 'head'>,
  path: string,
  at: Version,
): Promise<string | null> {
  return historyOf(setup.pr.repo).fileText(at === 'base' ? setup.base : setup.head, path)
}

/** Routes the call to its run. A failure goes back as an error the agent can read, so it isn't left waiting. */
async function answerCall(call: ToolCall) {
  const run = live.get(call.runId)
  let reply = RUN_OVER
  try {
    if (run) reply = await run.onCall(call)
  } catch (e) {
    reply = { text: errorText(e), isError: true }
  }
  await mcpReply(call.callId, reply)
}

async function onEnded({ runId, exitCode }: RunEnded) {
  const run = live.get(runId)
  if (!run) return

  live.delete(runId)
  await mcpClose(run.token)
  run.onEnd({ exitCode, stopped: run.stopping })
  cleanUpWorktrees()
}

/** rvu's worktrees of PRs that closed or are gone, unless a run on the PR is still going. */
async function removeFinishedWorktrees() {
  const { snapshots } = useWorkspace()
  for (const { repo, number } of await agentWorktreesList()) {
    const prKey = `${repo}#${number}`
    const checkout = checkouts.value[repo]
    if (!checkout || runningOn(prKey) || snapshots.value.get(prKey)?.pr.status === 'open') continue

    await agentWorktreeRemove(checkout, repo, number)
  }
}

function cleanUpWorktrees() {
  removeFinishedWorktrees().catch((e: unknown) => console.error('Couldn’t remove an agent worktree', e))
}

/** The PRs that aren't open, as one value that changes only when the set does. */
const closedPrs = computed(() =>
  [...useWorkspace().snapshots.value.values()]
    .filter(snapshot => snapshot.pr.status !== 'open')
    .map(snapshot => snapshot.pr.key)
    .sort()
    .join(' '),
)

async function listen() {
  await onMcpCall(call => void answerCall(call))
  await onAgentRunEnded(ended => void onEnded(ended))
  cleanUpWorktrees()
  watch(closedPrs, cleanUpWorktrees)
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(listen)
}

/** How an agent's run happens: the worktree, the run folder, the MCP token and the process. */
export function useAgentRuns() {
  init()
  return { prepareRun, launchRun, stopRun, runOutput: agentRunOutput, fileAt }
}
