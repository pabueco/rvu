<script setup lang="ts">
import { useHoveredLink } from './useHoveredLink'
import { usePeek } from './usePeek'

/** What the hovered link in any rendered markdown points at. One for the whole app. */
const { hovered, close } = useHoveredLink()
const peek = usePeek(() => hovered.value?.target ?? null)

// The keyboard moves on without the pointer leaving the link.
const { selection, selectedThreadKey } = useWorkspace()
watch([selection, selectedThreadKey], close)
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
      <PeekCard data-link-peek :peek="peek" @opened="close" />
    </template>
  </UPopover>
</template>
