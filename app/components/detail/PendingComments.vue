<script setup lang="ts">
import type { PendingReviewComment } from '@core/domain/types'
import { plural } from '@core/domain/words'

defineProps<{ comments: PendingReviewComment[] }>()

const { discardReviewOpen } = useAppDialogs()

const open = ref(false)

/**
 * The confirmation has to wait for the popover to close. It holds on to focus until
 * then, and afterwards would hand it back to its button.
 */
let discardAfterClose = false
function discard() {
  discardAfterClose = true
  open.value = false
}
function onClosed(focus: Event) {
  if (!discardAfterClose) return
  focus.preventDefault()
  discardAfterClose = false
  discardReviewOpen.value = true
}
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'start', onCloseAutoFocus: onClosed }">
    <AppTooltip text="Comments in your pending review. They go out with this review.">
      <UButton variant="ghost" color="neutral" :label="plural(comments.length, 'pending comment')" />
    </AppTooltip>
    <template #content>
      <div class="w-md max-w-[90vw] p-1">
        <DetailPendingReviewList :comments="comments" @picked="open = false" @discard="discard" />
      </div>
    </template>
  </UPopover>
</template>
