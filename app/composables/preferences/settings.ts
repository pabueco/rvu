import { storedActions, type Action } from '@core/actions/action'
import { NO_INSPECTION } from '@core/actions/inspection'
import { storedAgents, type Agent } from '@core/agents/agent'
import { DEFAULT_APPROVAL_RULES } from '@core/domain/approval'
import type { LinkRule } from '@core/domain/commentLinks'
import { DEFAULT_EDITOR, editorSettingFrom, type EditorSetting } from '@core/domain/editor'
import { DEFAULT_NOTIFICATION_SETTINGS } from '@core/domain/notifications'
import type { FileSource } from '@core/domain/prFiles'
import type { Provider } from '@core/domain/prLinks'
import { DEFAULT_TITLE_FORMAT } from '@core/domain/prTitle'
import { DEFAULT_FOLDER_VIEWS, type FilterableFolder, type ThreadFolder } from '@core/views/folders'
import type { PeopleFilter } from '@core/views/activity'
import type { ActivityCategory } from '@core/views/activityLines'
import type { OverviewSort } from '@core/views/overview'
import type { FileScope } from '@core/views/prSearch'
import type { RoleFilter } from '@core/views/roleFilter'
import type { MatchOptions } from '@core/views/textMatch'
import { DEFAULT_CODE_DISPLAY, storedCodeDisplay, type CodeDisplay } from '~/lib/codeDisplay'
import { clampedReading, DEFAULT_DOCUMENT_READING, storedReading, type DocumentReading } from '~/lib/documentReading'
import { clampSize, CONTENT_MAX_WIDTH, CONTENT_TEXT_SIZE, IMAGE_MAX_WIDTH, UI_ZOOM } from '~/lib/displaySize'
import { persistedSetting } from './persistedSetting'

export type PrListDensity = 'default' | 'compact'
export type ReplyPlacement = 'bottom' | 'right'
export type Theme = 'system' | 'light' | 'dark'

const DEFAULT_FOLDER_FILTERS: Record<FilterableFolder, RoleFilter> = { inbox: 'all', waiting: 'all', actions: 'all' }

// Loaded by the workspace as it starts, before anything is shown.

/** What Inspect runs, by action id. */
export const inspectionPreference = persistedSetting('inspection', NO_INSPECTION, {
  fromStored: stored => ({ ...NO_INSPECTION, ...stored }),
})
export const checkoutsPreference = persistedSetting<Record<string, string>>('checkouts', {})
/** Only what the viewer chose. A repo that isn't here is on auto. */
export const providerModesPreference = persistedSetting<Record<string, Provider>>('providers', {})
// Folders added since these were saved get their defaults.
export const folderViewsPreference = persistedSetting('folderViews', DEFAULT_FOLDER_VIEWS, {
  fromStored: stored => ({ ...DEFAULT_FOLDER_VIEWS, ...stored }),
})
const DEFAULT_FOLDER_SORTS: Record<ThreadFolder, OverviewSort> = { inbox: 'activity', waiting: 'activity' }

