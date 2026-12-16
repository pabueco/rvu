<script setup lang="ts">
import { groupByFile, type FileComment } from '@core/views/fileComments'

/** The viewer's pending comments by file, and a way to throw the whole review away. */
const props = defineProps<{ comments: FileComment[] }>()
const emit = defineEmits<{ picked: []; discard: [] }>()

const groups = computed(() => groupByFile(props.comments))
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
