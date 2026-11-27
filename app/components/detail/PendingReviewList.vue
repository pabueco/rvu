<script setup lang="ts">
import type { PendingReviewComment } from '@core/domain/types'
import { groupByFile, pendingFileComments } from '@core/views/fileComments'

/** The viewer's pending comments by file, and a way to throw the whole review away. */
const props = defineProps<{ comments: PendingReviewComment[] }>()
const emit = defineEmits<{ picked: []; discard: [] }>()

const groups = computed(() => groupByFile(pendingFileComments(props.comments)))
</script>

<template>
  <DetailCommentsByFile :groups="groups" @picked="emit('picked')" />
  <USeparator class="my-1" />
  <UButton
    block
    variant="ghost"
    color="error"
    icon="i-lucide-trash-2"
    label="Discard pending review…"
    class="justify-start"
    @click="emit('discard')"
  />
</template>
