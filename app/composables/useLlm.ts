import { apfelProvider } from '@adapters/llm/apfel'
import type { LlmProvider, LlmStatus } from '@core/llm/provider'
import { createLlmQueue } from '@core/llm/queue'
import { tauriApfel } from '~/platform/tauri'
import { persistedSetting } from './preferences/persistedSetting'
import { whenReady } from './workspace/services'

export const LLM_OFF = 'off'

/** Everything the app can ask. A new provider only has to be added here. */
const PROVIDERS: LlmProvider[] = [apfelProvider(tauriApfel)]

// Here rather than with the other preferences, as its default is the first provider.
const providerSetting = persistedSetting('llmProvider', PROVIDERS[0]!.id)
const providerId = providerSetting.ref
const status = shallowRef<LlmStatus | null>(null)

const provider = computed(() => PROVIDERS.find(p => p.id === providerId.value) ?? null)

/** Stacks are named unless the viewer turned the provider off. */
export const stackNamesEnabled = computed(() => providerId.value !== LLM_OFF)

/** Features ask this queue and don't know which provider answers. */
export const llmQueue = createLlmQueue(() => provider.value)

async function refreshStatus() {
  const current = provider.value
  if (!current) {
    status.value = null
    return
  }
  try {
    status.value = await current.status()
  } catch (error) {
    status.value = { kind: 'unavailable', reason: String(error) }
  }
}

async function loadProvider() {
  await providerSetting.load()
  // Not awaited: looking for the tool can take seconds, and opening the app shouldn't.
  void refreshStatus()
}

async function setProvider(id: string) {
  llmQueue.clear()
  await providerSetting.set(id)
  await refreshStatus()
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(loadProvider)
}

export function useLlm() {
  init()
  return {
    providers: PROVIDERS,
    providerId,
    provider,
    status,
    /** True when asking the queue can work. */
    ready: computed(() => status.value?.kind === 'ready'),
    setProvider,
    refreshStatus,
  }
}
