<script setup lang="ts">
import { contextHunk } from '@core/domain/diffHunk'
import type { CodeTarget } from '@core/domain/linkTargets'
import { filePatch } from '@core/domain/prFiles'
import { shortSha } from '@core/domain/words'

/** `text` is the whole file, or null when the repo has no local checkout. */
const props = defineProps<{ target: CodeTarget; text: string | null }>()
const emit = defineEmits<{ opened: [] }>()

const { checkouts } = usePreferences()
const editor = useEditor()

const patch = computed(() => {
  if (props.text === null) return null
  const { path, lines } = props.target
  const hunk = contextHunk(props.text, lines.start, lines.end)
  return filePatch({ path, previousPath: null, status: 'modified', patch: hunk })
})

/** The working copy, which may have moved on since the linked commit. */
function open() {
  const { repo, path, lines } = props.target
  const folder = checkouts.value[repo]
  if (folder) void editor.open({ folder, file: path, line: lines.start })
  emit('opened')
}
</script>

<template>
  <div class="flex items-center gap-3 px-4 py-2 text-xs text-muted">
    <FilePath :path="target.path" :lines="target.lines" class="flex-1 font-mono" />
    <span class="shrink-0">{{ target.repo }} @ {{ shortSha(target.sha) }}</span>
  </div>

  <template v-if="patch">
    <div class="max-h-72 overflow-y-auto px-4 pb-4">
      <CodeDiff label="Linked code" :patch="patch" unified />
    </div>
    <PeekFooter :open-label="`Open in ${editor.label.value}`" @open="open" />
  </template>
  <p v-else class="border-t border-default p-4 text-muted">No local checkout set for {{ target.repo }}</p>
</template>
