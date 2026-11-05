<script setup lang="ts">
import { lastLines, parseDiffHunk } from '@core/domain/diffHunk'

const VISIBLE_LINES = 8

const props = defineProps<{ hunk: string, range: { start: number | null, end: number | null } | null }>()

const all = computed(() => parseDiffHunk(props.hunk))
const bodyCount = computed(() => all.value.filter(l => l.type !== 'hunk').length)
const expanded = ref(false)
watch(() => props.hunk, () => { expanded.value = false })
const lines = computed(() => expanded.value ? all.value : lastLines(all.value, VISIBLE_LINES))

function inRange(line: { newLine: number | null, oldLine: number | null }) {
  const end = props.range?.end
  if (!end) return false
  const start = props.range?.start ?? end
  const number = line.newLine ?? line.oldLine
  return number !== null && number >= start && number <= end
}

const rowClass = {
  hunk: 'text-dimmed bg-elevated/60',
  context: 'text-default',
  add: 'bg-success/15 text-default',
  del: 'bg-error/15 text-default',
}
const sign = { hunk: '', context: ' ', add: '+', del: '-' }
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
    <div class="overflow-x-auto">
      <table class="content-code-lines w-full border-collapse font-mono">
        <tbody>
          <tr
            v-for="(line, i) in lines"
            :key="i"
            :class="[rowClass[line.type], inRange(line) ? 'ring-1 ring-inset ring-primary/40' : '']"
          >
            <td class="w-px select-none whitespace-nowrap px-1.5 text-right text-dimmed tabular-nums">
              {{ line.oldLine ?? '' }}
            </td>
            <td class="w-px select-none whitespace-nowrap px-1.5 text-right text-dimmed tabular-nums">
              {{ line.newLine ?? '' }}
            </td>
            <td class="whitespace-pre pr-3 select-text"><span class="select-none">{{ sign[line.type] }}</span>{{ line.text }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </figure>
</template>
