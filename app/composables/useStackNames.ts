import { ROLE_ORDER } from '@core/domain/roles'
import { cleanStackName, findStackName, stackNameRequest, withStackName } from '@core/domain/stackNames'
import type { SidebarItem } from '@core/views/sidebar'
import { STACK_NAMING_DEBOUNCE_MS } from '~/time'
import { llmQueue } from './useLlm'
import { services, whenReady } from './workspace/services'

type SidebarStack = Extract<SidebarItem, { kind: 'stack' }>

const SETTING_PREFIX = 'stackNames:'
const STYLE_SETTING = 'stackNameStyle'

/**
 * Stacks that didn't get a usable name, by what was asked. A refused prompt
 * would be refused again, so it waits until the PRs change or the app restarts.
 */
const failed = new Set<string>()
const asking = new Set<string>()
let initialized = false

/** How names should read, from Settings. Empty means the default. */
const namingStyle = shallowRef('')

const fingerprint = (stack: SidebarStack) => stack.allMembers.map(m => `${m.pr.key}=${m.pr.title}`).join('\n')

async function nameStack(repo: string, stack: SidebarStack, priority: number) {
  const { savedStackNames, snapshots, stackNamesEnabled } = useWorkspace()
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
    const kind = (error as { kind?: string }).kind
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
  const { sidebar, savedStackNames, stackNamesEnabled } = useWorkspace()
  const { ready } = useLlm()
  if (!stackNamesEnabled.value || !ready.value) return
  for (const repo of sidebar.value) {
    const saved = savedStackNames.value[repo.repo] ?? []
    for (const group of repo.groups) {
      const priority = ROLE_ORDER.indexOf(group.role)
      for (const item of group.items) {
        if (item.kind !== 'stack') continue
        if (
          findStackName(
            item.allMembers.map(m => m.pr.key),
            saved,
          )
        )
          continue
        if (failed.has(fingerprint(item))) continue
        void nameStack(repo.repo, item, priority)
      }
    }
  }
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
  namingStyle.value = style
  await services().store.setSetting(STYLE_SETTING, style)
  failed.clear()
  nameMissing()
}

/** Keeps stacks named in the background. Call once, from the shell. */
export function useStackNames() {
  const api = { regenerateStackNames, namingStyle, setNamingStyle }
  if (initialized) return api
  initialized = true

  whenReady(async () => {
    const { sidebar, stackNamesEnabled } = useWorkspace()
    const { providerId, ready, loadProvider } = useLlm()
    namingStyle.value = (await services().store.getSetting<string>(STYLE_SETTING)) ?? ''
    await loadSaved()
    await loadProvider()

    watch(
      providerId,
      id => {
        stackNamesEnabled.value = id !== LLM_OFF
      },
      { immediate: true },
    )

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
