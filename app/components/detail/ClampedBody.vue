<script setup lang="ts">
/**
 * A message's text, which `clamped` cuts short until asked for the rest. The fade at the
 * cut takes the card's `--message-bg`, falling back to the page outside a card.
 */
const props = defineProps<{
  html: string
  variant?: 'comment'
  clamped: boolean
}>()
/** Asked for the rest. The message holds it, as this goes away while the message is folded or edited. */
const showsAll = defineModel<boolean>('showsAll', { required: true })

const clampBox = ref<HTMLElement | null>(null)
const overflows = ref(false)
// Images load late, so this watches the text grow as well as the box.
const clampSize = new ResizeObserver(() => {
  const box = clampBox.value
  overflows.value = Boolean(box && box.scrollHeight > box.clientHeight + 1)
})
// The clamp can switch on for the same box: going from the description's own thread to the
// main thread keeps this message, as both show the same event.
watch(
  [clampBox, () => props.clamped],
  ([box, clamped]) => {
    clampSize.disconnect()
    if (box && clamped) [box, ...box.children].forEach(el => clampSize.observe(el))
  },
  { flush: 'post' },
)
onUnmounted(() => clampSize.disconnect())
const clamps = computed(() => props.clamped && !showsAll.value)
</script>

<template>
  <div ref="clampBox" class="relative" :class="{ 'max-h-48 overflow-hidden': clamps }">
    <MarkdownBody :html="html" :variant="variant" />
    <div
      v-if="clamps && overflows"
      class="absolute inset-x-0 bottom-0 bg-linear-to-b from-transparent to-[var(--message-bg,var(--ui-bg))] to-60% pt-8"
    >
      <UButton label="Show full description" variant="link" color="neutral" class="px-0" @click="showsAll = true" />
    </div>
  </div>
</template>
