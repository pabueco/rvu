import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const here = dirname(fileURLToPath(import.meta.url))
const app = resolve(here, '../../app/platform')
const lib = resolve(here, '../../app/lib')

/** Each module stories can't use as it is, and its stand-in: the ones that reach Tauri, and avatars. */
const stubs = new Map([
  [resolve(app, 'tauri.ts'), resolve(here, 'tauri.ts')],
  [resolve(app, 'runs.ts'), resolve(here, 'runs.ts')],
  [resolve(app, 'agents.ts'), resolve(here, 'agents.ts')],
  [resolve(lib, 'avatars.ts'), resolve(here, '../avatars.ts')],
])

const CANDIDATE = /(^|\/)(tauri|runs|agents|avatars)(\.ts)?$/

/**
 * Serves the stand-ins however the real modules are imported: `~/platform/tauri` from the
 * app, and `./tauri` from the other platform modules. An alias would only catch the first.
 */
export function stubPlatform(): Plugin {
  return {
    name: 'storybook-stub-platform',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      // Only what could name one of them, so the rest never goes through resolving twice.
      if (!CANDIDATE.test(source) || importer?.startsWith(here)) return null
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      return (resolved && stubs.get(resolved.id)) ?? null
    },
  }
}
