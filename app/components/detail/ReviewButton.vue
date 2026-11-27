<script setup lang="ts">
import { HOVER_POPOVER } from '~/lib/hoverPopover'
import { shortcutKeys } from '~/lib/shortcuts'

const commands = usePrCommands()
const { discardReviewOpen } = useAppDialogs()

const comments = computed(() => commands.pendingReview.value?.comments ?? [])
const hasPending = computed(() => comments.value.length > 0)

// Pending comments show on hover instead of the tooltip, which then says nothing.
const tooltip = computed(() => {
  if (hasPending.value) return undefined
  return commands.reviewRequested.value
    ? 'Your review was requested. Write it in the main thread.'
    : 'Write a review in the main thread'
})

// Always controlled, since the popover settles whether it is when it mounts.
const peeking = ref(false)

function discard() {
  peeking.value = false
  discardReviewOpen.value = true
}
</script>

<template>
  <UPopover
    v-bind="HOVER_POPOVER"
    :content="{ align: 'end' }"
    :open="peeking && hasPending"
    @update:open="(open: boolean) => (peeking = open)"
  >
    <AppTooltip :shortcut="hasPending ? undefined : 'reviewComment'" :text="tooltip">
      <UButton
        icon="i-lucide-list-checks"
        :variant="commands.reviewRequested.value ? 'solid' : 'soft'"
        :color="commands.reviewRequested.value ? 'primary' : 'neutral'"
        label="Review"
        class="shrink-0"
        @click="commands.startReview()"
      >
        <template v-if="hasPending" #trailing>
          <!-- A draft badge would clash with the solid primary button. -->
          <UBadge
            :label="String(comments.length)"
            size="sm"
            :variant="commands.reviewRequested.value ? 'solid' : 'subtle'"
            :color="commands.reviewRequested.value ? 'neutral' : 'draft'"
            class="ms-1 h-4 min-w-4 justify-center px-1 py-0 rounded-full tabular-nums"
            :class="{ 'bg-inverted/70': commands.reviewRequested.value }"
          />
        </template>
      </UButton>
    </AppTooltip>

    <template #content>
      <div class="w-md max-w-[90vw] p-1">
        <p class="flex items-center justify-between gap-3 px-2 pt-1.5 pb-0.5 text-xs font-semibold text-highlighted">
          Pending in your review
          <ShortcutKeys :keys="shortcutKeys('reviewComment')" size="sm" />
        </p>
        <DetailPendingReviewList :comments="comments" @picked="peeking = false" @discard="discard" />
      </div>
    </template>
  </UPopover>
</template>
