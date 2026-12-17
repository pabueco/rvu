<script setup lang="ts">
import { useHoveredLink } from './useHoveredLink'

/** What the hovered link in any rendered markdown points at. One for the whole app. */
const { hovered, close } = useHoveredLink()
</script>

<template>
  <!-- Hovering decides when it opens. The popover only reports that Escape or a click closed it. -->
  <UPopover
    mode="hover"
    :open="hovered !== null"
    :reference="hovered?.element"
    :content="{ side: 'bottom', align: 'start' }"
    @update:open="open => !open && close()"
  >
    <template #content>
      <div data-link-peek class="w-[28rem] max-w-[90vw]">
        <div class="space-y-3 p-4">
          <USkeleton class="h-5 w-3/4" />
          <USkeleton class="h-4 w-full" />
          <USkeleton class="h-4 w-5/6" />
        </div>
      </div>
    </template>
  </UPopover>
</template>
