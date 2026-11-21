<script setup lang="ts">
import type { Turn } from '@core/domain/stackTurn'

// PR view's Stack tab: the current PR's whole stack, across both panes. A PR clicked
// here opens on its conversation; j, k and n keep the tab, to walk the stack PR by PR.
const { currentStack, currentPr } = useWorkspace()
const stacks = useStacks()
const highlight = ref<Turn | null>(null)
</script>

<template>
  <!-- A container, as its rows drop columns by its width, see `ROW_COLUMNS`. -->
  <section v-if="currentStack" class="@container flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4" aria-label="Stack">
    <StacksHeader :stack="currentStack" :current-pr-key="currentPr?.key" @highlight="highlight = $event" @open="stacks.openPr" />
    <StacksPrList
      :members="currentStack.members"
      :current-pr-key="currentPr?.key"
      :highlight="highlight"
      @open="stacks.openPr"
    />
  </section>
</template>
