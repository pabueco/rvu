<script setup lang="ts">
import { lineSpan } from '@core/domain/codeLocation'
import { headHunk, isNewFileHunk, parseDiffHunk, tailHunk } from '@core/domain/diffHunk'
import { filePatch } from '@core/domain/prFiles'
import type { ThreadRecord } from '@core/domain/types'

const props = withDefaults(
  defineProps<{
    hunk: string
    /** The file, so its code is highlighted as its language. */
    path: string | null
    range: ThreadRecord['lineRange']
    /** Which end stays in view when folded: a thread's lines are last in its hunk, a change starts at the top of its own. */
    fold?: 'end' | 'start'
    /** How many lines show when folded. */
    visibleLines?: number
    /** One column whatever the layout setting. */
    unified?: boolean
    /** What the code is, for screen readers. */
    label?: string
  }>(),
  { fold: 'end', visibleLines: 8, label: 'Code this thread is about' },
)

const bodyCount = computed(() => parseDiffHunk(props.hunk).filter(l => l.type !== 'hunk').length)
const expanded = ref(false)
watch(
  () => props.hunk,
  () => {
    expanded.value = false
  },
)

const folded = computed(() =>
  props.fold === 'start' ? headHunk(props.hunk, props.visibleLines) : tailHunk(props.hunk, props.visibleLines),
)

// A new file has no old side, which a split diff would leave as an empty column.
const patch = computed(() =>
  filePatch({
    path: props.path ?? 'file',
    previousPath: null,
    status: isNewFileHunk(props.hunk) ? 'added' : 'modified',
    patch: expanded.value ? props.hunk : folded.value,
  }),
)

/** The button goes where lines are cut off: below the code for its start, above it for its end. */
const buttonSlot = computed(() => (props.fold === 'start' ? 'footer' : 'default'))

const highlight = computed(() => {
  const span = lineSpan(props.range)
  return span && { side: 'new' as const, ...span }
})
</script>

<template>
  <CodeDiff :label="label" :patch="patch" :highlight="highlight" :unified="unified">
    <template #[buttonSlot]>
      <!-- Looks like the diff's own separators, which show hidden lines in the Files tab. -->
      <button
        v-if="bodyCount > visibleLines"
        type="button"
        class="w-full flex items-center gap-1.5 px-2 py-1 text-left text-xs bg-elevated text-dimmed hover:text-toned"
        @click="expanded = !expanded"
      >
        <UIcon :name="expanded ? 'i-lucide-fold-vertical' : 'i-lucide-unfold-vertical'" class="size-3.5 shrink-0" />
        {{ expanded ? 'Show fewer lines' : `Show all ${bodyCount} lines` }}
      </button>
    </template>
  </CodeDiff>
</template>
