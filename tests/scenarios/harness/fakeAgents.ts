import type { McpTool, ToolCall, ToolReply } from '@core/agents/mcp'
import type { AgentRunSpec, AgentWorktree } from '~/platform/agents'
import type { RunEnded } from '~/platform/runs'

/**
 * What Rust knows about agents: rvu's own worktrees, kept by `repo#number`, the runs, their
 * folders and MCP tokens, and what the app asked of them. It outlives the app's restarts, as the
 * host process does. The agents mock calls these through `currentWorld()`, which fallow doesn't follow.
 */
export class FakeAgents {
  root = '/data/worktrees'
  // fallow-ignore-next-line unused-class-member
  port = 4319
  worktrees = new Map<string, AgentWorktree>()
  prepared: { repo: string; number: number; head: string; moveToHead: boolean }[] = []
  removed: string[] = []
  /** The folders the app took a snapshot of. */
  snapshots: string[] = []
  /** The commit the next snapshot makes, which the fake history should have. Without one, the folder's HEAD. */
  nextSnapshot: string | null = null
  started: AgentRunSpec[] = []
  /** What the app wrote into each run's folder, by run id. */
  runDirs = new Map<string, Record<string, string>>()
  /** The MCP tokens that are open, and the run and tools each serves. */
  open = new Map<string, { runId: string; tools: McpTool[] }>()
  cancelled: string[] = []
  /** The run ids kept each time the app pruned the run folders. */
  pruned: string[][] = []
  private endListener: ((ended: RunEnded) => void) | null = null
  private callListener: ((call: ToolCall) => void) | null = null
  private readonly waitingCalls = new Map<string, (reply: ToolReply) => void>()
  private callCount = 0
  private heldPrepare: Promise<void> | null = null
  private heldSnapshot: Promise<void> | null = null

  /** The next prepare waits until the returned function is called, as a slow `worktree add` does. */
  holdPrepare(): () => void {
    let release = () => {}
    this.heldPrepare = new Promise<void>(resolve => {
      release = resolve
    })
    return release
  }

  /** The next snapshot waits until the returned function is called, as one of a big folder does. */
  // fallow-ignore-next-line unused-class-member
  holdSnapshot(): () => void {
    let release = () => {}
    this.heldSnapshot = new Promise<void>(resolve => {
      release = resolve
    })
    return release
  }

  /** A worktree that's there keeps its head unless told to move. */
  // fallow-ignore-next-line unused-class-member
  async prepare(repo: string, number: number, head: string, moveToHead: boolean): Promise<AgentWorktree> {
    this.prepared.push({ repo, number, head, moveToHead })
    const held = this.heldPrepare
    this.heldPrepare = null
    await held
    const key = `${repo}#${number}`
    const existing = this.worktrees.get(key)
    const worktree = existing && !moveToHead ? existing : { path: `${this.root}/${repo}/${number}`, head }
    this.worktrees.set(key, worktree)
    return { ...worktree }
  }

  /** A folder with nothing uncommitted has its HEAD's files, which a snapshot of it holds. */
  // fallow-ignore-next-line unused-class-member
  async snapshot(folder: string, head: string | null): Promise<string> {
    this.snapshots.push(folder)
    const held = this.heldSnapshot
    this.heldSnapshot = null
    await held
    const commit = this.nextSnapshot ?? head
    if (!commit) throw new Error('fatal: not a git repository (or any of the parent directories): .git')
    return commit
  }

  // fallow-ignore-next-line unused-class-member
  remove(repo: string, number: number) {
    const key = `${repo}#${number}`
    this.removed.push(key)
    this.worktrees.delete(key)
  }

  // fallow-ignore-next-line unused-class-member
  list(): { repo: string; number: number }[] {
    return [...this.worktrees.keys()].map(key => {
      const [repo, number] = key.split('#')
      return { repo: repo!, number: Number(number) }
    })
  }

  // fallow-ignore-next-line unused-class-member
  start(spec: AgentRunSpec) {
    this.started.push(structuredClone(spec))
  }

  // fallow-ignore-next-line unused-class-member
  prune(keep: string[]) {
    this.pruned.push([...keep])
  }

  /** Gives the folder's path, as Rust does. */
  // fallow-ignore-next-line unused-class-member
  writeRunDir(runId: string, files: Record<string, string>): string {
    this.runDirs.set(runId, { ...files })
    return `/data/agent-runs/${runId}`
  }

  // fallow-ignore-next-line unused-class-member
  openToken(token: string, runId: string, tools: McpTool[]) {
    this.open.set(token, { runId, tools: structuredClone(tools) })
  }

  // fallow-ignore-next-line unused-class-member
  close(runId: string) {
    for (const [token, open] of this.open) if (open.runId === runId) this.open.delete(token)
  }

  /**
   * The agent calls one of rvu's tools, as the MCP server forwards it to the app. Resolves with
   * the app's reply. Only a run whose token is open can call, as the server answers 404 otherwise.
   */
  call(runId: string, tool: string, args: unknown, meta: unknown = null): Promise<ToolReply> {
    const listener = this.callListener
    if (!listener) return Promise.reject(new Error('The app is not listening for tool calls'))
    if (![...this.open.values()].some(open => open.runId === runId)) {
      return Promise.reject(new Error(`No token is open for run ${runId}`))
    }

    const callId = `call-${++this.callCount}`
    const reply = new Promise<ToolReply>(resolve => this.waitingCalls.set(callId, resolve))
    listener({ callId, runId, tool, arguments: structuredClone(args), meta })
    return reply
  }

  // fallow-ignore-next-line unused-class-member
  reply(callId: string, reply: ToolReply) {
    this.waitingCalls.get(callId)?.(structuredClone(reply))
    this.waitingCalls.delete(callId)
  }

  /** The agent's process ends. The app hears of it if it's listening. */
  end(runId: string, exitCode: number | null, signal: string | null = null) {
    this.endListener?.({ runId, exitCode, signal })
  }

  /** Stopping a process is how it ends, by a signal and without an exit code. */
  // fallow-ignore-next-line unused-class-member
  cancel(runId: string) {
    this.cancelled.push(runId)
    this.end(runId, null, 'SIGTERM')
  }

  /** Only the newest registrations hear of anything: an earlier one belongs to an app that quit. */
  // fallow-ignore-next-line unused-class-member
  listenForEnds(handler: (ended: RunEnded) => void) {
    this.endListener = handler
  }

  // fallow-ignore-next-line unused-class-member
  listenForCalls(handler: (call: ToolCall) => void) {
    this.callListener = handler
  }

  /** The app is gone, so nothing reaches it until the next one listens. */
  // fallow-ignore-next-line unused-class-member
  stopListening() {
    this.endListener = null
    this.callListener = null
  }
}
