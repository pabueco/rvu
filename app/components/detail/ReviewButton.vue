<script setup lang="ts">
import type { PendingReviewComment } from '@core/domain/types'

const actions = usePrActions()

const comments = computed(() => actions.pendingReview.value?.comments ?? [])

const tooltip = computed(() => {
  const count = comments.value.length
  if (count) return `${count === 1 ? '1 comment' : `${count} comments`} pending in your review. Submit it in the main thread.`
  return actions.reviewRequested.value ? 'Your review was requested. Write it in the main thread.' : 'Write a review in the main thread'
})

const fileLabel = (c: PendingReviewComment) => `${c.path.split('/').pop()}${c.line ? `:${c.line}` : ''}`

/**
 * A dialog has to wait for the menu to close. It holds on to focus until then,
 * and afterwards would hand it back to its button.
 */
const confirmOpen = ref(false)
let afterClose: (() => void) | null = null
function onMenuClosed(focus: Event) {
  if (!afterClose) return
  focus.preventDefault()
  afterClose()
  afterClose = null
}

const menu = computed(() => [
  [
    { type: 'label' as const, label: 'Pending in your review' },
    ...comments.value.map(comment => ({
      label: fileLabel(comment),
      description: comment.body.trim().split('\n')[0],
      icon: 'i-lucide-message-square',
      onSelect: () => void actions.openPendingComment(comment),
    })),
  ],
  [{
    label: 'Discard pending review…',
    icon: 'i-lucide-trash-2',
    color: 'error' as const,
    onSelect: () => { afterClose = () => { confirmOpen.value = true } },
  }],
])

const discarding = ref(false)
async function discard() {
  discarding.value = true
  await actions.discardPendingReview()
  discarding.value = false
  confirmOpen.value = false
}
</script>

<template>
  <UFieldGroup size="xs" class="shrink-0">
    <AppTooltip shortcut="reviewComment" :text="tooltip">
      <UButton
        icon="i-lucide-list-checks"
        :variant="actions.reviewRequested.value ? 'solid' : 'soft'"
        :color="actions.reviewRequested.value ? 'primary' : 'neutral'"
        label="Review"
        @click="actions.startReview()"
      >
        <template v-if="comments.length" #trailing>
          <UBadge :label="String(comments.length)" size="sm" variant="subtle" color="primary" class="tabular-nums" />
        </template>
      </UButton>
    </AppTooltip>
    <UDropdownMenu
      v-if="comments.length"
      :items="menu"
      :content="{ align: 'end', onCloseAutoFocus: onMenuClosed }"
      :ui="{ content: 'w-80 max-h-96', itemDescription: 'truncate' }"
    >
      <UButton
        icon="i-lucide-chevron-down"
        :variant="actions.reviewRequested.value ? 'solid' : 'soft'"
        :color="actions.reviewRequested.value ? 'primary' : 'neutral'"
        aria-label="Pending comments"
      />
    </UDropdownMenu>
  </UFieldGroup>

  <UModal
    v-model:open="confirmOpen"
    title="Discard your pending review?"
    :description="`Its ${comments.length === 1 ? 'comment is' : `${comments.length} comments are`} deleted from GitHub. This can’t be undone.`"
  >
    <template #body>
      <div class="flex justify-end gap-2">
        <UButton label="Cancel" variant="ghost" color="neutral" :disabled="discarding" @click="confirmOpen = false" />
        <UButton label="Discard" color="error" :loading="discarding" @click="discard" />
      </div>
    </template>
  </UModal>
</template>
