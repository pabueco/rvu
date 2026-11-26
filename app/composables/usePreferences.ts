import type { Action } from '@core/actions/action'
import { DEFAULT_APPROVAL_RULES } from '@core/domain/approval'
import type { LinkRule } from '@core/domain/commentLinks'
import { DEFAULT_EDITOR, editorSettingFrom, type EditorSetting } from '@core/domain/editor'
import { DEFAULT_NOTIFICATION_SETTINGS, type NotificationSettings } from '@core/domain/notifications'
import type { FileSource } from '@core/domain/prFiles'
import type { Provider } from '@core/domain/prLinks'
import { DEFAULT_TITLE_FORMAT } from '@core/domain/prTitle'
import { DEFAULT_FOLDER_VIEWS, type FilterableFolder, type FolderId, type FolderView } from '@core/views/folders'
import type { OverviewSort } from '@core/views/overview'
import type { RoleFilter } from '@core/views/roleFilter'
import { DEFAULT_CODE_DISPLAY, storedCodeDisplay, type CodeDisplay } from '~/codeDisplay'
import { clampSize, CONTENT_TEXT_SIZE, IMAGE_MAX_WIDTH, UI_ZOOM } from '~/displaySize'
import { persistedSetting } from './persistedSetting'

export type PrListDensity = 'default' | 'compact'
export type ReplyPlacement = 'bottom' | 'right'
export type Theme = 'system' | 'light' | 'dark'

const DEFAULT_FOLDER_FILTERS: Record<FilterableFolder, RoleFilter> = { inbox: 'all', waiting: 'all', actions: 'all' }

// Loaded by the workspace as it starts, before anything is shown.

const checkouts = persistedSetting<Record<string, string>>('checkouts', {})
/** Only what the viewer chose. A repo that isn't here is on auto. */
const providerModes = persistedSetting<Record<string, Provider>>('providers', {})
// Folders added since these were saved get their defaults.
const folderViews = persistedSetting('folderViews', DEFAULT_FOLDER_VIEWS, {
  fromStored: stored => ({ ...DEFAULT_FOLDER_VIEWS, ...stored }),
})
const folderFilters = persistedSetting('folderFilters', DEFAULT_FOLDER_FILTERS, {
  fromStored: stored => ({ ...DEFAULT_FOLDER_FILTERS, ...stored }),
})
/** As picked. The workspace checks it's still one of the repos. */
const overviewRepo = persistedSetting<string | null>('overviewRepo', null)
const overviewFilter = persistedSetting<RoleFilter>('overviewFilter', 'all')
const overviewSort = persistedSetting<OverviewSort>('overviewSort', 'waiting')
const ignoredLogins = persistedSetting<string[]>('ignoredLogins', [])
const countedBots = persistedSetting<string[]>('countedBots', [])
/** Bots whose reviews count toward a PR's approvals. Apart from `countedBots`, as a bot's comments can be worth reading while its verdict isn't one anyone waits for. */
const reviewBots = persistedSetting<string[]>('reviewBots', [])
const requireAllApprovals = persistedSetting('requireAllApprovals', DEFAULT_APPROVAL_RULES.requireAllApprovals)
const linkRules = persistedSetting<LinkRule[]>('linkRules', [])
const titleFormat = persistedSetting('prTitleFormat', DEFAULT_TITLE_FORMAT)
const prListDensity = persistedSetting<PrListDensity>('prListDensity', 'default')
const replyPlacement = persistedSetting<ReplyPlacement>('replyPlacement', 'bottom')
const splitPreview = persistedSetting('splitPreview', false)
const showAvatars = persistedSetting('showAvatars', true)
const sidebarHidden = persistedSetting('sidebarHidden', false)
// Clamped as they're set. A saved value loads as it is.
const uiZoom = persistedSetting('uiZoom', UI_ZOOM.default, { normalize: next => clampSize(next, UI_ZOOM) })
const contentTextSize = persistedSetting('contentTextSize', CONTENT_TEXT_SIZE.default, {
  normalize: next => clampSize(next, CONTENT_TEXT_SIZE),
})
const imageMaxWidth = persistedSetting('imageMaxWidth', IMAGE_MAX_WIDTH.default, {
  normalize: next => clampSize(next, IMAGE_MAX_WIDTH),
})
const showInMenuBar = persistedSetting('showInMenuBar', true)

const workspacePreferences = [
  checkouts,
  providerModes,
  folderViews,
  folderFilters,
  overviewRepo,
  overviewFilter,
  overviewSort,
  ignoredLogins,
  countedBots,
  reviewBots,
  requireAllApprovals,
  linkRules,
  titleFormat,
  prListDensity,
  replyPlacement,
  splitPreview,
  showAvatars,
  sidebarHidden,
  uiZoom,
  contentTextSize,
  imageMaxWidth,
  showInMenuBar,
]

