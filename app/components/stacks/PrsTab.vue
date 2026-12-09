<script setup lang="ts">
import { sharedFacts } from '@core/views/stacks'

// The stack page's PRs tab: the stack's PRs, across both panes. A PR clicked here opens on
// its conversation, and j, k and n move a cursor through them. While selecting, a click
// picks PRs to change together instead.
const { selectedStack: stack } = useWorkspace()
const { cursor, highlight, open } = useStacks().page
const { selecting, selectedKeys, toggle } = usePrSelection()
const shownKeys = computed(() => stack.value?.members.map(m => m.pr.key) ?? [])
const toggleRow = (prKey: string, range: boolean) => toggle(prKey, range ? shownKeys.value : undefined)
/** Said once in the stack's header, so the rows leave it out. */
const shared = computed(() => (stack.value ? sharedFacts(stack.value.members) : undefined))
</script>

<template>
  <!-- The bar floats over the bottom of the scrolling list, which leaves room for it below its last row. -->
  <div v-if="stack" class="relative flex min-h-0 flex-1 flex-col">
    <!-- A container, as its rows drop columns by its width, see `ROW_COLUMNS`. -->
    <section
      class="@container min-h-0 flex-1 overflow-y-auto px-5 py-4"
      :class="{ 'pb-20': selecting }"
      aria-label="PRs"
    >
      <RowHeader first="PR" time="Updated" />
      <StacksPrList
        :members="stack.members"
        :current-pr-key="cursor"
        :highlight="highlight"
        :selecting="selecting"
        :selected-keys="selectedKeys"
        :shared="shared"
        @open="open"
        @toggle="toggleRow"
      />
    </section>
    <StacksBulkBar :shown="stack.members" class="absolute inset-x-0 bottom-4 mx-auto w-fit" />
  </div>
</template>
