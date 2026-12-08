import {
  cleanStackName,
  collapseWhitespace,
  findStackName,
  stackFingerprint,
  stackNameRequest,
  unnamedStacks,
  withoutStackName,
  withStackName,
  type SavedStackName,
} from '@core/domain/stackNames'
import { LlmError } from '@core/llm/provider'
import type { SidebarStack } from '@core/views/sidebar'
import type { StackView } from '@core/views/stacks'
import { STACK_NAMING_DEBOUNCE_MS } from '~/lib/time'
import { stackNameStylePreference } from './preferences/settings'
import { llmQueue, stackNamesEnabled } from './useLlm'
import { useWorkspace } from './useWorkspace'
import { services, whenReady } from './workspace/services'

const SETTING_PREFIX = 'stackNames:'
/** As stored: names saved before typed ones existed have no `by`. */
type StoredStackName = Omit<SavedStackName, 'by'> & Partial<Pick<SavedStackName, 'by'>>
const NO_NEW_NAME = 'No new name came back, so the name stays.'
/** Ahead of the background naming, whose priorities are the roles' order. */
const ASKED_PRIORITY = -1

/**
 * Stacks that didn't get a usable name, by what was asked. A refused prompt
 * would be refused again, so it waits until the PRs change or the app restarts.
 */
const failed = new Set<string>()
const asking = new Set<string>()
let initialized = false

const namingStyle = stackNameStylePreference.ref
/** The stack whose name is being made again, for its button's spinner. */
const regeneratingKey = ref<string | null>(null)

/** Replaces the stack's saved name with `next`, or drops it, and forgets names no open PR has. */
async function storeStackName(repo: string, prKeys: string[], next: SavedStackName | null) {
  const { savedStackNames, snapshots } = useWorkspace()
  const open = new Set<string>()
  for (const { pr } of snapshots.value.values()) {
    if (pr.repo === repo && pr.status === 'open') open.add(pr.key)
  }
  const rest = withoutStackName(savedStackNames.value[repo] ?? [], prKeys)
  const saved = next ? withStackName(rest, next, open) : rest
  savedStackNames.value = { ...savedStackNames.value, [repo]: saved }
  await services().store.setSetting(`${SETTING_PREFIX}${repo}`, saved)
}

async function nameStack(repo: string, stack: SidebarStack, priority: number) {
  const key = stackFingerprint(stack)
  if (asking.has(key)) return
  asking.add(key)

  try {
    const answer = await llmQueue.request(
      key,
      stackNameRequest(
        stack.allMembers.map(m => m.title),
        namingStyle.value,
      ),
      priority,
    )
    const name = cleanStackName(answer)
    if (!name) {
      failed.add(key)
      return
    }

    // Turned off while this was running.
    if (!stackNamesEnabled.value) return

    // Named while this waited, by the viewer or a regenerate, whose name stays.
    const prKeys = stack.allMembers.map(m => m.pr.key)
    if (findStackName(prKeys, useWorkspace().savedStackNames.value[repo] ?? [])) return

    await storeStackName(repo, prKeys, { name, prKeys, by: 'llm' })
  } catch (error) {
    const kind = error instanceof LlmError ? error.kind : null
    // Neither says anything about this stack, so it can be asked again.
    if (kind === 'unavailable') void useLlm().refreshStatus()
    else if (kind !== 'cancelled') failed.add(key)
  } finally {
    asking.delete(key)
  }
}

/**
 * Queues every stack without a name, your own first. A stack split across roles
 * is only asked about once, because `asking` already has it.
 */
function nameMissing() {
  const { sidebar, savedStackNames } = useWorkspace()
  if (!stackNamesEnabled.value || !useLlm().ready.value) return
  for (const { repo, stack, priority } of unnamedStacks(sidebar.value, savedStackNames.value, failed))
    void nameStack(repo, stack, priority)
}

async function loadSaved() {
  const { repos, savedStackNames } = useWorkspace()
  const { store } = services()
  const loaded: typeof savedStackNames.value = {}
  for (const repo of repos.value) {
    // Names saved before typed ones existed were all made by the model.
    const saved = (await store.getSetting<StoredStackName[]>(`${SETTING_PREFIX}${repo}`)) ?? []
    loaded[repo] = saved.map(({ name, prKeys, by = 'llm' }) => ({ name, prKeys, by }))
  }
  savedStackNames.value = loaded
}

/** Names the viewer typed stay. */
async function regenerateStackNames() {
  const { repos, savedStackNames } = useWorkspace()
  const { store } = services()
  llmQueue.clear()
  failed.clear()
  const typed = Object.fromEntries(
    repos.value.map(repo => [repo, (savedStackNames.value[repo] ?? []).filter(entry => entry.by === 'you')]),
  )
  savedStackNames.value = typed
  await Promise.all(repos.value.map(repo => store.setSetting(`${SETTING_PREFIX}${repo}`, typed[repo])))
  nameMissing()
}

/** Saves the name the viewer typed. An empty one drops the stack's name, so it's named as before. */
async function renameStack(stack: StackView, name: string) {
  const prKeys = stack.members.map(m => m.pr.key)
  const typed = collapseWhitespace(name)
  await storeStackName(stack.repo, prKeys, typed ? { name: typed, prKeys, by: 'you' } : null)
}

/**
 * Asks for a different name for this one stack, ahead of the background naming. The current
 * name stays until the new one arrives, and throws when none does.
 */
async function regenerateStackName(stack: StackView) {
  const { savedStackNames } = useWorkspace()
  const prKeys = stack.members.map(m => m.pr.key)
  const current = findStackName(prKeys, savedStackNames.value[stack.repo] ?? [])?.name

  regeneratingKey.value = stack.key
  let name: string | null
  try {
    const request = stackNameRequest(
      stack.members.map(m => m.title),
      namingStyle.value,
      current,
    )
    name = cleanStackName(await llmQueue.request(`regenerate:${stack.key}`, request, ASKED_PRIORITY))
  } catch (error) {
    if (error instanceof LlmError && error.kind === 'unavailable') void useLlm().refreshStatus()
    throw new Error(NO_NEW_NAME, { cause: error })
  } finally {
    regeneratingKey.value = null
  }

  if (!name || name === current) throw new Error(NO_NEW_NAME)
  await storeStackName(stack.repo, prKeys, { name, prKeys, by: 'llm' })
}

/** Names already made stay. Stacks the old style failed on get another try. */
async function setNamingStyle(style: string) {
  await stackNameStylePreference.set(style)
  failed.clear()
  nameMissing()
}

function init() {
  if (initialized) return
  initialized = true
  // Started first, so the provider has loaded before any stack is looked at.
  const { ready } = useLlm()

  whenReady(async () => {
    const { sidebar } = useWorkspace()
    await stackNameStylePreference.load()
    await loadSaved()

    let timer: ReturnType<typeof setTimeout> | undefined
    watch(
      [sidebar, ready, stackNamesEnabled],
      () => {
        clearTimeout(timer)
        timer = setTimeout(nameMissing, STACK_NAMING_DEBOUNCE_MS)
      },
      { immediate: true },
    )
  })
}

/** Keeps stacks named in the background. `app.vue` starts it. */
export function useStackNames() {
  init()
  return {
    regenerateStackNames,
    renameStack,
    regenerateStackName,
    regeneratingKey: readonly(regeneratingKey),
    namingStyle,
    setNamingStyle,
  }
}
