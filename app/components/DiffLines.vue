<script setup lang="ts">
import type { DiffLine } from '@core/domain/diffHunk'

defineProps<{
  lines: DiffLine[]
  /** Lines to ring, such as the ones a thread is about. */
  highlight?: (line: DiffLine) => boolean
}>()

const rowClass = {
  hunk: 'text-dimmed bg-elevated/60',
  context: 'text-default',
  add: 'bg-success/15 text-default',
  del: 'bg-error/15 text-default',
}
const sign = { hunk: '', context: ' ', add: '+', del: '-' }
</script>

<template>
  <div class="overflow-x-auto">
    <table class="content-code-lines w-full border-collapse font-mono">
      <tbody>
        <tr
          v-for="(line, i) in lines"
          :key="i"
          :class="[rowClass[line.type], highlight?.(line) ? 'ring-1 ring-inset ring-primary/40' : '']"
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
</template>
