/** One language model, on this machine or elsewhere. Features never see this directly. */
export interface LlmProvider {
  id: string
  label: string
  status(): Promise<LlmStatus>
  /** Rejects with an `LlmError`. */
  generate(request: LlmRequest): Promise<string>
}

export type LlmStatus =
  | { kind: 'ready' }
  /** The tool isn't there. `hint` says how to get it. */
  | { kind: 'not_installed'; hint: string }
  /** The tool is there, but it can't run right now. */
  | { kind: 'unavailable'; reason: string }

export interface LlmRequest {
  system: string
  prompt: string
  maxTokens: number
}

export type LlmErrorKind =
  | 'unavailable'
  | 'context_overflow'
  /** The model's safety rules blocked it, which can happen to harmless text. */
  | 'refused'
  | 'timeout'
  | 'cancelled'
  | 'failed'

export class LlmError extends Error {
  constructor(
    public readonly kind: LlmErrorKind,
    message: string,
  ) {
    super(message)
    this.name = 'LlmError'
  }
}
