<script setup lang="ts">
import type { Turn } from '@core/domain/stackTurn'

// PR view's Stack tab: the current PR's whole stack, across both panes. Opening one
// of its PRs keeps the tab, so a stack can be walked PR by PR.
const { currentStack, currentPr } = useWorkspace()
const stacks = useStacks()
const highlight = ref<Turn | null>(null)
</script>

<template>
  <section v-if="currentStack" class="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4" aria-label="Stack">
    <StacksHeader :stack="currentStack" :current-pr-key="currentPr?.key" @highlight="highlight = $event" />
    <StacksPrList
      :members="currentStack.members"
      :current-pr-key="currentPr?.key"
      :highlight="highlight"
      @open="stacks.open"
    />
  </section>
</template>
