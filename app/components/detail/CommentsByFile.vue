<script setup lang="ts">
import { lineLabel } from '@core/domain/codeLocation'
import type { FileComment, FileComments } from '@core/views/fileComments'

/** Inline comments under their files, each opening its thread. */
const props = defineProps<{ groups: FileComments[] }>()
const emit = defineEmits<{ picked: [] }>()

const { openComment } = usePrCommands()

const sections = computed(() =>
  props.groups.map(group => ({
    path: group.path,
    rows: group.comments.map(comment => ({
      comment,
      where: comment.lines ? lineLabel(comment.lines) : 'file',
    })),
  })),
)

async function pick(comment: FileComment) {
  await openComment(comment)
  emit('picked')
}
</script>

<template>
  <div class="max-h-96 overflow-y-auto">
    <section v-for="section in sections" :key="section.path">
      <FilePath :path="section.path" class="px-2 pt-2 pb-1 font-mono text-xs text-muted" />
      <button
        v-for="row in section.rows"
        :key="row.comment.id"
        type="button"
        class="grid w-full grid-cols-[4.75rem_minmax(0,1fr)] gap-2 rounded-sm px-2 py-1 text-start transition-colors hover:bg-elevated"
        @click="pick(row.comment)"
      >
        <span class="flex h-5 items-center gap-1 font-mono text-xs text-muted">
          {{ row.where }}
          <UIcon v-if="row.comment.outdated" name="i-lucide-history" class="size-3" aria-label="Outdated" />
        </span>
        <span class="line-clamp-2 text-sm">
          <InlineTag v-if="row.comment.reply" class="me-1.5 text-muted">reply</InlineTag>{{ row.comment.preview }}
        </span>
      </button>
    </section>
  </div>
</template>
