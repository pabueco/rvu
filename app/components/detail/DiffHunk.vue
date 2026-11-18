<script setup lang="ts">
import { lastLines, parseDiffHunk, type DiffLine } from '@core/domain/diffHunk'

const VISIBLE_LINES = 8

const props = defineProps<{ hunk: string, range: { start: number | null, end: number | null } | null }>()

const all = computed(() => parseDiffHunk(props.hunk))
const bodyCount = computed(() => all.value.filter(l => l.type !== 'hunk').length)
const expanded = ref(false)
watch(() => props.hunk, () => { expanded.value = false })
const lines = computed(() => expanded.value ? all.value : lastLines(all.value, VISIBLE_LINES))

function inRange(line: DiffLine) {
  const end = props.range?.end
  if (!end) return false
  const start = props.range?.start ?? end
  const number = line.newLine ?? line.oldLine
  return number !== null && number >= start && number <= end
}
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
    <DiffLines :lines="lines" :highlight="inRange" />
  </figure>
</template>
