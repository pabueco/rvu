<script setup lang="ts">
import { MIN_ZOOM, zoomAt, type ViewableImage, type ZoomView } from '~/platform/media'

defineProps<{ image: ViewableImage }>()
const emit = defineEmits<{ close: [] }>()

// Closed through the modal, so it can animate out before the parent removes it.
const open = ref(true)
const stage = ref<HTMLElement | null>(null)
const view = ref<ZoomView>({ scale: MIN_ZOOM, x: 0, y: 0 })
const transform = computed(() => `translate(${view.value.x}px, ${view.value.y}px) scale(${view.value.scale})`)

// Where an event is, from the center of the stage, which is where the image sits at rest.
function fromCenter(event: MouseEvent) {
  const rect = stage.value!.getBoundingClientRect()
  return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 }
}

// A mouse wheel and a trackpad pinch both zoom. macOS reports a pinch as a wheel
// with Ctrl held, in much smaller steps than a wheel's notch.
function onWheel(event: WheelEvent) {
  const speed = event.ctrlKey ? 0.01 : 0.002
  view.value = zoomAt(view.value, Math.exp(-event.deltaY * speed), fromCenter(event))
}

let drag: { x: number, y: number } | null = null
// Decided at pointerdown, since capturing the pointer sends the click to the stage
// wherever it landed. A drag ends in a click too, which shouldn't close the viewer.
let closeOnClick = false

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0 || (event.target as Element).closest('button')) return
  drag = { x: event.clientX, y: event.clientY }
  closeOnClick = event.target === event.currentTarget
  stage.value!.setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
  if (!drag) return
  const dx = event.clientX - drag.x
  const dy = event.clientY - drag.y
  if (Math.abs(dx) + Math.abs(dy) > 3) closeOnClick = false
  drag = { x: event.clientX, y: event.clientY }
  if (view.value.scale > MIN_ZOOM) view.value = { ...view.value, x: view.value.x + dx, y: view.value.y + dy }
}

function onPointerUp() {
  drag = null
}

function onDoubleClick(event: MouseEvent) {
  view.value = view.value.scale > MIN_ZOOM
    ? { scale: MIN_ZOOM, x: 0, y: 0 }
    : zoomAt(view.value, 2, fromCenter(event))
}

// Clicking around the image closes it, like clicking outside any other dialog.
function onClick() {
  if (closeOnClick) open.value = false
}
</script>

<template>
  <UModal
    v-model:open="open"
    fullscreen
    :title="image.alt || 'Image'"
    :ui="{ content: 'bg-black/90' }"
    @after:leave="emit('close')"
  >
    <template #content="{ close }">
      <div
        ref="stage"
        class="relative flex size-full items-center justify-center overflow-hidden select-none touch-none"
        :class="{ 'cursor-grab active:cursor-grabbing': view.scale > MIN_ZOOM }"
        @wheel.prevent="onWheel"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @click="onClick"
        @dblclick="onDoubleClick"
      >
        <img
          :src="image.src"
          :alt="image.alt"
          draggable="false"
          class="max-h-full max-w-full object-contain"
          :style="{ transform }"
        >
        <UButton
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          aria-label="Close"
          class="absolute top-3 right-3 text-white hover:bg-white/10"
          @click="close"
        />
      </div>
    </template>
  </UModal>
</template>
