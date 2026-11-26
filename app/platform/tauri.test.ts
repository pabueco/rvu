import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openUrl } from '@tauri-apps/plugin-opener'
import { openExternal } from './tauri'

// Loading tauri.ts imports every Tauri module, none of which can run outside the app.
vi.mock('@tauri-apps/api/app', () => ({ setTheme: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: vi.fn(() => false) }))
vi.mock('@tauri-apps/api/event', () => ({ emitTo: vi.fn(), listen: vi.fn() }))
vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: vi.fn() }))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: vi.fn() }))
vi.mock('@tauri-apps/plugin-autostart', () => ({ disable: vi.fn(), enable: vi.fn(), isEnabled: vi.fn() }))
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ writeText: vi.fn() }))
vi.mock('@tauri-apps/plugin-notification', () => ({
  isPermissionGranted: vi.fn(),
  onAction: vi.fn(),
  requestPermission: vi.fn(),
  sendNotification: vi.fn(),
}))
vi.mock('@tauri-apps/plugin-opener', () => ({ openUrl: vi.fn(async () => {}), revealItemInDir: vi.fn() }))
vi.mock('@tauri-apps/plugin-updater', () => ({ check: vi.fn() }))

describe('openExternal', () => {
  beforeEach(() => {
    vi.mocked(openUrl).mockClear()
  })

  it.each(['http://example.com', 'https://github.com/o/r/pull/1', 'vscode://file/a/b.ts:3'])(
    'opens http, https and vscode links: %s',
    async url => {
      await openExternal(url)
      expect(openUrl).toHaveBeenCalledWith(url)
    },
  )

  it.each(['file:///etc/passwd', 'javascript:alert(1)', 'myapp://thing', '/relative/path'])(
    'ignores file:, javascript: and custom schemes: %s',
    async url => {
      await openExternal(url)
      expect(openUrl).not.toHaveBeenCalled()
    },
  )
})
