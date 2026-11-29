import type { ProviderMode } from '@core/domain/prLinks'
import { parseRepoInput } from '@core/domain/repos'
import { HostError, type RepoSuggestion } from '@core/sync/interfaces'
import { errorText } from '~/lib/errorText'
import { checkoutsPreference, providerModesPreference } from '../preferences/settings'
import { isAvailable } from './navigation'
import { services } from './services'
import { local, repos, savedStackNames, selection, snapshots, syncStates, viewer } from './state'
import { forgetClosedGroups, refreshLocalBranches, stopSyncing, syncRepo } from './sync'

const SUGGESTION_LIMIT = 5

/** Checks that the host has the repo and the viewer can see it, and spells it as the host does. */
export async function resolveRepo(input: string): Promise<{ repo: string } | { error: string }> {
  const { host } = services()
  const parsed = parseRepoInput(input)
  if (!parsed) return { error: 'Enter a repo as owner/name.' }
  try {
    const info = await host.repoInfo(parsed)
    return { repo: info.key }
  } catch (e) {
    if (e instanceof HostError && e.kind === 'not_found') {
      return { error: `${parsed} wasn't found, or your gh account can't see it.` }
    }
    return { error: errorText(e) }
  }
}

/** Follows a repo and starts its first sync. Returns what went wrong, or null. */
export async function addRepo(input: string, options: { initial?: boolean } = {}): Promise<string | null> {
  const { store } = services()
  const resolved = await resolveRepo(input)
  if ('error' in resolved) return resolved.error
  const { repo } = resolved
  if (repos.value.includes(repo)) return null

  try {
    await store.addRepo(repo)
    local.value = await store.loadLocalState()
  } catch (e) {
    return errorText(e)
  }
  repos.value = [...repos.value, repo]
  void syncRepo(repo, { initial: options.initial })
  return null
}

/** Repos to pick from instead of typing, leaving out followed ones. */
export async function suggestRepos(): Promise<RepoSuggestion[]> {
  const { host } = services()
  const login = viewer.value?.login
  if (!login) return []
  try {
    const suggestions = await host.listInvolvedRepos(login)
    return suggestions.filter(s => !repos.value.includes(s.repo)).slice(0, SUGGESTION_LIMIT)
  } catch {
    // Suggestions only save typing, and the repo input still works without them.
    return []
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
  const next = { ...checkoutsPreference.ref.value }
  if (path) next[repo] = path
  else delete next[repo]
  await checkoutsPreference.set(next)
  void refreshLocalBranches(repo, true)
}

export async function setProviderMode(repo: string, mode: ProviderMode) {
  const next = { ...providerModesPreference.ref.value }
  if (mode === 'auto') delete next[repo]
  else next[repo] = mode
  await providerModesPreference.set(next)
}
