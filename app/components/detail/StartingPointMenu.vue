<script setup lang="ts">
import { agoLabel } from '@core/domain/preview'
import type { PrPush } from '@core/domain/prPushes'
import { choiceKey, type StartingPointChoice } from '@core/domain/startingPoint'
import { plural } from '@core/domain/words'
import { GONE_NOTE } from '@core/views/changesSince'
import {
  filesChangedSince,
  pointLabel,
  pushCompares,
  pushDescription,
  pushesLoading,
  pushMenuEntries,
  reviewCompares,
  reviewRow,
} from '@core/views/startingPointMenu'
import { STARTING_POINT_BADGES } from '~/lib/badges'
import { nowIso } from '~/lib/time'
import type { StartingPointOption } from '~/composables/useStartingPoint'

// Where re-reviewing the PR on screen starts, for every tab, and the menu to start elsewhere.
const props = defineProps<{ disabled?: boolean }>()

const { currentPr, ownsCurrentPr, currentPrThreads } = useWorkspace()
const { pushes, words, choice, fellBack, options, pick } = useStartingPoint()
const now = useNow(60_000)

/** A menu row. The button shows its `label`, and the row itself its own words, `row`, with `suffix` on the right. */
interface PickerItem {
  type?: 'label'
  value?: string
  label: string
  row?: string
  choice?: StartingPointChoice
  description?: string
  suffix?: string
  disabled?: boolean
  ui?: { itemLabel: string }
}

const open = ref(false)

const reviews = computed(() => options.value.flatMap(option => (option.section === 'reviews' ? [option.review] : [])))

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
  const pr = currentPr.value
  const sinceReviews = pr ? reviewCompares(reviews.value, { head: pr.headOid, at: nowIso() }) : []

  return [...pushCompares(pushes.value), ...sinceReviews]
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

const showsLoadingRow = computed(() => loadingPushes.value || holdsLoadingRow.value)

/** All changes is no value, so the placeholder shows it, dim. A starting head GitHub no longer has shows as All changes. */
const value = computed(() => (fellBack.value || choice.value.kind === 'all' ? null : choiceKey(choice.value)))

const tooltip = computed(() => {
  if (props.disabled) return 'Applies to Remote'
  if (fellBack.value) return GONE_NOTE
  return undefined
})

function choiceItem(itemChoice: StartingPointChoice, row = pointLabel(itemChoice, words.value)): PickerItem {
  return { value: choiceKey(itemChoice), label: pointLabel(itemChoice, words.value), row, choice: itemChoice }
}

const optionSuffix = (option: StartingPointOption) =>
  `${agoLabel(option.at, now.value)} · ${plural(option.pushes, 'push', 'pushes')}`

const topItems = computed((): PickerItem[] =>
  options.value.flatMap(option =>
    option.section === 'top' ? [{ ...choiceItem(option.choice), suffix: optionSuffix(option) }] : [],
  ),
)

const reviewItems = computed((): PickerItem[] =>
  options.value.flatMap(option => {
    if (option.section !== 'reviews') return []

    return [
      {
        ...choiceItem(option.choice, reviewRow(option.review, words.value.viewer)),
        description: filesChangedSince(menuChanges.value.get(choiceKey(option.choice))),
        suffix: optionSuffix(option),
      },
    ]
  }),
)

function pushDetail(push: PrPush): string | undefined {
  if (!currentPr.value) return undefined

  const result = menuChanges.value.get(push.key)
  return pushDescription(result, currentPr.value, ownsCurrentPr.value, currentPrThreads.value)
}

const pushItems = computed((): PickerItem[] => {
  const pr = currentPr.value
  if (!pr) return []

  if (showsLoadingRow.value) return [LOADING_ROW]

  return pushMenuEntries(pushes.value, menuChanges.value, pr.baseRef, value.value).map((entry, index) => {
    if (entry.kind === 'restacks') {
      return {
        value: `restacks:${index}`,
        label: entry.text,
        row: entry.text,
        disabled: true,
        ui: { itemLabel: STARTING_POINT_BADGES.restacked.text },
      }
    }

    const { push } = entry
    return {
      ...choiceItem({ kind: 'push', key: push.key }, push.actor ?? 'Someone'),
      description: pushDetail(push),
      suffix: agoLabel(push.at, now.value, push.approx),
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
          content: 'w-80 max-h-(--reka-combobox-content-available-height)',
          itemDescription: 'whitespace-normal',
        }"
        aria-label="Starting point"
        @update:model-value="pickKey"
      >
        <template #item-label="{ item }">{{ item.row }}</template>
        <template #item-trailing="{ item }">
          <span v-if="item.suffix" class="text-dimmed">{{ item.suffix }}</span>
        </template>
      </USelectMenu>
    </span>
  </AppTooltip>
</template>
