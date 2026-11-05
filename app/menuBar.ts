import type { RoleCounts, RoleFilter } from '@core/views/roleFilter'
import type { SyncStatusInput } from '@core/views/syncStatus'
import type { PrGroupHeader, ThreadCardModel } from '@core/views/threadCard'
import type { GroupNode } from '@core/views/threadGroups'

/** The panel's window, as `src-tauri/src/tray.rs` names it. */
export const MENU_BAR_PANEL = 'menu-bar-panel'
export const MAIN_WINDOW = 'main'

/** From the main window to the panel. */
export const MENU_BAR_STATE = 'menu-bar-state'
/** From the panel to the main window. */
export const MENU_BAR_READY = 'menu-bar-ready'
export const MENU_BAR_ACTION = 'menu-bar-action'
/** From the app, when the panel opens. */
export const MENU_BAR_OPENED = 'menu-bar-opened'

export interface MenuBarState {
  filter: RoleFilter
  /** Counted before filtering, so each tab says what it would show. */
  counts: RoleCounts
  items: ThreadCardModel[]
  /** The same items nested under their PRs and stacks, when the inbox is set to group them. */
  tree: GroupNode<ThreadCardModel>[] | null
  headers: Record<string, PrGroupHeader>
  sync: SyncStatusInput[]
  reloading: boolean
  /** What went wrong with the last action, since the main window may be hidden. */
  error: string | null
}

export type MenuBarAction =
  | { kind: 'open' | 'browser' | 'prView' | 'read' | 'unread' | 'done', threadKey: string }
  | { kind: 'toggleGrouped' }
  | { kind: 'setFilter', filter: RoleFilter }
  | { kind: 'reload' }
  | { kind: 'openApp' }
