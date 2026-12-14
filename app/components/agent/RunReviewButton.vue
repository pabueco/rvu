<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { PullRequest } from '@core/domain/types'
import { REVIEW_ICON } from '~/lib/badges'

/** Run review: a button with one review type, else a menu of them, in Settings' order. */
const props = defineProps<{
  pr: PullRequest
  /** In a line of text, as the review line has it: ghost, and without its icon. */
  quiet?: boolean
}>()

const { reviewTypes } = usePreferences()
const { runReview, blocker } = useAgentReviews()
const { openSettings } = useAppDialogs()
const attempt = useAttempt()

const blocked = computed(() => blocker(props.pr))
const look = computed(() =>
  props.quiet ? { variant: 'ghost' as const, icon: undefined } : { variant: 'soft' as const, icon: 'i-lucide-play' },
)
const onlyType = computed(() => (reviewTypes.value.length === 1 ? reviewTypes.value[0]! : null))

const run = (typeId: string) => void attempt(() => runReview(props.pr, typeId))

const menu = computed((): DropdownMenuItem[][] => {
  const types = reviewTypes.value.map(type => ({ label: type.name, icon: REVIEW_ICON, onSelect: () => run(type.id) }))
  const edit = { label: 'Edit review types…', icon: 'i-lucide-settings', onSelect: () => openSettings('agents') }
  return types.length > 0 ? [types, [edit]] : [[edit]]
})
</script>

<template>
  <UDropdownMenu v-if="!onlyType && !blocked" :items="menu" :content="{ align: 'start' }">
    <UButton
      label="Run review"
      :icon="look.icon"
      trailing-icon="i-lucide-chevron-down"
      size="sm"
      :variant="look.variant"
      color="neutral"
    />
  </UDropdownMenu>
  <AppTooltip v-else :text="blocked?.message">
    <UButton
      label="Run review"
      :icon="look.icon"
      size="sm"
      :variant="look.variant"
      color="neutral"
      :disabled="blocked !== null"
      @click="onlyType && run(onlyType.id)"
    />
  </AppTooltip>
</template>
