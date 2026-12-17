<script setup lang="ts">
import type { Item, ItemAnswer } from '@core/agents/reports'
import type { ButtonProps } from '@nuxt/ui'
import { ITEM_ANSWER_BADGES } from '~/lib/badges'
import type { ShortcutId } from '~/lib/shortcuts'

/**
 * Agree, Done and Dismiss. `inHeader` draws them as a thread's Resolve and Mark done, for an item's card in the diff:
 * the shortcuts there are the files', and a narrow card has room only for the icons.
 */
const props = defineProps<{ item: Item; inHeader?: boolean }>()

const { answer } = useReports()
const attempt = useAttempt()

const ANSWERS: { kind: ItemAnswer['kind']; label: string; shortcut: ShortcutId }[] = [
  { kind: 'agree', label: 'Agree', shortcut: 'agree' },
  { kind: 'done', label: 'Done', shortcut: 'markDone' },
  { kind: 'dismiss', label: 'Dismiss', shortcut: 'toggleSelecting' },
]

function variantOf(kind: ItemAnswer['kind'], chosen: boolean): ButtonProps['variant'] {
  if (!props.inHeader) return chosen ? 'solid' : 'soft'
  if (chosen) return 'soft'
  return kind === 'agree' ? 'outline' : 'ghost'
}

const answers = computed(() =>
  ANSWERS.map(({ kind, label, shortcut }) => {
    const chosen = props.item.answer?.kind === kind
    return {
      kind,
      label,
      chosen,
      shortcut: props.inHeader ? undefined : shortcut,
      variant: variantOf(kind, chosen),
      icon: ITEM_ANSWER_BADGES[kind].icon,
    }
  }),
)

const size = computed(() => (props.inHeader ? undefined : 'sm'))
const ui = computed(() => (props.inHeader ? { label: 'hidden @min-[30rem]:inline' } : undefined))
</script>

<template>
  <AppTooltip v-for="each in answers" :key="each.kind" :text="each.label" :shortcut="each.shortcut">
    <UButton
      :label="each.label"
      :icon="each.icon"
      :variant="each.variant"
      :aria-label="each.label"
      :aria-pressed="each.chosen"
      :size="size"
      :ui="ui"
      color="neutral"
      :class="{ 'ms-auto': each.kind === 'dismiss' && !inHeader }"
      @click="attempt(() => answer(item, each.kind))"
    />
  </AppTooltip>
</template>
