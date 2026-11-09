<script setup lang="ts">
import type { PendingReviewComment } from '@core/domain/types'

defineProps<{ comments: PendingReviewComment[] }>()
const { openPendingComment } = usePrCommands()
const open = ref(false)

function show(comment: PendingReviewComment) {
  open.value = false
  void openPendingComment(comment)
}

const location = (c: PendingReviewComment) => `${c.path}${c.line ? `:${c.line}` : ''}`

/** The file name always shows in full. Its folder fits in what's left. */
function split(c: PendingReviewComment) {
  const slash = c.path.lastIndexOf('/')
  return {
    file: `${c.path.slice(slash + 1)}${c.line ? `:${c.line}` : ''}`,
    folder: slash > 0 ? c.path.slice(0, slash) : '',
  }
}

const firstLine = (body: string) => body.trim().split('\n')[0]!.trim()
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'start' }">
    <AppTooltip text="Comments in your pending review. They go out with this review.">
      <UButton
        size="xs"
        variant="ghost"
        color="neutral"
        :label="comments.length === 1 ? '1 pending comment' : `${comments.length} pending comments`"
      />
    </AppTooltip>
    <template #content>
      <ul class="w-96 max-w-full max-h-80 overflow-y-auto p-1 text-sm" aria-label="Pending comments">
        <li v-for="comment in comments" :key="comment.id">
          <button
            type="button"
            class="block w-full rounded-sm px-2 py-1.5 text-left hover:bg-elevated"
            :title="`${location(comment)}\n\n${comment.body.trim()}`"
            @click="show(comment)"
          >
            <span class="flex min-w-0 items-baseline gap-1.5 font-mono text-xs">
              <span class="max-w-full shrink-0 truncate text-muted">{{ split(comment).file }}</span>
              <span class="min-w-0 truncate text-dimmed">{{ split(comment).folder }}</span>
            </span>
            <span class="block truncate">{{ firstLine(comment.body) }}</span>
          </button>
        </li>
      </ul>
    </template>
  </UPopover>
</template>
