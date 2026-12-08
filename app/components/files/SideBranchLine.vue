<script setup lang="ts">
import { sideBranchPrs } from '@core/views/stackFiles'

// Under a stack's files: the PRs on side branches, which its combined diff leaves out.
const { selectedStack, openPr } = useWorkspace()

const prs = computed(() => (selectedStack.value ? sideBranchPrs(selectedStack.value) : []))

/** "Leaves out #4", then ", #5", and " and #6" for the last. */
function textBefore(index: number) {
  if (index === 0) return 'Leaves out '
  return index === prs.value.length - 1 ? ' and ' : ', '
}

const ending = computed(() => (prs.value.length === 1 ? ', on a side branch' : ', on side branches'))
</script>

<template>
  <p v-if="prs.length" class="flex flex-wrap items-center gap-y-1 px-2 py-1.5 text-sm text-muted">
    <template v-for="({ place, pr }, index) in prs" :key="pr.key">
      <span class="whitespace-pre">{{ textBefore(index) }}</span>
      <StackPlace openable :place="place" :pr="pr" @open="openPr(pr.key)" />
    </template>
    <span class="whitespace-pre">{{ ending }}</span>
  </p>
</template>
