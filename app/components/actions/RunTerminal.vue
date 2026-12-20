<script setup lang="ts">
import { WebglAddon } from '@xterm/addon-webgl'
import { isRunning, type ActionRun } from '@core/actions/run'
import { refreshTerminalThemes, setTerminalFont, terminalFor, type TerminalEntry } from '~/platform/terminals'

// A host borrows the run's terminal while it's on screen, and leaves it intact when it goes.
const props = defineProps<{ run: ActionRun }>()

const { runs } = useActionRuns()
const { focusRequest } = useRunPanel()
const terminalLinks = useTerminalLinks()
const { contentTextSize, codeDisplay } = usePreferences()
const fontFamily = computed(() => codeDisplay.value.font.trim())

const host = ref<HTMLElement | null>(null)
let entry: TerminalEntry | null = null
let webgl: WebglAddon | null = null
let observer: ResizeObserver | null = null
const scheme = window.matchMedia('(prefers-color-scheme: dark)')

const fit = () => {
  if (host.value?.offsetWidth) entry?.fit.fit()
}

/** WebKit allows only about 16 WebGL contexts, so only a shown terminal holds one. */
function loadWebgl(target: TerminalEntry) {
  try {
    const addon = new WebglAddon()
    addon.onContextLoss(() => {
      addon.dispose()
      webgl = null
    })
    target.term.loadAddon(addon)
    webgl = addon
  } catch {
    // The default renderer still works.
  }
}

onMounted(() => {
  if (!host.value) return
  const runId = props.run.id
  const current = () => runs.value.find(run => run.id === runId)
  const folder = () => current()?.folder ?? null
  setTerminalFont(contentTextSize.value, fontFamily.value)
  entry = terminalFor(
    runId,
    props.run.mode === 'terminal',
    () => {
      const run = current()
      return Boolean(run && isRunning(run))
    },
    { folder, open: link => terminalLinks.open(link, folder()) },
  )
  if (entry.term.element) host.value.appendChild(entry.term.element)
  else entry.term.open(host.value)
  loadWebgl(entry)
  fit()
  observer = new ResizeObserver(fit)
  observer.observe(host.value)
  scheme.addEventListener('change', refreshTerminalThemes)
  takeFocus()
})

onBeforeUnmount(() => {
  observer?.disconnect()
  scheme.removeEventListener('change', refreshTerminalThemes)
  webgl?.dispose()
  webgl = null
})

watch([contentTextSize, fontFamily], ([size, family]) => {
  setTerminalFont(size, family)
  fit()
})

/** Once, so showing the run again later doesn't take the keyboard again. */
function takeFocus() {
  if (focusRequest.value?.runId !== props.run.id) return
  focusRequest.value = null
  entry?.term.focus()
}

watch(focusRequest, takeFocus)
</script>

<template>
  <div ref="host" class="h-full w-full min-h-0 overflow-hidden" />
</template>
