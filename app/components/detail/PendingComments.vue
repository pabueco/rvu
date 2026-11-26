<script setup lang="ts">
import type { PendingReviewComment } from '@core/domain/types'
import { plural } from '@core/domain/words'
import { pendingCommentItems } from './pendingComments'

const props = defineProps<{ comments: PendingReviewComment[] }>()
const { openPendingComment } = usePrCommands()

const items = computed(() => [pendingCommentItems(props.comments, comment => void openPendingComment(comment))])
</script>

<template>
  <UDropdownMenu
    :items="items"
    :content="{ align: 'start' }"
    :ui="{ content: 'w-80 max-h-96', itemDescription: 'truncate' }"
  >
    <AppTooltip text="Comments in your pending review. They go out with this review.">
      <UButton variant="ghost" color="neutral" :label="plural(comments.length, 'pending comment')" />
    </AppTooltip>
  </UDropdownMenu>
</template>
