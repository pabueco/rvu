<script setup lang="ts">
import { agoLabel } from '@core/domain/preview'
import type { PrPush } from '@core/domain/prPushes'
import { choiceKey, type StartingPointChoice } from '@core/domain/startingPoint'
import type { Actor } from '@core/domain/types'
import { GONE_NOTE } from '@core/views/changesSince'
import { sinceTime } from '@core/views/conversationSince'
import {
  allChangesDescription,
  NOTHING_NEW,
  optionCompares,
  pointLabel,
  pushCompares,
  pushDescription,
  pushesLoading,
  pushMenuEntries,
  reviewerName,
  sinceDescription,
} from '@core/views/startingPointMenu'
import { reviewStateBadge, STARTING_POINT_BADGES, type Badge, type ReviewStateBadge } from '~/lib/badges'
import { nowIso } from '~/lib/time'
import type { StartingPointOption } from '~/composables/useStartingPoint'

// Where re-reviewing the subject on screen starts, for every tab, and the menu to start elsewhere.
const props = defineProps<{ disabled?: boolean }>()

const { currentSubject, ownsSubject, subjectThreads, currentGroups } = useWorkspace()
const { pushes, words, choice, fellBack, options, pick } = useStartingPoint()
const { remoteFiles } = useFiles()
const now = useNow(60_000)

/** The PR the picker compares: the subject's own, or a stack's compared as one. */
const comparedPr = computed(() => currentSubject.value?.snapshot.pr ?? null)

/** All changes' files: the stack's combined diff's, which no one PR's stats count, or the PR's own. */
const allChangedFiles = computed(() =>
  currentSubject.value?.kind === 'stack' ? remoteFiles.value?.length : comparedPr.value?.stats?.changedFiles,
)

/** What starts a row, in one column: whoever's review or push it is, or an icon. */
type RowMark = { kind: 'face'; actor: Actor | null } | ({ kind: 'icon' } & Pick<Badge, 'icon' | 'text'>)

/** A menu row. The button shows its `label`, and the row itself its own words, `row`, with when it was on the right. */
interface PickerItem {
  type?: 'label'
  value?: string
  label: string
  row?: string
  mark?: RowMark
  verdict?: ReviewStateBadge
  choice?: StartingPointChoice
  description?: string
  ago?: string
  disabled?: boolean
  ui?: { itemLabel?: string; itemDescription?: string }
}

const open = ref(false)

/** Shown at least this long once it shows, so it doesn't flash. */
const LOADING_ROW_MIN_MS = 200
const LOADING_ROW: PickerItem = {
  value: 'loading:pushes',
  label: 'Loading pushes…',
  row: 'Loading pushes…',
  disabled: true,
}

// Each row's changes cost a compare, so they load only once the menu opens.
const menuChanges = useMenuChanges(() => {
  const pr = comparedPr.value
  const sinceOptions = pr ? optionCompares(options.value, { head: pr.headOid, at: nowIso() }) : []

  return [...pushCompares(pushes.value), ...sinceOptions]
}, open)

const loadingPushes = computed(() => pushesLoading(pushes.value, menuChanges.value))

// The row waits out its minimum before giving way to the pushes.
const holdsLoadingRow = ref(false)
let releaseLoadingRow: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(releaseLoadingRow))

// Compares only start on opening, so closed, the pushes stay unanswered without anyone looking.
watch(
  () => open.value && loadingPushes.value,
  loading => {
    if (!loading) return

    holdsLoadingRow.value = true
    clearTimeout(releaseLoadingRow)
    releaseLoadingRow = setTimeout(() => (holdsLoadingRow.value = false), LOADING_ROW_MIN_MS)
  },
)

// Only while open: closed, the pushes stay unanswered, and the button names a picked push from its row.
const showsLoadingRow = computed(() => open.value && (loadingPushes.value || holdsLoadingRow.value))

/** All changes is no value, so the placeholder shows it, dim. A starting head GitHub no longer has shows as All changes. */
const value = computed(() => (fellBack.value || choice.value.kind === 'all' ? null : choiceKey(choice.value)))

const tooltip = computed(() => {
  if (props.disabled) return 'Applies to Remote'
  if (fellBack.value) return GONE_NOTE
  return undefined
})

const DIMMED = { itemLabel: 'text-dimmed', itemDescription: 'text-dimmed' }

/** A pickable row. One that would show nothing new is dimmed, though it can still be picked. */
function choiceItem(
  itemChoice: StartingPointChoice,
  fields: Pick<PickerItem, 'row' | 'mark' | 'verdict' | 'description' | 'ago'>,
): PickerItem {
  return {
    value: choiceKey(itemChoice),
    label: pointLabel(itemChoice, words.value),
    choice: itemChoice,
    ...fields,
    ui: fields.description === NOTHING_NEW ? DIMMED : undefined,
  }
}

/** What picking an option shows, as the tabs will count it then. */
function optionDescription(option: StartingPointOption): string | undefined {
  const pr = comparedPr.value
  if (!pr) return undefined
  if (option.point.kind === 'all') return allChangesDescription(allChangedFiles.value, subjectThreads.value)

  const since = sinceTime(option.choice, option.point, pushes.value)
  const result = menuChanges.value.get(choiceKey(option.choice))
  return sinceDescription(result, currentGroups.value, since, remoteFiles.value)
}

