<script setup lang="ts">
import { FileDiff, processFile, type FileDiffContentsLoader } from '@pierre/diffs'
import { diffOptions, diffStyleFor } from '~/codeDisplay'
import { errorText } from '~/errorText'

type LoadContents = () => Promise<{ old: string; new: string }>

const props = defineProps<{
  /** Names the code for screen readers. */
  label: string
  /** One file's whole git patch, as `filePatch` writes it. */
  patch: string
  /** Loads both versions in full, which showing the hidden lines needs. Without it they stay hidden. */
  loadContents?: LoadContents
  /** Lines of the new version to mark, such as the ones a thread is about. */
  selected?: { start: number; end: number } | null
}>()

/**
 * The diff sits on the app's surface, with the app's quieter text for line numbers and
 * separators. The theme's own colors stay for the code and its changes. Pierre puts this
 * in its last layer, after the theme.
 */
const APP_SURFACE = `
:host {
  --diffs-light-bg: var(--ui-bg);
  --diffs-dark-bg: var(--ui-bg);
  --diffs-fg-number-override: var(--ui-text-dimmed);
  --diffs-bg-separator-override: var(--ui-bg-elevated);
}`

const { codeDisplay } = useCodeDisplay()
const colorMode = useColorMode()
const toast = useToast()

const host = ref<HTMLElement | null>(null)
const width = ref(0)
const diffStyle = computed(() => diffStyleFor(codeDisplay.value.layout, width.value))

/** Pierre asks for this only for a change or a rename, which have both versions. It only logs a failure, so the viewer is told here. */
function loaderOf(loadContents: LoadContents): FileDiffContentsLoader {
  return async diff => {
    try {
      const contents = await loadContents()
      return {
        oldFile: { name: diff.prevName ?? diff.name, contents: contents.old },
        newFile: { name: diff.name, contents: contents.new },
      }
    } catch (e) {
      toast.add({
        title: `Couldn’t load the file to show more lines: ${errorText(e)}`,
        color: 'error',
      })
      throw e
    }
  }
}

const options = computed(() => ({
  ...diffOptions(
    codeDisplay.value,
    diffStyle.value,
    colorMode.value === 'light' ? 'light' : 'dark',
    Boolean(props.loadContents),
  ),
  loadDiffFiles: props.loadContents && loaderOf(props.loadContents),
  unsafeCSS: APP_SURFACE,
}))

// Kept as one object while the patch is the same, as Pierre fills it in when lines are shown.
const fileDiff = computed(() => processFile(props.patch, { isGitDiff: true }))
const selection = computed(() => (props.selected ? { ...props.selected, side: 'additions' as const } : null))

let instance: FileDiff | null = null

function render() {
  if (!instance || !host.value || !fileDiff.value) return
  instance.render({ fileDiff: fileDiff.value, containerWrapper: host.value })
  instance.setSelectedLines(selection.value)
}

const resized = new ResizeObserver(([entry]) => {
  if (entry) width.value = entry.contentRect.width
})

onMounted(() => {
  width.value = host.value!.clientWidth
  instance = new FileDiff(options.value)
  render()
  resized.observe(host.value!)
})

watch(options, next => {
  instance?.setOptions(next)
  instance?.rerender()
})
watch(fileDiff, render)
watch(selection, next => instance?.setSelectedLines(next))

onBeforeUnmount(() => {
  resized.disconnect()
  instance?.cleanUp()
  instance = null
})
</script>

<template>
  <figure class="rounded-md border border-default overflow-hidden" :aria-label="label">
    <slot />
    <div ref="host" class="select-text" />
  </figure>
</template>
