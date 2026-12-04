// What stands in for the workspace's services in every story. Nothing calls `start()` there,
// so without these anything reaching a service would throw before it could fail gracefully.
import { GitHubAdapter } from '@adapters/github/adapter'
import { SqliteStore } from '@adapters/store/sqliteStore'
import { SyncEngine } from '@core/sync/engine'
import { HostError, type CompareResult, type RepoSuggestion } from '@core/sync/interfaces'
import { setServices } from '~/composables/workspace/services'
import { tauriDb, tauriTransport } from '~/platform/tauri'
import { viewer } from './fixtures'

/** Settings as the store saves them, JSON by key, so preferences can change in a story. */
export const storySettings = new Map<string, string>()

export type StoryCompare = CompareResult | 'pending' | 'gone' | 'down'

interface HostFixtures {
  involvedRepos: RepoSuggestion[]
  /**
   * Compares by `${base}...${head}`: `'pending'` never answers, `'gone'` answers as GitHub does for a dropped commit,
   * and `'down'` as it does when it's having trouble.
   */
  compares: Map<string, StoryCompare>
  /** File text by `${repo}@${commit}:${path}`. */
  files: Map<string, string>
}

/** What the story host answers with. A story fills it in through `seedWorkspace`. */
export const hostFixtures: HostFixtures = {
  involvedRepos: [],
  files: new Map(),
  compares: new Map(),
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

  override async fetchFileText(repo: string, commit: string, path: string): Promise<string | null> {
    return hostFixtures.files.get(`${repo}@${commit}:${path}`) ?? null
  }

  override async fetchCompare(_repo: string, base: string, head: string): Promise<CompareResult> {
    const compare = hostFixtures.compares.get(`${base}...${head}`)
    if (!compare) throw new Error(`No compare seeded for ${base}...${head}`)
    if (compare === 'pending') return new Promise(() => {})
    if (compare === 'gone') throw new HostError('not_found', 'Not Found')
    if (compare === 'down') throw new HostError('server', 'GitHub is having trouble right now')
    return compare
  }

  override async fetchMergeBase(_repo: string, base: string): Promise<string> {
    return base
  }
}

export function installStoryServices() {
  const host = new StoryHost(tauriTransport)
  const store = new StoryStore(tauriDb)
  setServices({ host, store, engine: new SyncEngine({ host, store, viewer }) })
}
