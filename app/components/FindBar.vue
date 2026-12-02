<script setup lang="ts">
const { open, query, focusRequests, total, currentIndex, step, close } = useFind()

const input = useTemplateRef<{ inputRef: HTMLInputElement | null }>('input')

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

  focusAndSelect(element)
  requestAnimationFrame(() => {
    if (document.activeElement !== element) focusAndSelect(element)
  })
}

onMounted(focusInput)
watch(focusRequests, focusInput)
</script>

<template>
  <div
    v-if="open"
    data-find-skip
    class="flex items-center gap-2 rounded-lg border border-default bg-default py-1.5 ps-1.5 pe-1.5 text-sm shadow-lg"
    role="search"
    aria-label="Find on the page"
  >
    <UInput
      ref="input"
      v-model="query"
      icon="i-lucide-search"
      placeholder="Find"
      aria-label="Find"
      @keydown.enter.exact="step(1)"
      @keydown.shift.enter="step(-1)"
      @keydown.esc="close"
    />
    <span class="min-w-16 text-center text-muted tabular-nums">{{ count }}</span>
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
