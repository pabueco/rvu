import { apfelProvider } from '@adapters/llm/apfel'
import type { LlmProvider, LlmStatus } from '@core/llm/provider'
import { createLlmQueue } from '@core/llm/queue'
import { tauriApfel } from '~/platform/tauri'
import { services } from './workspace/services'

const PROVIDER_SETTING = 'llmProvider'
export const LLM_OFF = 'off'

/** Everything the app can ask. A new provider only has to be added here. */
const PROVIDERS: LlmProvider[] = [apfelProvider(tauriApfel)]

const providerId = shallowRef(PROVIDERS[0]!.id)
const status = shallowRef<LlmStatus | null>(null)

const provider = computed(() => PROVIDERS.find(p => p.id === providerId.value) ?? null)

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
  providerId.value = (await services().store.getSetting<string>(PROVIDER_SETTING)) ?? PROVIDERS[0]!.id
  // Not awaited: looking for the tool can take seconds, and opening the app shouldn't.
  void refreshStatus()
}

async function setProvider(id: string) {
  llmQueue.clear()
  providerId.value = id
  await services().store.setSetting(PROVIDER_SETTING, id)
  await refreshStatus()
}

export function useLlm() {
  return {
    providers: PROVIDERS,
    providerId,
    provider,
    status,
    /** True when asking the queue can work. */
    ready: computed(() => status.value?.kind === 'ready'),
    loadProvider,
    setProvider,
    refreshStatus,
  }
}
