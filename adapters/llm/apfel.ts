import { LlmError, type LlmProvider, type LlmStatus } from '@core/llm/provider'

/** One finished run of the `apfel` CLI. */
export interface ApfelRun {
  /** Null when it was killed. */
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
}

/** How the provider reaches `apfel`, so it's testable without the app or the CLI. */
export interface ApfelTransport {
  /** `apfel --model-info`, or null when `apfel` isn't installed. */
  modelInfo(): Promise<ApfelRun | null>
  generate(request: { system: string; prompt: string; maxTokens: number }): Promise<ApfelRun | null>
}

export const INSTALL_HINT = 'Install it with: brew install apfel'
const TURN_ON_HINT =
  'Turn on Apple Intelligence in System Settings > Apple Intelligence & Siri. It needs macOS 26 or later on Apple Silicon.'

// From `apfel --help`, checked against real runs of 1.16.0.
const EXIT_GUARDRAIL = 3
const EXIT_CONTEXT_OVERFLOW = 4
const EXIT_UNAVAILABLE = 5

/** `apfel` puts the reason on stderr as "error: [kind] message". */
const errorMessage = (run: ApfelRun) => run.stderr.trim().replace(/^error:\s*/, '') || `apfel exited with ${run.code}`

function toError(run: ApfelRun): LlmError {
  if (run.timedOut) return new LlmError('timeout', 'The model took too long to answer.')
  switch (run.code) {
    case EXIT_GUARDRAIL:
      return new LlmError('refused', errorMessage(run))
    case EXIT_CONTEXT_OVERFLOW:
      return new LlmError('context_overflow', errorMessage(run))
    case EXIT_UNAVAILABLE:
      return new LlmError('unavailable', TURN_ON_HINT)
    default:
      return new LlmError('failed', errorMessage(run))
  }
}

export function apfelProvider(transport: ApfelTransport): LlmProvider {
  return {
    id: 'apfel',
    label: 'Apple on-device',

    async status(): Promise<LlmStatus> {
      const run = await transport.modelInfo()
      if (!run) return { kind: 'not_installed', hint: INSTALL_HINT }
      if (run.code === 0 && /available:\s*yes/i.test(run.stdout)) return { kind: 'ready' }
      if (run.code === 0 || run.code === EXIT_UNAVAILABLE) return { kind: 'unavailable', reason: TURN_ON_HINT }
      return { kind: 'unavailable', reason: errorMessage(run) }
    },

    async generate(request) {
      const run = await transport.generate(request)
      if (!run) throw new LlmError('unavailable', INSTALL_HINT)
      if (run.timedOut || run.code !== 0) throw toError(run)
      return run.stdout.trim()
    },
  }
}
