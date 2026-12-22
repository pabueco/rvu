import { setTheme } from '@tauri-apps/api/app'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { emitTo, listen } from '@tauri-apps/api/event'
import { homeDir } from '@tauri-apps/api/path'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  disable as disableAutostart,
  enable as enableAutostart,
  isEnabled as autostartEnabled,
} from '@tauri-apps/plugin-autostart'
import { open as openDialog } from '@tauri-apps/plugin-dialog'
import { writeText } from '@tauri-apps/plugin-clipboard-manager'
import { isPermissionGranted, onAction, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { openUrl, revealItemInDir } from '@tauri-apps/plugin-opener'
import { check, type Update } from '@tauri-apps/plugin-updater'
import type { Transport } from '@adapters/github/transport'
import type { RawBranchSummary } from '@adapters/git/branchSummary'
import type { RawLocalPr } from '@adapters/git/localPr'
import type { RawWorktreeStatus } from '@adapters/git/worktrees'
import type { ApfelTransport } from '@adapters/llm/apfel'
import type { EditorLaunch } from '@core/domain/editor'
import type { Db } from '@adapters/store/db'
import { MENU_BAR_PANEL } from './menuBar'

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

/** Calls `handler` with the payload of each `event` the native side or another window emits. */
// The payload type is the caller's claim about the event, as with Tauri's own `listen<T>`.
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters
export function listenTo<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
  return listen<T>(event, e => handler(e.payload))
}

/** Sends `event` to the window with this label. */
export function emitToWindow(label: string, event: string, payload?: unknown): Promise<void> {
  return emitTo(label, event, payload)
}

export function hideCurrentWindow(): Promise<void> {
  return getCurrentWindow().hide()
}

/** Whether macOS lets the app notify, asking the first time. */
export async function notificationsPermitted(): Promise<boolean> {
  if (await isPermissionGranted()) return true
  return (await requestPermission()) === 'granted'
}

export function showNotification(options: { id: number; title: string; body: string }): void {
  sendNotification(options)
}

/** Calls `handler` with the id of the notification that was clicked. Has to be set before the first one is sent. */
export async function onNotificationClick(handler: (id: number | undefined) => void): Promise<() => void> {
  const listener = await onAction(event => handler(event.notification?.id))
  return () => void listener.unregister()
}

/** Puts a count on the dock icon, or takes it away with `undefined`. */
export function setBadgeCount(count: number | undefined): Promise<void> {
  return getCurrentWindow().setBadgeCount(count)
}

/** Stops every run, then exits. For after the person confirmed quitting. */
export const appQuit = (): Promise<void> => invoke('app_quit')

/** Stops every run, then starts the app again. For once an update is installed. */
export const appRestart = (): Promise<void> => invoke('app_restart')

/** Quitting with runs going asks first. The payload is how many are running. */
export const onQuitRequested = (handler: (running: number) => void): Promise<() => void> =>
  listenTo('quit-requested', handler)

export type { Update }

/** The newer version on GitHub Releases, or null when this one is the latest. */
export function checkForUpdate(): Promise<Update | null> {
  return check()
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

/** Asks for a folder in the system's picker, starting at `defaultPath`. Null when cancelled. */
export function chooseFolder(defaultPath: string | null): Promise<string | null> {
  return openDialog({ directory: true, defaultPath: defaultPath ?? undefined })
}

export function revealInFinder(path: string) {
  return revealItemInDir(path)
}

/** Whether an existing file, not a folder, is at the path. */
export function pathIsFile(path: string): Promise<boolean> {
  return invoke<boolean>('path_is_file', { path })
}

/** The home folder, without a trailing slash. */
export async function homeFolder(): Promise<string> {
  return (await homeDir()).replace(/\/$/, '')
}

export interface DocumentFile {
  text: string
  modifiedMs: number
}

/** What `documentRead` throws when the file isn't there. */
export const DOCUMENT_NOT_FOUND = 'not_found'

/** A markdown file's text. Throws DOCUMENT_NOT_FOUND when it's gone, and what reading said otherwise. */
export function documentRead(path: string): Promise<DocumentFile> {
  return invoke<DocumentFile>('document_read', { path })
}

/** The bytes of an image a document shows. Only image files are served. */
export async function documentImage(path: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await invoke<ArrayBuffer>('document_image', { path }))
}

