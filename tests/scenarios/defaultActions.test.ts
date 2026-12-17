import { GitHubAdapter } from '@adapters/github/adapter'
import { SqliteStore } from '@adapters/store/sqliteStore'
import { SyncEngine } from '@core/sync/engine'
import { me, pr, snapshot } from '@core/testing/builders'
import { describe, expect, it, vi } from 'vitest'
import { tauriTransport } from '~/platform/tauri'
import { claude, count } from './harness/commentedPr'
import { boot, type App } from './harness/driver'
import { addRepoToDb, addSettingToDb, createWorld, setWorld, type World } from './harness/world'

const names = (app: App) => app.actionsOn(1).map(({ name }) => name)

/** Has the app's next reads of the saved actions take this long each. What they read is from before the wait. */
function slowActionReads(world: World, delays: number[]) {
  const { db } = world
  const select = db.select.bind(db)
  db.select = async (sql, params = []) => {
    const rows = await select(sql, params)
    const delay = params[0] === 'actions' ? delays.shift() : undefined
    if (delay !== undefined) await new Promise(resolve => setTimeout(resolve, delay))
    return rows
  }
}

/** Read around the store, whose reads may be slow. */
function savedActionNames(world: World) {
  const row = world.db.sqlite.prepare("SELECT value FROM setting WHERE key = 'actions'").get()
  return (JSON.parse(String(row?.value)) as { name: string }[]).map(({ name }) => name)
}

describe('Review and Explain', () => {
  /** A start of the app that hasn't added them yet. */
  async function openBefore(options: { ownActions: boolean }) {
    const world = createWorld()
    world.defaultActionsAdded = false
    world.github.seed(snapshot(pr(1)))
    await addRepoToDb(world, 'o/r')
    if (options.ownActions) await addSettingToDb(world, 'actions', [count])
    const app = await boot(world)
    await app.defineAgents([claude])
    return app
  }

  it("the two come once, beside the user's own actions", async () => {
    const app = await openBefore({ ownActions: true })
    expect(app.actionsOn(1)).toEqual([
      { name: 'Count', going: false, problem: null },
      { name: 'Explain this PR', going: false, problem: null },
      { name: 'Review', going: false, problem: null },
    ])

    expect(names(await app.restart())).toEqual(['Count', 'Explain this PR', 'Review'])
  })

  it('someone without actions gets just the two', async () => {
    const app = await openBefore({ ownActions: false })

    expect(names(app)).toEqual(['Explain this PR', 'Review'])
  })

  it('one that was deleted stays gone after a restart', async () => {
    const app = await openBefore({ ownActions: true })
    const { usePreferences } = await import('~/composables/usePreferences')
    await app.defineActions(usePreferences().actions.value.filter(({ name }) => name !== 'Review'))

    expect(names(await app.restart())).toEqual(['Count', 'Explain this PR'])
  })

  it("the user's own actions stay when the app is already open and they load slowly", async () => {
    const world = createWorld()
    await addSettingToDb(world, 'actions', [count])
    const store = new SqliteStore(world.db)
    vi.resetModules()
    setWorld(world)
    const { runReadyCallbacks, setServices } = await import('~/composables/workspace/services')
    const host = new GitHubAdapter(tauriTransport)
    setServices({ host, store, engine: new SyncEngine({ host, store, viewer: { ...me, teams: [] } }) })
    await runReadyCallbacks()

    // The runs read them too, and theirs ends after the two were added.
    slowActionReads(world, [200, 100])
    const { usePreferences } = await import('~/composables/usePreferences')
    const { usePrActions } = await import('~/composables/usePrActions')
    usePrActions()
    await vi.advanceTimersByTimeAsync(300)

    const expected = ['Count', 'Review', 'Explain this PR']
    expect(savedActionNames(world)).toEqual(expected)
    expect(usePreferences().actions.value.map(({ name }) => name)).toEqual(expected)
  })
})
