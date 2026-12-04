<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { agoLabel } from '@core/domain/preview'
import type { PrPush } from '@core/domain/prPushes'
import { isAuthor } from '@core/domain/roles'
import type { StartingPointChoice } from '@core/domain/startingPoint'
import { plural } from '@core/domain/words'
import { countedThreads } from '@core/views/changesSince'
import { pointLabel, pushDescription, pushMenuEntries } from '@core/views/summaryCard'
import { SUMMARY_BADGES } from '~/lib/badges'

// Where re-reviewing the PR on screen starts, and the menu to start elsewhere.
const { currentPr, viewer, threads } = useWorkspace()
const { pushes, choice, fellBack, options, pick } = useStartingPoint()
const now = useNow(60_000)

/** A menu line, with its time and push count on the right. */
interface MenuItem extends DropdownMenuItem {
  suffix?: string
}

const open = ref(false)
// Each push's own changes cost compares, so they load only once the menu opens.
const pushChanges = usePushChanges(pushes, open)

/** A starting head GitHub no longer has shows as All changes, which is what the card then counts. */
const shownChoice = computed<StartingPointChoice>(() => (fellBack.value ? { kind: 'all' } : choice.value))
const label = computed(() => pointLabel(shownChoice.value, pushes.value))

const isShown = (candidate: StartingPointChoice) => {
  const shown = shownChoice.value
  if (candidate.kind === 'push') return shown.kind === 'push' && shown.key === candidate.key

  return candidate.kind === shown.kind
}

const optionItems = computed((): MenuItem[] =>
  options.value.map(option => ({
    label: pointLabel(option.choice, pushes.value),
    suffix: `${agoLabel(option.at, now.value)} · ${plural(option.pushes, 'push', 'pushes')}`,
    type: 'checkbox' as const,
    checked: isShown(option.choice),
    onSelect: () => pick(option.choice),
  })),
)

const own = computed(() => Boolean(currentPr.value && viewer.value && isAuthor(currentPr.value, viewer.value)))
const counted = computed(() => countedThreads(threads.value.filter(view => view.pr.key === currentPr.value?.key)))

function pushDetail(push: PrPush): string | undefined {
  const result = pushChanges.value.get(push.key)
  if (result?.kind !== 'ready' || !currentPr.value) return undefined

  return pushDescription(result.changes, currentPr.value, own.value, counted.value)
}

const pushItems = computed((): MenuItem[] => {
  const pr = currentPr.value
  if (!pr) return []

  return pushMenuEntries(pushes.value, pushChanges.value, pr.baseRef).map(entry => {
    if (entry.kind === 'restacks') {
      return { label: entry.text, disabled: true, ui: { itemLabel: SUMMARY_BADGES.restacked.text } }
    }

    const { push } = entry
    const pushChoice: StartingPointChoice = { kind: 'push', key: push.key }
    return {
      label: entry.label,
      description: pushDetail(push),
      suffix: agoLabel(push.at, now.value, push.approx),
      type: 'checkbox' as const,
      checked: isShown(pushChoice),
      onSelect: () => pick(pushChoice),
    }
  })
})

const items = computed((): MenuItem[][] => {
  if (pushItems.value.length === 0) return [optionItems.value]

  return [optionItems.value, [{ type: 'label', label: 'From a push' }, ...pushItems.value]]
})
</script>

<template>
  <UDropdownMenu
    v-model:open="open"
    :items="items"
    :content="{ align: 'start' }"
    :ui="{ content: 'w-80', itemDescription: 'whitespace-normal' }"
  >
    <UButton
      :icon="SUMMARY_BADGES.point.icon"
      :label="label"
      trailing-icon="i-lucide-chevron-down"
      variant="ghost"
      color="neutral"
      :ui="{ leadingIcon: SUMMARY_BADGES.point.text, trailingIcon: 'text-dimmed' }"
    />
    <template #item-trailing="{ item }">
      <span v-if="item.suffix" class="text-dimmed">{{ item.suffix }}</span>
    </template>
  </UDropdownMenu>
</template>
