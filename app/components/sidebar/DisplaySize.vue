<script setup lang="ts">
import { CONTENT_TEXT_SIZE, UI_ZOOM } from '~/lib/displaySize'

const { uiZoom, setUiZoom, contentTextSize, setContentTextSize } = usePreferences()

// Dimmed at the default, so a changed size stands out.
const tone = (changed: boolean) => (changed ? 'text-default' : 'text-dimmed')
</script>

<template>
  <AppTooltip text="UI zoom · click to reset" :shortcut="['zoomIn', 'zoomOut', 'zoomReset']">
    <UButton
      icon="i-lucide-zoom-in"
      :label="`${uiZoom}%`"
      variant="ghost"
      color="neutral"
      class="tabular-nums"
      :class="tone(uiZoom !== UI_ZOOM.default)"
      aria-label="Reset UI zoom"
      @click="setUiZoom(UI_ZOOM.default)"
    />
  </AppTooltip>
  <AppTooltip
    text="Thread text size · click to reset. The keys resize the open thread or document"
    :shortcut="['contentTextLarger', 'contentTextSmaller']"
  >
    <UButton
      icon="i-lucide-type"
      :label="`${contentTextSize}px`"
      variant="ghost"
      color="neutral"
      class="tabular-nums"
      :class="tone(contentTextSize !== CONTENT_TEXT_SIZE.default)"
      aria-label="Reset thread text size"
      @click="setContentTextSize(CONTENT_TEXT_SIZE.default)"
    />
  </AppTooltip>
</template>
