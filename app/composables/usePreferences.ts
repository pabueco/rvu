import type { NotificationSettings } from '@core/domain/notifications'
import type { FilterableFolder, FolderId, FolderView, ThreadFolder } from '@core/views/folders'
import type { OverviewSort } from '@core/views/overview'
import type { RoleFilter } from '@core/views/roleFilter'
import type { CodeDisplay } from '~/lib/codeDisplay'
import {
  actionsPreference,
  autoSendPreference,
  checkoutsPreference,
  codeDisplayPreference,
  contentMaxWidthPreference,
  contentTextSizePreference,
  countedBotsPreference,
  editorPreference,
  folderFiltersPreference,
  folderSortsPreference,
  folderViewsPreference,
  ignoredLoginsPreference,
  imageMaxWidthPreference,
  linkRulesPreference,
  notificationsPreference,
  overviewFilterPreference,
  overviewSortPreference,
  prListDensityPreference,
  replyPlacementPreference,
  requireAllApprovalsPreference,
  reviewBotsPreference,
  runPanelCollapsedPreference,
  showAvatarsPreference,
  showInMenuBarPreference,
  sidebarHiddenPreference,
  splitPreviewPreference,
  summaryFoldedPreference,
  themePreference,
  titleFormatPreference,
  uiZoomPreference,
} from './preferences/settings'

export type { PrListDensity, ReplyPlacement, Theme } from './preferences/settings'

const setFolderView = (folder: FolderId, view: FolderView) =>
  folderViewsPreference.set({ ...folderViewsPreference.ref.value, [folder]: view })

const setFolderSort = (folder: ThreadFolder, sort: OverviewSort) =>
  folderSortsPreference.set({ ...folderSortsPreference.ref.value, [folder]: sort })

const setFolderFilter = (folder: FilterableFolder, filter: RoleFilter) =>
  folderFiltersPreference.set({ ...folderFiltersPreference.ref.value, [folder]: filter })

const setCodeDisplay = (changes: Partial<CodeDisplay>) =>
  codeDisplayPreference.set({ ...codeDisplayPreference.ref.value, ...changes })

const setNotificationSettings = (changes: Partial<NotificationSettings>) =>
  notificationsPreference.set({ ...notificationsPreference.ref.value, ...changes })

/** What the viewer set in Settings, and the layout choices the app remembers. */
export function usePreferences() {
  return {
    checkouts: checkoutsPreference.ref,
    folderViews: folderViewsPreference.ref,
    setFolderView,
    folderSorts: folderSortsPreference.ref,
    setFolderSort,
    folderFilters: folderFiltersPreference.ref,
    setFolderFilter,
    overviewFilter: overviewFilterPreference.ref,
    setOverviewFilter: overviewFilterPreference.set,
    overviewSort: overviewSortPreference.ref,
    setOverviewSort: overviewSortPreference.set,
    ignoredLogins: ignoredLoginsPreference.ref,
    setIgnoredLogins: ignoredLoginsPreference.set,
    countedBots: countedBotsPreference.ref,
    setCountedBots: countedBotsPreference.set,
    reviewBots: reviewBotsPreference.ref,
    setReviewBots: reviewBotsPreference.set,
    requireAllApprovals: requireAllApprovalsPreference.ref,
    setRequireAllApprovals: requireAllApprovalsPreference.set,
    linkRules: linkRulesPreference.ref,
    setLinkRules: linkRulesPreference.set,
    titleFormat: titleFormatPreference.ref,
    setTitleFormat: titleFormatPreference.set,
    prListDensity: prListDensityPreference.ref,
    setPrListDensity: prListDensityPreference.set,
    replyPlacement: replyPlacementPreference.ref,
    setReplyPlacement: replyPlacementPreference.set,
    splitPreview: splitPreviewPreference.ref,
    setSplitPreview: splitPreviewPreference.set,
    showAvatars: showAvatarsPreference.ref,
    setShowAvatars: showAvatarsPreference.set,
    sidebarHidden: sidebarHiddenPreference.ref,
    setSidebarHidden: sidebarHiddenPreference.set,
    uiZoom: uiZoomPreference.ref,
    setUiZoom: uiZoomPreference.set,
    contentTextSize: contentTextSizePreference.ref,
    setContentTextSize: contentTextSizePreference.set,
    contentMaxWidth: contentMaxWidthPreference.ref,
    setContentMaxWidth: contentMaxWidthPreference.set,
    imageMaxWidth: imageMaxWidthPreference.ref,
    setImageMaxWidth: imageMaxWidthPreference.set,
    showInMenuBar: showInMenuBarPreference.ref,
    setShowInMenuBar: showInMenuBarPreference.set,
    summaryFolded: summaryFoldedPreference.ref,
    setSummaryFolded: summaryFoldedPreference.set,
    theme: themePreference.ref,
    setTheme: themePreference.set,
    editor: editorPreference.ref,
    setEditor: editorPreference.set,
    codeDisplay: codeDisplayPreference.ref,
    setCodeDisplay,
    notificationSettings: notificationsPreference.ref,
    setNotificationSettings,
    actions: actionsPreference.ref,
    setActions: actionsPreference.set,
    runPanelCollapsed: runPanelCollapsedPreference.ref,
    setRunPanelCollapsed: runPanelCollapsedPreference.set,
    autoSend: autoSendPreference.ref,
    setAutoSend: autoSendPreference.set,
  }
}
