import { setTheme } from '@tauri-apps/api/app'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  disable as disableAutostart,
  enable as enableAutostart,
  isEnabled as autostartEnabled,
} from '@tauri-apps/plugin-autostart'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener'
import { check, type Update } from '@tauri-apps/plugin-updater'
import type { Transport } from '@adapters/github/transport'
import type { RawBranchSummary } from '@adapters/git/branchSummary'
import type { RawLocalPr } from '@adapters/git/localPr'
import type { RawWorktreeStatus } from '@adapters/git/worktrees'
import type { ApfelTransport } from '@adapters/llm/apfel'
import type { EditorLaunch } from '@core/domain/editor'
import type { Db } from '@adapters/store/db'
import { MENU_BAR_PANEL } from '~/menuBar'

export interface GhStatus {
  installed: boolean
  version: string | null
  path: string | null
  loggedIn: boolean
  message: string | null
}

export const insideTauri = () => isTauri()

export const insideMenuBarPanel = () => isTauri() && getCurrentWindow().label === MENU_BAR_PANEL

/** For the main window to bring itself back, from hidden or minimized. */
export async function showMainWindow() {
  const window = getCurrentWindow()
  await window.unminimize()
  await window.show()
  await window.setFocus()
}

/** Scales this window's whole page, where 1 is its normal size. */
export function setWebviewZoom(factor: number): Promise<void> {
  return getCurrentWebview().setZoom(factor)
}

/**
 * Sets every window's appearance, where `null` follows macOS. The pages follow it through
 * `prefers-color-scheme`, so the menu bar's panel needs nothing of its own.
 */
export function setAppTheme(theme: 'light' | 'dark' | null): Promise<void> {
  return setTheme(theme)
}

/** Puts the menu bar item in place or takes it away, with this count on it. */
export function menuBarConfigure(visible: boolean, count: number): Promise<void> {
  return invoke('menu_bar_configure', { visible, count })
}

export type { Update }

/** The newer version on GitHub Releases, or null when this one is the latest. */
export function checkForUpdate(): Promise<Update | null> {
  return check()
}

/** Stops every run, then starts the app again. For once an update is installed. */
export function appRestart(): Promise<void> {
  return invoke('app_restart')
}

/** macOS keeps this, so it stays right if it's changed in System Settings. */
export const openAtLogin = {
  get: () => autostartEnabled(),
  set: (on: boolean) => (on ? enableAutostart() : disableAutostart()),
}

export function ghStatus(): Promise<GhStatus> {
  return invoke<GhStatus>('gh_status')
}

export const tauriTransport: Transport = {
  request: request => invoke('github_request', { request }),
  upload: (query, bytes) => invoke('github_upload', bytes, { headers: { 'x-upload-query': query } }),
}

export const tauriDb: Db = {
  select: (sql, params = []) => invoke('db_select', { sql, params }),
  batch: statements =>
    invoke('db_batch', {
      statements: statements.map(s => ({ sql: s.sql, params: s.params ?? [] })),
    }),
}

/** macOS's notification settings, for turning on what the app can't ask for twice. */
export function openNotificationSettings(): Promise<void> {
  return openUrl('x-apple.systempreferences:com.apple.Notifications-Settings.extension')
}

/** Opens web and editor links outside the app. Nothing else may open. */
export async function openExternal(url: string) {
  if (!/^(https?|vscode):/.test(url)) return
  await openUrl(url)
}

/** Shows a file or folder in Finder. */
export function revealInFinder(path: string) {
  return revealItemInDir(path)
}

/** What `editorOpen` throws when the editor's command isn't installed. */
export const EDITOR_NOT_FOUND = 'not_found'

/** Starts the editor in `folder`. Throws what its command said when it fails. */
export function editorOpen(launch: EditorLaunch, folder: string, env: Record<string, string>): Promise<void> {
  return invoke('editor_open', { launch, folder, env })
}

export function copyText(text: string) {
  return writeText(text)
}

/** Raw `gt state` output, or null when Graphite isn't available for this checkout. */
export function gtState(checkout: string): Promise<string | null> {
  return invoke<string | null>('gt_state', { checkout })
}

/** What `git` says about a branch since `base`, or null when it can't say. */
export function gitBranchSummary(checkout: string, branch: string, base: string): Promise<RawBranchSummary | null> {
  return invoke<RawBranchSummary | null>('git_branch_summary', { checkout, branch, base })
}

/** Where a PR's local branch stands, or null when there's no such branch. */
export function gitLocalPr(
  checkout: string,
  branch: string,
  base: string,
  remoteHead: string,
): Promise<RawLocalPr | null> {
  return invoke<RawLocalPr | null>('git_local_pr', { checkout, branch, base, remoteHead })
}

/** `git diff --raw -p` between two commits, or null when `git` can't say. */
export function gitDiff(checkout: string, from: string, to: string, paths: string[] = []): Promise<string | null> {
  return invoke<string | null>('git_diff', { checkout, from, to, paths })
}

/** A file's content at a commit, or null when it isn't there or `git` can't read it. */
export function gitShowFile(checkout: string, commit: string, path: string): Promise<string | null> {
  return invoke<string | null>('git_show_file', { checkout, commit, path })
}

/** `git worktree list --porcelain -z`, or null when `git` can't say. */
export function gitWorktrees(checkout: string): Promise<string | null> {
  return invoke<string | null>('git_worktrees', { checkout })
}

/** What's uncommitted in a worktree, and how its HEAD stands against `remoteHead`. Null when `git` can't say. */
export function gitWorktreeStatus(folder: string, remoteHead: string | null): Promise<RawWorktreeStatus | null> {
  return invoke<RawWorktreeStatus | null>('git_worktree_status', { folder, remoteHead })
}

/** Fetches one commit into the checkout's objects, and nothing else. Throws what `git` said. */
export function gitFetchCommit(checkout: string, remote: string, commit: string): Promise<void> {
  return invoke('git_fetch_commit', { checkout, remote, commit })
}

export const tauriApfel: ApfelTransport = {
  modelInfo: () => invoke('apfel_info'),
  generate: ({ system, prompt, maxTokens }) => invoke('apfel_generate', { system, prompt, maxTokens }),
}
