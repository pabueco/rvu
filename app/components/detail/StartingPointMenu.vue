<script setup lang="ts">
import { agoLabel } from '@core/domain/preview'
import type { PrPush } from '@core/domain/prPushes'
import { choiceKey, type StartingPointChoice } from '@core/domain/startingPoint'
import { plural } from '@core/domain/words'
import { GONE_NOTE } from '@core/views/changesSince'
import { pointLabel, pushDescription, pushMenuEntries } from '@core/views/startingPointMenu'
import { STARTING_POINT_BADGES } from '~/lib/badges'

// Where re-reviewing the PR on screen starts, for every tab, and the menu to start elsewhere.
const props = defineProps<{ disabled?: boolean }>()

const { currentPr, ownsCurrentPr, currentCountedThreads } = useWorkspace()
const { pushes, choice, fellBack, options, pick } = useStartingPoint()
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
// Each push's own changes cost compares, so they load only once the menu opens.
const pushChanges = usePushChanges(pushes, open)

/** All changes is no value, so the placeholder shows it, dim. A starting head GitHub no longer has shows as All changes. */
const value = computed(() => (fellBack.value || choice.value.kind === 'all' ? null : choiceKey(choice.value)))

const tooltip = computed(() => {
  if (props.disabled) return 'Applies to Remote'
  if (fellBack.value) return GONE_NOTE
  return undefined
})

function choiceItem(itemChoice: StartingPointChoice, row = pointLabel(itemChoice, pushes.value)): PickerItem {
  return { value: choiceKey(itemChoice), label: pointLabel(itemChoice, pushes.value), row, choice: itemChoice }
}

const optionItems = computed((): PickerItem[] =>
  options.value.map(option => ({
    ...choiceItem(option.choice),
    suffix: `${agoLabel(option.at, now.value)} · ${plural(option.pushes, 'push', 'pushes')}`,
  })),
)

function pushDetail(push: PrPush): string | undefined {
  if (!currentPr.value) return undefined

  const result = pushChanges.value.get(push.key)
  return pushDescription(result, currentPr.value, ownsCurrentPr.value, currentCountedThreads.value)
}

const pushItems = computed((): PickerItem[] => {
  const pr = currentPr.value
  if (!pr) return []

  return pushMenuEntries(pushes.value, pushChanges.value, pr.baseRef).map((entry, index) => {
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
      ...choiceItem({ kind: 'push', key: push.key }, entry.label),
      description: pushDetail(push),
      suffix: agoLabel(push.at, now.value, push.approx),
    }
  })
})

const items = computed((): PickerItem[][] => {
  if (pushItems.value.length === 0) return [optionItems.value]

  return [optionItems.value, [{ type: 'label', label: 'From a push' }, ...pushItems.value]]
})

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
