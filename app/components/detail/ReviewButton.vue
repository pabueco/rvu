<script setup lang="ts">
import type { PendingReviewComment } from '@core/domain/types'
import { plural } from '@core/domain/words'

const commands = usePrCommands()

const comments = computed(() => commands.pendingReview.value?.comments ?? [])

const tooltip = computed(() => {
  const count = comments.value.length
  if (count) return `${plural(count, 'comment')} pending in your review. Submit it in the main thread.`
  return commands.reviewRequested.value
    ? 'Your review was requested. Write it in the main thread.'
    : 'Write a review in the main thread'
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
      onSelect: () => void commands.openPendingComment(comment),
    })),
  ],
  [
    {
      label: 'Discard pending review…',
      icon: 'i-lucide-trash-2',
      color: 'error' as const,
      onSelect: () => {
        afterClose = () => {
          confirmOpen.value = true
        }
      },
    },
  ],
])

const discarding = ref(false)
async function discard() {
  discarding.value = true
  await commands.discardPendingReview()
  discarding.value = false
  confirmOpen.value = false
}
</script>

<template>
  <UFieldGroup class="shrink-0">
    <AppTooltip shortcut="reviewComment" :text="tooltip">
      <UButton
        icon="i-lucide-list-checks"
        :variant="commands.reviewRequested.value ? 'solid' : 'soft'"
        :color="commands.reviewRequested.value ? 'primary' : 'neutral'"
        label="Review"
        @click="commands.startReview()"
      >
        <template v-if="comments.length" #trailing>
          <!--
            A draft badge would clash with the solid primary button. The badge also takes
            the field group's corners as if it were one of its buttons, hence the forced round.
          -->
          <UBadge
            :label="String(comments.length)"
            size="sm"
            :variant="commands.reviewRequested.value ? 'solid' : 'subtle'"
            :color="commands.reviewRequested.value ? 'neutral' : 'draft'"
            class="ms-1 h-4 min-w-4 justify-center px-1 py-0 rounded-full! tabular-nums"
            :class="{ 'bg-inverted/70': commands.reviewRequested.value }"
          />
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
        :variant="commands.reviewRequested.value ? 'solid' : 'soft'"
        :color="commands.reviewRequested.value ? 'primary' : 'neutral'"
        aria-label="Pending comments"
      />
    </UDropdownMenu>
  </UFieldGroup>

  <UModal
    v-model:open="confirmOpen"
    title="Discard your pending review?"
    :description="`Its ${plural(comments.length, 'comment')} ${comments.length === 1 ? 'is' : 'are'} deleted from GitHub. This can’t be undone.`"
  >
    <template #body>
      <div class="flex justify-end gap-2">
        <UButton label="Cancel" variant="ghost" color="neutral" :disabled="discarding" @click="confirmOpen = false" />
        <UButton label="Discard" color="error" :loading="discarding" @click="discard" />
      </div>
    </template>
  </UModal>
</template>
