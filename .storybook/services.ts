// What stands in for the workspace's services in every story. Nothing calls `start()` there,
// so without these anything reaching a service would throw before it could fail gracefully.
import { GitHubAdapter } from '@adapters/github/adapter'
import { SqliteStore } from '@adapters/store/sqliteStore'
import { SyncEngine } from '@core/sync/engine'
import type { RepoSuggestion } from '@core/sync/interfaces'
import { setServices } from '~/composables/workspace/services'
import { tauriDb, tauriTransport } from '~/platform/tauri'
import { viewer } from './fixtures'

/** Settings as the store saves them, JSON by key, so preferences can change in a story. */
export const storySettings = new Map<string, string>()

interface HostFixtures {
  involvedRepos: RepoSuggestion[]
}

/** What the story host answers with. A story fills it in through `seedWorkspace`. */
export const hostFixtures: HostFixtures = {
  involvedRepos: [],
}

/** Settings live in memory, so a changed preference reads back. Everything else goes to the empty database. */
class StoryStore extends SqliteStore {
  // The same contract as the real store: what a key holds is the type its reader asks for.
  override async getSetting<T>(key: string): Promise<T | null> {
    const saved = storySettings.get(key)
    return saved === undefined ? null : (JSON.parse(saved) as T)
  }

  override async setSetting(key: string, value: unknown) {
    storySettings.set(key, JSON.stringify(value))
  }
}

/** Answers the few reads stories show, from fixtures. Everything else fails like being offline. */
class StoryHost extends GitHubAdapter {
  override async listInvolvedRepos(): Promise<RepoSuggestion[]> {
    return hostFixtures.involvedRepos
  }
}

export function installStoryServices() {
  const host = new StoryHost(tauriTransport)
  const store = new StoryStore(tauriDb)
  setServices({ host, store, engine: new SyncEngine({ host, store, viewer }) })
}
