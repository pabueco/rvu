import type { LiveRun } from '@core/actions/run'
import type { PipedSpec, RunEnded, RunSpec, RunStateCode } from '~/platform/runs'

/**
 * What Rust knows about runs: the ones it started, which of them are still going, and
 * what became of them. It outlives the app's restarts, as the host process does.
 * The runs mock calls these through `currentWorld()`, which fallow doesn't follow.
 */
export class FakeRuns {
  started: RunSpec[] = []
  /** The ones without a terminal. */
  startedPiped: PipedSpec[] = []
  /** What `runsList` returns. */
  live: LiveRun[] = []
  /** What the app wrote into each run's folder, by run id. */
  dirs = new Map<string, Record<string, string>>()
  /** The ids kept each time the app pruned. */
  pruned: string[][] = []
  cancelled: string[] = []
  private listener: ((ended: RunEnded) => void) | null = null
  private stateListener: ((state: RunStateCode) => void) | null = null
  private startError: Error | null = null
  private heldStart: Promise<void> | null = null

  /** The next start fails, as when the folder is gone. */
  failStart(error: Error) {
    this.startError = error
  }

  /** The next start waits until the returned function is called, as the first one does for the login environment. */
  holdStart(): () => void {
    let release = () => {}
    this.heldStart = new Promise<void>(resolve => {
      release = resolve
    })
    return release
  }

  /** The process ends. The app hears of it if it's listening. */
  end(runId: string, exitCode: number | null, signal: string | null = null) {
    this.live = this.live.map(run => (run.runId === runId ? { ...run, running: false, exitCode, signal } : run))
    this.listener?.({ runId, exitCode, signal })
  }

  /** The program prints a state code. The app hears of it if it's listening. */
  report(runId: string, code: string) {
    this.live = this.live.map(run => (run.runId === runId ? { ...run, state: code } : run))
    this.stateListener?.({ runId, code })
  }

  /**
   * Quitting or updating rvu stops every run while the app still listens, then ends the host. The app hears nothing
   * of these ends, as `cancel_all` in `runs.rs` has it.
   */
  quit() {
    this.live = []
  }

  /** The app is gone, so run endings reach nobody until the next one listens. */
  // fallow-ignore-next-line unused-class-member
  stopListening() {
    this.listener = null
    this.stateListener = null
  }

  // fallow-ignore-next-line unused-class-member
  async start(spec: RunSpec) {
    await this.spawn(spec.runId)
    this.started.push(structuredClone(spec))
  }

  // fallow-ignore-next-line unused-class-member
  async startPiped(spec: PipedSpec) {
    await this.spawn(spec.runId)
    this.startedPiped.push(structuredClone(spec))
  }

  private async spawn(runId: string) {
    const held = this.heldStart
    this.heldStart = null
    await held
    if (this.startError) {
      const error = this.startError
      this.startError = null
      throw error
    }
    this.live.push({ runId, running: true, exitCode: null, signal: null, state: null })
  }

  /** Stopping a process is how it ends, by a signal and without an exit code. */
  // fallow-ignore-next-line unused-class-member
  cancel(runId: string) {
    this.cancelled.push(runId)
    this.end(runId, null, 'SIGTERM')
  }

  /** Gives the folder's path, as Rust does. */
  // fallow-ignore-next-line unused-class-member
  writeDir(runId: string, files: Record<string, string>): string {
    this.dirs.set(runId, { ...files })
    return `/data/agent-runs/${runId}`
  }

  // fallow-ignore-next-line unused-class-member
  prune(keep: string[]) {
    this.pruned.push([...keep])
  }

  /** Only the newest registration hears of endings: an earlier one belongs to an app that quit. */
  // fallow-ignore-next-line unused-class-member
  listen(handler: (ended: RunEnded) => void) {
    this.listener = handler
  }

  // fallow-ignore-next-line unused-class-member
  listenToState(handler: (state: RunStateCode) => void) {
    this.stateListener = handler
  }
}