/** Keeps an image pasted into a comment on a document, in rvu's data folder. Resolves to its path. */
export function saveCommentImage(documentId: string, name: string, bytes: Uint8Array): Promise<string> {
  return invoke<string>('document_comment_image_save', bytes, {
    headers: { 'x-document-id': documentId, 'x-file-name': name },
  })
}

/** Ones that are gone already are fine. */
export function deleteCommentImages(documentId: string, names: string[]): Promise<void> {
  return invoke('document_comment_images_delete', { documentId, names })
}

export function deleteAllCommentImages(documentId: string): Promise<void> {
  return invoke('document_comment_images_delete_all', { documentId })
}

/** The markdown files opened with rvu since the last call. */
export function documentsTakeOpened(): Promise<string[]> {
  return invoke<string[]>('documents_take_opened')
}

/** Opens the markdown files just dropped on the page, as if they were opened with rvu. */
export function documentsOpenDropped(): Promise<void> {
  return invoke('documents_open_dropped')
}

/** Files were opened with rvu: `documentsTakeOpened` has them. */
export const onDocumentsOpened = (handler: () => void): Promise<() => void> => listenTo('documents-opened', handler)

/** Asks for a markdown file in the system's picker. Null when cancelled. */
export function chooseDocument(): Promise<string | null> {
  return openDialog({ filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }] })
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

/** Many files' contents at a commit, read by one `git` process: one entry per path, null
 *  when it isn't there or is binary. Null for the whole call when `git` fails. */
export function gitShowFiles(checkout: string, commit: string, paths: string[]): Promise<(string | null)[] | null> {
  return invoke<(string | null)[] | null>('git_show_files', { checkout, commit, paths })
}

/** `git worktree list --porcelain -z`, or null when `git` can't say. */
export function gitWorktrees(checkout: string): Promise<string | null> {
  return invoke<string | null>('git_worktrees', { checkout })
}

/** What's uncommitted in a worktree, and how its HEAD stands against `remoteHead`. Null when `git` can't say. */
export function gitWorktreeStatus(folder: string, remoteHead: string | null): Promise<RawWorktreeStatus | null> {
  return invoke<RawWorktreeStatus | null>('git_worktree_status', { folder, remoteHead })
}

/** The commits of `commits` that aren't in the checkout's objects. Null when `git` can't say. */
export function gitMissingCommits(checkout: string, commits: string[]): Promise<string[] | null> {
  return invoke<string[] | null>('git_missing_commits', { checkout, commits })
}

/**
 * Fetches these commits by id from `remote` in one go, adding objects only. Returns the ones the
 * remote doesn't serve. Throws what `git` said for any other failure.
 */
export function gitFetchCommits(checkout: string, remote: string, commits: string[]): Promise<string[]> {
  return invoke<string[]>('git_fetch_commits', { checkout, remote, commits })
}

/** `git remote -v`, or null when `git` can't say. */
export function gitRemotes(checkout: string): Promise<string | null> {
  return invoke<string | null>('git_remotes', { checkout })
}

/** Where two commits part, or null when they share nothing or one isn't here. */
export function gitMergeBase(checkout: string, a: string, b: string): Promise<string | null> {
  return invoke<string | null>('git_merge_base', { checkout, a, b })
}

/** `rev-list --topo-order <head> ^<base>`: the commits `head` has that `base` doesn't, descendants first. */
export function gitRevList(checkout: string, base: string, head: string): Promise<string[] | null> {
  return invoke<string[] | null>('git_rev_list', { checkout, base, head })
}

/** Git's id for an empty file, which stands in for a version without the file. */
export const EMPTY_BLOB = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391'

/**
 * `merge-file -p --object-id`: `theirs`' changes since `base`, laid onto `ours`.
 * Each side is `<commit>:<path>` or EMPTY_BLOB.
 */
export function gitMergeFile(
  checkout: string,
  ours: string,
  base: string,
  theirs: string,
): Promise<{ text: string; conflicts: number } | null> {
  return invoke<{ text: string; conflicts: number } | null>('git_merge_file', { checkout, ours, base, theirs })
}

export const tauriApfel: ApfelTransport = {
  modelInfo: () => invoke('apfel_info'),
  generate: ({ system, prompt, maxTokens }) => invoke('apfel_generate', { system, prompt, maxTokens }),
}
