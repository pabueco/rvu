import type { ApfelRun } from '@adapters/llm/apfel'
import type { LlmRequest } from '@core/llm/provider'

/** How the `apfel` tool stands on this machine. */
type ModelStatus = 'ready' | 'not_installed' | 'unavailable'

const run = (code: number, stdout = '', stderr = ''): ApfelRun => ({ code, stdout, stderr, timedOut: false })

// From `apfel --help`: what it exits with when Apple Intelligence is off.
const EXIT_UNAVAILABLE = 5

/**
 * The `apfel` CLI, as the transport the real provider runs on. It answers what's scripted
 * and records what it was asked, so the app's own mapping of exit codes stays under test.
 * The tauri fake calls these through `currentWorld()`, which fallow doesn't follow.
 */
export class FakeLlm {
  /** Without the tool, stack names stay off, which is every scenario's default. */
  status: ModelStatus = 'not_installed'
  /** Every prompt the model was given, in order. */
  prompts: LlmRequest[] = []
  private queued: string[] = []
  private held: (() => void)[] | null = null

  /** The next answers, one each. */
  queue(...replies: string[]) {
    this.queued.push(...replies)
  }

  /** Keeps the model's answers back until `release`, for something to happen while one is running. */
  hold() {
    this.held = []
  }

  release() {
    const waiting = this.held ?? []
    this.held = null
    for (const answer of waiting) answer()
  }

  // fallow-ignore-next-line unused-class-member
  modelInfo(): ApfelRun | null {
    if (this.status === 'not_installed') return null
    return this.status === 'ready' ? run(0, 'available: yes') : run(EXIT_UNAVAILABLE)
  }

  // fallow-ignore-next-line unused-class-member
  generate(request: LlmRequest): ApfelRun | null | Promise<ApfelRun | null> {
    this.prompts.push(request)
    const held = this.held
    if (held) return new Promise(resolve => held.push(() => resolve(this.answer())))
    return this.answer()
  }

  private answer(): ApfelRun | null {
    if (this.status === 'not_installed') return null
    if (this.status === 'unavailable') return run(EXIT_UNAVAILABLE)
    const reply = this.queued.shift()
    return reply === undefined ? run(1, '', 'error: no reply scripted') : run(0, reply)
  }
}
