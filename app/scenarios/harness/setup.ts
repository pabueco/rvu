import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, vi } from 'vitest'
import * as fake from './fakePlatform'
import { setWorld } from './world'

// Every boot resets the module graph, and these come back the same each time. The fakes
// look up the world when they're called, so they follow whichever world is booted.
vi.mock('~/platform/tauri', () => fake.tauri)
vi.mock('~/platform/runs', () => fake.runs)
vi.mock('~/components/actions/terminals', () => fake.terminals)
vi.mock('@adapters/github/adapter', () => ({ GitHubAdapter: fake.FakeGitHubAdapter }))
vi.mock('@tauri-apps/api/event', () => fake.tauriEvent)
vi.mock('@tauri-apps/api/window', () => fake.tauriWindow)
vi.mock('@tauri-apps/plugin-notification', () => fake.notification)
mockNuxtImport('useToast', () => fake.useToast)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime('2026-01-01T00:00:00Z')
})

afterEach(() => {
  // Remembered collapsing lives here, and would reach the next scenario's app.
  localStorage.clear()
  setWorld(null)
  vi.useRealTimers()
})
