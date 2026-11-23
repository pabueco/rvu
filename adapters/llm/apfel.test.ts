import { describe, expect, it } from 'vitest'
import { apfelProvider, INSTALL_HINT, type ApfelRun, type ApfelTransport } from './apfel'

const run = (extra: Partial<ApfelRun>): ApfelRun => ({ code: 0, stdout: '', stderr: '', timedOut: false, ...extra })

function provider(answer: ApfelRun | null, info: ApfelRun | null = answer) {
  const transport: ApfelTransport = {
    modelInfo: async () => info,
    generate: async () => answer,
  }
  return apfelProvider(transport)
}

const request = { system: 's', prompt: 'p', maxTokens: 10 }

// Captured from apfel 1.16.0.
const MODEL_INFO = `apfel v1.16.0 — model info
├ model:      apple-foundationmodel
├ on-device:  true (always)
├ available:  yes
├ context:    4096 tokens
└ framework:  FoundationModels (macOS 26+)
`

describe('status', () => {
  it('is ready when the model is available', async () => {
    expect(await provider(run({ stdout: MODEL_INFO })).status()).toEqual({ kind: 'ready' })
  })

  it("says how to install it when it's missing", async () => {
    expect(await provider(null).status()).toEqual({ kind: 'not_installed', hint: INSTALL_HINT })
  })

  it.each([
    ["says it isn't available", run({ stdout: MODEL_INFO.replace('yes', 'no') })],
    ['exits as unavailable', run({ code: 5 })],
  ])('asks to turn on Apple Intelligence when it %s', async (_, info) => {
    const status = await provider(info).status()
    if (status.kind !== 'unavailable') throw new Error(`expected unavailable, got ${status.kind}`)
    expect(status.reason).toContain('Apple Intelligence')
  })

  it('passes on any other failure', async () => {
    expect(await provider(run({ code: 1, stderr: 'error: boom' })).status()).toEqual({
      kind: 'unavailable',
      reason: 'boom',
    })
  })
})

describe('generate', () => {
  it('returns the trimmed answer', async () => {
    expect(await provider(run({ stdout: 'Login form\n' })).generate(request)).toBe('Login form')
  })

  it('keeps an answer that was cut off, which only warns', async () => {
    const cut = run({
      stdout: 'Login',
      stderr: 'apfel: response truncated at the context window (finish_reason=length).',
    })
    expect(await provider(cut).generate(request)).toBe('Login')
  })

  it.each([
    [
      run({
        code: 3,
        stderr: "error: [guardrail] The request was blocked by Apple's safety guardrails. Try rephrasing.\n",
      }),
      'refused',
    ],
    [
      run({ code: 4, stderr: "error: [context overflow] Input exceeds the model's context window.\n" }),
      'context_overflow',
    ],
    [run({ code: 5 }), 'unavailable'],
    [run({ code: 1, stderr: 'error: [unsupported language] Unsupported language\n' }), 'failed'],
    [run({ code: 6 }), 'failed'],
    [run({ code: null, timedOut: true }), 'timeout'],
  ])('maps %o to %s', async (answer, kind) => {
    await expect(provider(answer).generate(request)).rejects.toMatchObject({ kind })
  })

  it('strips the error prefix', async () => {
    await expect(
      provider(run({ code: 1, stderr: 'error: [unsupported language] Nope\n' })).generate(request),
    ).rejects.toThrow('[unsupported language] Nope')
  })

  it('fails as unavailable when the CLI has gone', async () => {
    await expect(provider(null, run({ stdout: MODEL_INFO })).generate(request)).rejects.toMatchObject({
      kind: 'unavailable',
    })
  })
})