export const folderSortsPreference = persistedSetting('folderSorts', DEFAULT_FOLDER_SORTS, {
  fromStored: stored => ({ ...DEFAULT_FOLDER_SORTS, ...stored }),
})
export const folderFiltersPreference = persistedSetting('folderFilters', DEFAULT_FOLDER_FILTERS, {
  fromStored: stored => ({ ...DEFAULT_FOLDER_FILTERS, ...stored }),
})
/** As picked. The workspace checks it's still one of the repos. */
export const overviewRepoPreference = persistedSetting<string | null>('overviewRepo', null)
export const overviewFilterPreference = persistedSetting<RoleFilter>('overviewFilter', 'all')
export const overviewSortPreference = persistedSetting<OverviewSort>('overviewSort', 'waiting')
/** As picked. The activity page checks it's still one of the repos. */
export const activityRepoPreference = persistedSetting<string | null>('activityRepo', null)
export const activityFilterPreference = persistedSetting<RoleFilter>('activityFilter', 'all')
export const activityPeoplePreference = persistedSetting<PeopleFilter | null>('activityPeople', null)
export const activityCategoriesPreference = persistedSetting<ActivityCategory[]>('activityCategories', [])
/** When the viewer last read the activity page, where "You were here" sits. */
export const activitySeenAtPreference = persistedSetting<string | null>('activitySeenAt', null)
export const ignoredLoginsPreference = persistedSetting<string[]>('ignoredLogins', [])
export const countedBotsPreference = persistedSetting<string[]>('countedBots', [])
/** Bots whose reviews count toward a PR's approvals. Apart from `countedBots`, as a bot's comments can be worth reading while its verdict isn't one anyone waits for. */
export const reviewBotsPreference = persistedSetting<string[]>('reviewBots', [])
export const requireAllApprovalsPreference = persistedSetting(
  'requireAllApprovals',
  DEFAULT_APPROVAL_RULES.requireAllApprovals,
)
export const linkRulesPreference = persistedSetting<LinkRule[]>('linkRules', [])
export const titleFormatPreference = persistedSetting('prTitleFormat', DEFAULT_TITLE_FORMAT)
export const prListDensityPreference = persistedSetting<PrListDensity>('prListDensity', 'default')
export const replyPlacementPreference = persistedSetting<ReplyPlacement>('replyPlacement', 'bottom')
export const splitPreviewPreference = persistedSetting('splitPreview', false)
export const showAvatarsPreference = persistedSetting('showAvatars', true)
export const sidebarHiddenPreference = persistedSetting('sidebarHidden', false)
// Clamped as they're set. A saved value loads as it is.
export const uiZoomPreference = persistedSetting('uiZoom', UI_ZOOM.default, {
  normalize: next => clampSize(next, UI_ZOOM),
})
export const contentTextSizePreference = persistedSetting('contentTextSize', CONTENT_TEXT_SIZE.default, {
  normalize: next => clampSize(next, CONTENT_TEXT_SIZE),
})
export const contentMaxWidthPreference = persistedSetting('contentMaxWidth', CONTENT_MAX_WIDTH.default, {
  normalize: next => clampSize(next, CONTENT_MAX_WIDTH),
})
export const documentReadingPreference = persistedSetting<DocumentReading>(
  'documentReading',
  DEFAULT_DOCUMENT_READING,
  {
    fromStored: storedReading,
    normalize: clampedReading,
  },
)
/** Marks, bands and comment cards in every document. */
export const documentMarksHiddenPreference = persistedSetting('documentMarksHidden', false)
export const imageMaxWidthPreference = persistedSetting('imageMaxWidth', IMAGE_MAX_WIDTH.default, {
  normalize: next => clampSize(next, IMAGE_MAX_WIDTH),
})
export const showInMenuBarPreference = persistedSetting('showInMenuBar', true)
export const agentsPreference = persistedSetting<Agent[]>('agents', [], { fromStored: storedAgents })
/** As picked. The default agent is the first one when it's unset or gone. */
export const defaultAgentPreference = persistedSetting<string | null>('questionAgent', null)

const workspacePreferences = [
  inspectionPreference,
  checkoutsPreference,
  providerModesPreference,
  folderViewsPreference,
  folderSortsPreference,
  folderFiltersPreference,
  overviewRepoPreference,
  overviewFilterPreference,
  overviewSortPreference,
  activityRepoPreference,
  activityFilterPreference,
  activityPeoplePreference,
  activityCategoriesPreference,
  activitySeenAtPreference,
  ignoredLoginsPreference,
  countedBotsPreference,
  reviewBotsPreference,
  requireAllApprovalsPreference,
  linkRulesPreference,
  titleFormatPreference,
  prListDensityPreference,
  replyPlacementPreference,
  splitPreviewPreference,
  showAvatarsPreference,
  sidebarHiddenPreference,
  uiZoomPreference,
  contentTextSizePreference,
  contentMaxWidthPreference,
  imageMaxWidthPreference,
  documentReadingPreference,
  documentMarksHiddenPreference,
  showInMenuBarPreference,
  agentsPreference,
  defaultAgentPreference,
]

/** The workspace's settings, one after another. */
export async function loadPreferences() {
  for (const preference of workspacePreferences) await preference.load()
}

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
export const actionsPreference = persistedSetting<Action[]>('actions', [], { fromStored: storedActions })
/** Behavior, Problems and Check came once, so deleting them is for good. */
export const inspectionDefaultsAddedPreference = persistedSetting('inspectionDefaultsAdded', false)
/** Whether the run panel is open on every PR. A run in a terminal opens it for its PR on its own. */
export const runPanelOpenPreference = persistedSetting('runPanelOpen', false)
export const autoSendPreference = persistedSetting('autoSendAfterPush', false)
export const filesSourcePreference = persistedSetting<FileSource>('filesSource', 'remote')

export type SearchSettings = MatchOptions & { scope: FileScope }
const DEFAULT_SEARCH_SETTINGS: SearchSettings = { scope: 'whole', wholeWord: false, matchCase: false }
/** How the PR search matches, remembered across PRs. */
export const searchOptionsPreference = persistedSetting<SearchSettings>('searchOptions', DEFAULT_SEARCH_SETTINGS, {
  fromStored: stored => ({ ...DEFAULT_SEARCH_SETTINGS, ...stored }),
})
/** How stack names should read. Empty means the default. */
export const stackNameStylePreference = persistedSetting('stackNameStyle', '')
