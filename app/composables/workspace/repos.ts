import type { ProviderMode } from '@core/domain/prLinks'
import { HostError } from '@core/sync/interfaces'
import { errorText } from '~/errorText'
import { checkoutsPreference, providerModesPreference } from '../usePreferences'
import { isAvailable } from './navigation'
import { services } from './services'
import { local, repos, savedStackNames, selection, snapshots, syncStates } from './state'
import { forgetClosedGroups, refreshLocalBranches, stopSyncing, syncRepo } from './sync'

/** Accepts "owner/name" or a github.com URL. */
function parseRepoInput(input: string): string | null {
  const match = input
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//, '')
    .replace(/\.git$/, '')
    .replace(/\/$/, '')
    .match(/^([\w.-]+)\/([\w.-]+)$/)
  return match ? `${match[1]}/${match[2]}` : null
}

export async function addRepo(input: string): Promise<string | null> {
  const { host, store } = services()
  const parsed = parseRepoInput(input)
  if (!parsed) return 'Enter a repo as owner/name.'
  try {
    const info = await host.repoInfo(parsed)
    if (!repos.value.includes(info.key)) {
      await store.addRepo(info.key)
      local.value = await store.loadLocalState()
      repos.value = [...repos.value, info.key]
      void syncRepo(info.key)
    }
    return null
  } catch (e) {
    if (e instanceof HostError && e.kind === 'not_found') {
      return `${parsed} wasn't found, or your gh account can't see it.`
    }
    return errorText(e)
  }
}

export async function removeRepo(repo: string) {
  const { store, engine } = services()
  stopSyncing(repo)
  await store.removeRepo(repo)
  engine.forget(repo)

  repos.value = repos.value.filter(r => r !== repo)
  const next = new Map(snapshots.value)
  for (const [key, s] of next) {
    if (s.pr.repo === repo) next.delete(key)
  }
  snapshots.value = next
  if (!isAvailable(selection.value)) {
    selection.value = { kind: 'folder', id: 'inbox' }
  }

  delete syncStates.value[repo]
  savedStackNames.value = Object.fromEntries(Object.entries(savedStackNames.value).filter(([key]) => key !== repo))
  forgetClosedGroups()
  await setProviderMode(repo, 'auto')
}

export async function setCheckout(repo: string, path: string | null) {
  const next = { ...checkoutsPreference.value.value }
  if (path) next[repo] = path
  else delete next[repo]
  await checkoutsPreference.set(next)
  void refreshLocalBranches(repo, true)
}

export async function setProviderMode(repo: string, mode: ProviderMode) {
  const next = { ...providerModesPreference.value.value }
  if (mode === 'auto') delete next[repo]
  else next[repo] = mode
  await providerModesPreference.set(next)
}
