<script setup lang="ts">
import { parseDiffHunk, tailHunk } from '@core/domain/diffHunk'
import { filePatch } from '@core/domain/prFiles'

const VISIBLE_LINES = 8

const props = defineProps<{
  hunk: string
  /** The file, so its code is highlighted as its language. */
  path: string | null
  range: { start: number | null, end: number | null } | null
}>()

const bodyCount = computed(() => parseDiffHunk(props.hunk).filter(l => l.type !== 'hunk').length)
const expanded = ref(false)
watch(() => props.hunk, () => { expanded.value = false })

const patch = computed(() => filePatch({
  path: props.path ?? 'file',
  previousPath: null,
  status: 'modified',
  patch: expanded.value ? props.hunk : tailHunk(props.hunk, VISIBLE_LINES),
}))

/** The lines the thread is about. */
const selected = computed(() => {
  const end = props.range?.end
  return end ? { start: props.range?.start ?? end, end } : null
})
</script>

<template>
  <figure class="rounded-md border border-default overflow-hidden" aria-label="Code this thread is about">
    <button
      v-if="bodyCount > VISIBLE_LINES"
      type="button"
      class="w-full px-2 py-1 text-left text-xs text-muted hover:bg-elevated border-b border-default"
      @click="expanded = !expanded"
    >
      {{ expanded ? 'Show fewer lines' : `Show all ${bodyCount} lines` }}
    </button>
    <CodeDiff :patch="patch" :selected="selected" />
  </figure>
</template>
