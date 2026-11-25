<script setup lang="ts">
import { lineSpan } from '@core/domain/codeLocation'
import { isNewFileHunk, parseDiffHunk, tailHunk } from '@core/domain/diffHunk'
import { filePatch } from '@core/domain/prFiles'
import type { ThreadRecord } from '@core/domain/types'

const VISIBLE_LINES = 8

const props = defineProps<{
  hunk: string
  /** The file, so its code is highlighted as its language. */
  path: string | null
  range: ThreadRecord['lineRange']
}>()

const bodyCount = computed(() => parseDiffHunk(props.hunk).filter(l => l.type !== 'hunk').length)
const expanded = ref(false)
watch(
  () => props.hunk,
  () => {
    expanded.value = false
  },
)

// A new file has no old side, which a split diff would leave as an empty column.
const patch = computed(() =>
  filePatch({
    path: props.path ?? 'file',
    previousPath: null,
    status: isNewFileHunk(props.hunk) ? 'added' : 'modified',
    patch: expanded.value ? props.hunk : tailHunk(props.hunk, VISIBLE_LINES),
  }),
)

const highlight = computed(() => {
  const span = lineSpan(props.range)
  return span && { side: 'new' as const, ...span }
})
</script>

<template>
  <CodeDiff label="Code this thread is about" :patch="patch" :highlight="highlight">
    <!-- Looks like the diff's own separators, which show hidden lines in the Files tab. -->
    <button
      v-if="bodyCount > VISIBLE_LINES"
      type="button"
      class="w-full flex items-center gap-1.5 px-2 py-1 text-left text-xs bg-elevated text-dimmed hover:text-toned"
      @click="expanded = !expanded"
    >
      <UIcon :name="expanded ? 'i-lucide-fold-vertical' : 'i-lucide-unfold-vertical'" class="size-3.5 shrink-0" />
      {{ expanded ? 'Show fewer lines' : `Show all ${bodyCount} lines` }}
    </button>
  </CodeDiff>
</template>