const topMark = (option: StartingPointOption): RowMark => ({
  kind: 'icon',
  ...(option.choice.kind === 'all' ? STARTING_POINT_BADGES.all : STARTING_POINT_BADGES.looked),
})

const topItems = computed((): PickerItem[] =>
  options.value.flatMap(option => {
    if (option.section !== 'top') return []

    return [
      choiceItem(option.choice, {
        row: pointLabel(option.choice, words.value),
        mark: topMark(option),
        description: optionDescription(option),
        ago: agoLabel(option.at, now.value),
      }),
    ]
  }),
)

const reviewItems = computed((): PickerItem[] =>
  options.value.flatMap(option => {
    if (option.section !== 'reviews') return []

    const { review } = option
    return [
      choiceItem(option.choice, {
        row: reviewerName(review, words.value.viewer),
        mark: { kind: 'face', actor: review.actor ?? null },
        verdict: reviewStateBadge(review.reviewState),
        description: optionDescription(option),
        ago: agoLabel(option.at, now.value),
      }),
    ]
  }),
)

function pushDetail(push: PrPush): string | undefined {
  if (!comparedPr.value) return undefined

  const result = menuChanges.value.get(push.key)
  return pushDescription(result, comparedPr.value, ownsSubject.value, subjectThreads.value)
}

// Pushes name their pusher by login only, so a bot shows as a person would.
const pusher = (push: PrPush): Actor | null => (push.actor ? { login: push.actor, kind: 'user' } : null)

function pushItem(push: PrPush): PickerItem {
  return choiceItem(
    { kind: 'push', key: push.key },
    {
      row: push.actor ?? 'Someone',
      mark: { kind: 'face', actor: pusher(push) },
      description: pushDetail(push),
      ago: agoLabel(push.at, now.value, push.approx),
    },
  )
}

const pushItems = computed((): PickerItem[] => {
  const pr = comparedPr.value
  if (!pr) return []

  if (showsLoadingRow.value) {
    // The picked push keeps its row, which the button takes its label from.
    const picked = pushes.value.find(push => push.key === value.value)
    return picked ? [pushItem(picked), LOADING_ROW] : [LOADING_ROW]
  }

  return pushMenuEntries(pushes.value, menuChanges.value, pr.baseRef, value.value).map((entry, index) => {
    if (entry.kind === 'push') return pushItem(entry.push)

    const { icon, text } = STARTING_POINT_BADGES.restacked
    return {
      value: `restacks:${index}`,
      label: entry.text,
      row: entry.text,
      mark: { kind: 'icon', icon, text },
      ago: agoLabel(entry.at, now.value),
      disabled: true,
      ui: { itemLabel: text },
    }
  })
})

/** A labelled group of rows, or none when it has no rows. */
const section = (label: string, rows: PickerItem[]): PickerItem[][] =>
  rows.length > 0 ? [[{ type: 'label', label }, ...rows]] : []

const items = computed((): PickerItem[][] => [
  topItems.value,
  ...section('Since a review', reviewItems.value),
  ...section('From a push', pushItems.value),
])

/** Clearing gives no key, and the All changes row gives 'all'. */
function pickKey(key: string | null | undefined) {
  if (!key || key === 'all') {
    pick({ kind: 'all' })
    return
  }

  const picked = items.value.flat().find(item => item.value === key)?.choice
  if (picked) pick(picked)
}
</script>

<template>
  <AppTooltip :text="tooltip">
    <!-- The tooltip goes on this, because a disabled select gets no pointer events. -->
    <span class="inline-flex min-w-0">
      <USelectMenu
        v-model:open="open"
        :model-value="value"
        :items="items"
        value-key="value"
        :search-input="false"
        :icon="STARTING_POINT_BADGES.point.icon"
        clear
        placeholder="All changes"
        variant="ghost"
        color="neutral"
        :disabled="disabled"
        :content="{ align: 'end' }"
        :ui="{
          leadingIcon: STARTING_POINT_BADGES.point.text,
          content: 'w-88 max-h-(--reka-combobox-content-available-height)',
          itemDescription: 'whitespace-normal',
        }"
        aria-label="Starting point"
        @update:model-value="pickKey"
      >
        <template #item-leading="{ item }">
          <!-- 1px down, so the mark centres on the first line, which is 20px tall. -->
          <DetailMessageAvatar v-if="item.mark?.kind === 'face'" :actor="item.mark.actor" size="row" class="my-px" />
          <UIcon
            v-else-if="item.mark"
            :name="item.mark.icon"
            class="my-px size-[18px] shrink-0"
            :class="item.mark.text"
          />
        </template>
        <template #item-label="{ item }">
          <span class="flex items-center gap-1.5">
            <span class="truncate">{{ item.row }}</span>
            <AppTooltip v-if="item.verdict" :text="item.verdict.label">
              <UIcon
                :name="item.verdict.icon"
                class="size-3.5 shrink-0"
                :class="item.verdict.text"
                role="img"
                :aria-label="item.verdict.label"
              />
            </AppTooltip>
          </span>
        </template>
        <template #item-trailing="{ item }">
          <span v-if="item.ago" class="text-dimmed">{{ item.ago }}</span>
        </template>
      </USelectMenu>
    </span>
  </AppTooltip>
</template>
