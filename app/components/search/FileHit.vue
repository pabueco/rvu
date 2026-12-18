<script setup lang="ts">
import type { LineHit } from '@core/views/prSearch'
import { shownThemeFor } from '~/lib/codeDisplay'
import { codeLineHtml } from '~/platform/codeBlocks'

/** One matching line of a file: its number, whether the PR added or removed it, and its code with the matches marked. */
const props = defineProps<{ path: string; hit: LineHit; selected: boolean }>()

const { codeDisplay } = usePreferences()
const colorMode = useColorMode()
const codeTheme = computed(() => shownThemeFor(codeDisplay.value, colorMode.value === 'light' ? 'light' : 'dark'))

/** The colored line, once the highlighter has it. Only rows on screen are drawn, so only they are colored. */
const html = shallowRef<string | null>(null)
let requests = 0
watch(
  [() => props.hit, () => props.path, codeTheme],
  async ([hit, path, theme]) => {
    const request = ++requests
    // A language the highlighter can't load leaves the line plain, which still shows its matches.
    const colored = await codeLineHtml(hit.text, path, theme, hit.spans).catch(() => null)
    if (request === requests) html.value = colored
  },
  { immediate: true },
)

const CHANGE_MARKS = {
  added: { sign: '+', class: 'text-success', label: 'Added' },
  removed: { sign: '−', class: 'text-error', label: 'Removed' },
} as const
const change = computed(() => (props.hit.change ? CHANGE_MARKS[props.hit.change] : null))
const rowClass = computed(() => (props.selected ? 'list-item-selected text-toned' : 'text-muted hover:bg-elevated/50'))
</script>

<template>
  <button
    type="button"
    class="flex w-full items-baseline rounded-md py-0.5 pe-2 ps-1 text-left font-mono text-xs/5"
    :class="rowClass"
    :aria-current="selected ? 'true' : undefined"
  >
    <span class="w-10 shrink-0 text-right text-dimmed">{{ hit.line }}</span>
    <span class="w-5 shrink-0 text-center" :class="change?.class" :aria-label="change?.label">{{ change?.sign }}</span>
    <!-- eslint-disable-next-line vue/no-v-html -- the highlighter escapes the code, and the marks are ours -->
    <span v-if="html" class="code min-w-0 truncate whitespace-pre" v-html="html" />
    <MarkedText v-else class="min-w-0 truncate whitespace-pre" :text="hit.text" :spans="hit.spans" />
  </button>
</template>

<style scoped>
.code :deep(mark) {
  background: none;
  color: var(--ui-text-highlighted);
  font-weight: 600;
}
</style>
