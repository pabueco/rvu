<script setup lang="ts">
const { open, query, focusRequests, total, currentIndex, step, close } = useFind()

const bar = useTemplateRef<HTMLElement>('bar')
const input = useTemplateRef<{ inputRef: HTMLInputElement | null }>('input')

/** Where focus was before the bar took it. */
let previousFocus: HTMLElement | null = null

const count = computed(() => {
  if (!query.value.trim()) return ''
  if (!total.value) return 'No matches'

  return `${currentIndex.value + 1} of ${total.value}`
})

function focusAndSelect(element: HTMLInputElement) {
  element.focus()
  element.select()
}

/**
 * Waits a tick so the bar is rendered when it's just been opened, and tries once more a frame
 * later, since the command bar's dialog may still hold focus while it closes.
 */
async function focusInput() {
  await nextTick()

  const element = input.value?.inputRef
  if (!element) return

  rememberFocus()
  focusAndSelect(element)
  requestAnimationFrame(() => {
    if (document.activeElement !== element) focusAndSelect(element)
  })
}

function rememberFocus() {
  const active = document.activeElement

  if (active instanceof HTMLElement && !bar.value?.contains(active)) previousFocus = active
}

// Gives focus back as a browser does. Left on the page, keys would fire its single-key
// shortcuts instead of reaching the editor the viewer was typing in.
function restoreFocus() {
  if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })

  previousFocus = null
}

onMounted(focusInput)
watch(focusRequests, focusInput)
watch(open, isOpen => {
  if (!isOpen) restoreFocus()
})
</script>

<template>
  <div
    v-if="open"
    ref="bar"
    data-find-skip
    class="flex items-center gap-2 rounded-lg border border-default bg-default p-1.5 text-sm shadow-xl dark:shadow-black/80"
    role="search"
    aria-label="Find on the page"
  >
    <UInput
      ref="input"
      v-model="query"
      icon="i-lucide-search"
      placeholder="Find"
      aria-label="Find"
      autocapitalize="off"
      autocomplete="off"
      spellcheck="false"
      @keydown.enter.exact="step(1)"
      @keydown.shift.enter.exact="step(-1)"
      @keydown.esc="close"
    />
    <span class="w-24 text-center text-muted tabular-nums" aria-live="polite">{{ count }}</span>
    <UButton
      icon="i-lucide-chevron-up"
      variant="ghost"
      color="neutral"
      aria-label="Previous match"
      :disabled="!total"
      @click="step(-1)"
    />
    <UButton
      icon="i-lucide-chevron-down"
      variant="ghost"
      color="neutral"
      aria-label="Next match"
      :disabled="!total"
      @click="step(1)"
    />
    <UButton icon="i-lucide-x" variant="ghost" color="neutral" aria-label="Close" @click="close" />
  </div>
</template>
