<script setup lang="ts">
import type { Turn } from '@core/domain/stackTurn'

// PR view's Stack tab: the current PR's whole stack, across both panes. A PR clicked
// here opens on its conversation; j, k and n keep the tab, to walk the stack PR by PR.
// While selecting, a click picks PRs to change together instead.
const { currentStack, currentPr } = useWorkspace()
const stacks = useStacks()
const { selecting, selectedKeys, toggle } = usePrSelection()
const highlight = ref<Turn | null>(null)
const shownKeys = computed(() => currentStack.value?.members.map(m => m.pr.key) ?? [])
const toggleRow = (prKey: string, range: boolean) => toggle(prKey, range ? shownKeys.value : undefined)
</script>

<template>
  <!-- The bar floats over the bottom of the scrolling list, which leaves room for it below its last row. -->
  <div v-if="currentStack" class="relative flex min-h-0 flex-1 flex-col">
    <!-- A container, as its rows drop columns by its width, see `ROW_COLUMNS`. -->
    <section
      class="@container min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4"
      :class="{ 'pb-20': selecting }"
      aria-label="Stack"
    >
      <div class="flex items-start gap-4">
        <StacksHeader
          :stack="currentStack"
          :current-pr-key="currentPr?.key"
          class="min-w-0 flex-1"
          @highlight="highlight = $event"
          @open="stacks.openPr"
        />
        <StacksSelectButton />
      </div>
      <StacksPrList
        :members="currentStack.members"
        :current-pr-key="currentPr?.key"
        :highlight="highlight"
        :selecting="selecting"
        :selected-keys="selectedKeys"
        @open="stacks.openPr"
        @toggle="toggleRow"
      />
    </section>
    <StacksBulkBar :shown="currentStack.members" class="absolute inset-x-0 bottom-4 mx-auto w-fit" />
  </div>
</template>
