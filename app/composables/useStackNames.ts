import { ROLE_ORDER } from '@core/domain/roles'
import { cleanStackName, findStackName, stackNameRequest, withStackName } from '@core/domain/stackNames'
import type { SidebarItem } from '@core/views/sidebar'
import { STACK_NAMING_DEBOUNCE_MS } from '~/time'
import { LlmError } from '@core/llm/provider'
import { llmQueue, stackNamesEnabled } from './useLlm'
import { stackNameStylePreference } from './usePreferences'
import { services, whenReady } from './workspace/services'

type SidebarStack = Extract<SidebarItem, { kind: 'stack' }>

const SETTING_PREFIX = 'stackNames:'

/**
 * Stacks that didn't get a usable name, by what was asked. A refused prompt
 * would be refused again, so it waits until the PRs change or the app restarts.
 */
const failed = new Set<string>()
const asking = new Set<string>()
let initialized = false

const namingStyle = stackNameStylePreference.value

const fingerprint = (stack: SidebarStack) => stack.allMembers.map(m => `${m.pr.key}=${m.pr.title}`).join('\n')

async function nameStack(repo: string, stack: SidebarStack, priority: number) {
  const { savedStackNames, snapshots } = useWorkspace()
  const key = fingerprint(stack)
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

    const open = new Set<string>()
    for (const { pr } of snapshots.value.values()) {
      if (pr.repo === repo && pr.status === 'open') open.add(pr.key)
    }
    const next = withStackName(
      savedStackNames.value[repo] ?? [],
      { name, prKeys: stack.allMembers.map(m => m.pr.key) },
      open,
    )
    savedStackNames.value = { ...savedStackNames.value, [repo]: next }
    await services().store.setSetting(`${SETTING_PREFIX}${repo}`, next)
  } catch (error) {
    const kind = error instanceof LlmError ? error.kind : null
    // Neither says anything about this stack, so it can be asked again.
    if (kind === 'unavailable') void useLlm().refreshStatus()
    else if (kind !== 'cancelled') failed.add(key)
  } finally {
    asking.delete(key)
  }
}

/** The sidebar's stacks without a saved name that didn't fail before, with how urgent their role is. */
function unnamedStacks(): { repo: string; stack: SidebarStack; priority: number }[] {
  const { sidebar, savedStackNames } = useWorkspace()
  return sidebar.value.flatMap(repo => {
    const saved = savedStackNames.value[repo.repo] ?? []
    return repo.groups.flatMap(group =>
      group.items.flatMap(item => {
        if (item.kind !== 'stack') return []
        const named = findStackName(
          item.allMembers.map(m => m.pr.key),
          saved,
        )
        if (named || failed.has(fingerprint(item))) return []
        return [{ repo: repo.repo, stack: item, priority: ROLE_ORDER.indexOf(group.role) }]
      }),
    )
  })
}

/**
 * Queues every stack without a name, your own first. A stack split across roles
 * is only asked about once, because `asking` already has it.
 */
function nameMissing() {
  if (!stackNamesEnabled.value || !useLlm().ready.value) return
  for (const { repo, stack, priority } of unnamedStacks()) void nameStack(repo, stack, priority)
}

async function loadSaved() {
  const { repos, savedStackNames } = useWorkspace()
  const { store } = services()
  const loaded: typeof savedStackNames.value = {}
  for (const repo of repos.value) {
    loaded[repo] = (await store.getSetting(`${SETTING_PREFIX}${repo}`)) ?? []
  }
  savedStackNames.value = loaded
}

async function regenerateStackNames() {
  const { repos, savedStackNames } = useWorkspace()
  const { store } = services()
  llmQueue.clear()
  failed.clear()
  savedStackNames.value = {}
  await Promise.all(repos.value.map(repo => store.setSetting(`${SETTING_PREFIX}${repo}`, [])))
  nameMissing()
}

/** Names already made stay. Stacks the old style failed on get another try. */
async function setNamingStyle(style: string) {
  await stackNameStylePreference.set(style)
  failed.clear()
  nameMissing()
}

/** Keeps stacks named in the background. Call once, from the shell. */
export function useStackNames() {
  const api = { regenerateStackNames, namingStyle, setNamingStyle }
  if (initialized) return api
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

  return api
}