/** The workspace's settings, one after another. */
export async function loadPreferences() {
  for (const preference of workspacePreferences) await preference.load()
}

// For the workspace, which does more when the checkouts or provider modes change, and
// checks the Overview's repo is still there.
export const checkoutsPreference = checkouts
export const providerModesPreference = providerModes
export const overviewRepoPreference = overviewRepo

// Loaded by the composable that uses each, when that one starts.
export const themePreference = persistedSetting<Theme>('theme', 'system')
export const editorPreference = persistedSetting<EditorSetting>('editor', DEFAULT_EDITOR, {
  fromStored: editorSettingFrom,
})
export const codeDisplayPreference = persistedSetting<CodeDisplay>('codeDisplay', DEFAULT_CODE_DISPLAY, {
  fromStored: storedCodeDisplay,
})
/** Newer kinds of notification fall back to their defaults. */
export const notificationsPreference = persistedSetting('notifications', DEFAULT_NOTIFICATION_SETTINGS, {
  fromStored: stored => ({ ...DEFAULT_NOTIFICATION_SETTINGS, ...stored }),
})
export const actionsPreference = persistedSetting<Action[]>('actions', [])
export const runPanelCollapsedPreference = persistedSetting('runPanelCollapsed', false)
export const autoSendPreference = persistedSetting('autoSendAfterPush', false)
export const filesSourcePreference = persistedSetting<FileSource>('filesSource', 'remote')
/** How stack names should read. Empty means the default. */
export const stackNameStylePreference = persistedSetting('stackNameStyle', '')

const setFolderView = (folder: FolderId, view: FolderView) =>
  folderViews.set({ ...folderViews.value.value, [folder]: view })

const setFolderFilter = (folder: FilterableFolder, filter: RoleFilter) =>
  folderFilters.set({ ...folderFilters.value.value, [folder]: filter })

const setCodeDisplay = (changes: Partial<CodeDisplay>) =>
  codeDisplayPreference.set({ ...codeDisplayPreference.value.value, ...changes })

const setNotificationSettings = (changes: Partial<NotificationSettings>) =>
  notificationsPreference.set({ ...notificationsPreference.value.value, ...changes })

/** What the viewer set in Settings, and the layout choices the app remembers. */
export function usePreferences() {
  return {
    checkouts: checkouts.value,
    folderViews: folderViews.value,
    setFolderView,
    folderFilters: folderFilters.value,
    setFolderFilter,
    setOverviewRepo: overviewRepo.set,
    overviewFilter: overviewFilter.value,
    setOverviewFilter: overviewFilter.set,
    overviewSort: overviewSort.value,
    setOverviewSort: overviewSort.set,
    ignoredLogins: ignoredLogins.value,
    setIgnoredLogins: ignoredLogins.set,
    countedBots: countedBots.value,
    setCountedBots: countedBots.set,
    reviewBots: reviewBots.value,
    setReviewBots: reviewBots.set,
    requireAllApprovals: requireAllApprovals.value,
    setRequireAllApprovals: requireAllApprovals.set,
    linkRules: linkRules.value,
    setLinkRules: linkRules.set,
    titleFormat: titleFormat.value,
    setTitleFormat: titleFormat.set,
    prListDensity: prListDensity.value,
    setPrListDensity: prListDensity.set,
    replyPlacement: replyPlacement.value,
    setReplyPlacement: replyPlacement.set,
    splitPreview: splitPreview.value,
    setSplitPreview: splitPreview.set,
    showAvatars: showAvatars.value,
    setShowAvatars: showAvatars.set,
    sidebarHidden: sidebarHidden.value,
    setSidebarHidden: sidebarHidden.set,
    uiZoom: uiZoom.value,
    setUiZoom: uiZoom.set,
    contentTextSize: contentTextSize.value,
    setContentTextSize: contentTextSize.set,
    imageMaxWidth: imageMaxWidth.value,
    setImageMaxWidth: imageMaxWidth.set,
    showInMenuBar: showInMenuBar.value,
    setShowInMenuBar: showInMenuBar.set,
    theme: themePreference.value,
    setTheme: themePreference.set,
    editor: editorPreference.value,
    setEditor: editorPreference.set,
    codeDisplay: codeDisplayPreference.value,
    setCodeDisplay,
    notificationSettings: notificationsPreference.value,
    setNotificationSettings,
    actions: actionsPreference.value,
    setActions: actionsPreference.set,
    runPanelCollapsed: runPanelCollapsedPreference.value,
    setRunPanelCollapsed: runPanelCollapsedPreference.set,
    autoSend: autoSendPreference.value,
    setAutoSend: autoSendPreference.set,
  }
}
