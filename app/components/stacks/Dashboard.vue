<script setup lang="ts">
import { TURN_LABELS, type Turn } from '@core/domain/stackTurn'
import { collapseKeys } from '@core/views/collapseKeys'
import { groupByTurn, type StackView } from '@core/views/stacks'

// A repo's Stacks page: every stack the viewer has a part in, grouped by whose move it
// is. Stacks start collapsed, and open to the same list as the Stack tab.
const props = defineProps<{ repo: string }>()
const { stackViews, prTab, select } = useWorkspace()
const { isCollapsed, toggle, setCollapsed } = useCollapsed()

const groups = computed(() => groupByTurn(stackViews.value.get(props.repo) ?? []))

const stackKey = (stack: StackView) => collapseKeys.dashboardStack(stack.key)
const isOpen = (stack: StackView) => !isCollapsed(stackKey(stack), true)

const groupKey = (turn: Turn) => collapseKeys.dashboardGroup(props.repo, turn)
const groupCollapsedByDefault = (turn: Turn) => turn === 'draft'
const groupCollapsed = (turn: Turn) => isCollapsed(groupKey(turn), groupCollapsedByDefault(turn))

const stacks = computed(() => groups.value.flatMap(g => g.stacks))
const allOpen = computed(() => stacks.value.length > 0 && stacks.value.every(isOpen))
const toggleAll = () => setCollapsed(stacks.value.map(stackKey), allOpen.value)

/** From here, a PR is opened to work on, so it opens on its conversation. */
function openPr(prKey: string) {
  prTab.value = 'conversation'
  select({ kind: 'pr', prKey })
}
</script>

<template>
  <section class="flex-1 min-h-0 overflow-y-auto px-5 py-4" aria-label="Stacks">
    <header class="flex items-center gap-2.5 pb-1">
      <h2 class="text-lg font-semibold text-highlighted">Stacks</h2>
      <span class="flex-1 truncate text-xs text-muted">{{ repo }}</span>
      <UButton
        v-if="stacks.length"
        size="xs"
        variant="outline"
        color="neutral"
        :icon="allOpen ? 'i-lucide-chevrons-down-up' : 'i-lucide-chevrons-up-down'"
        :label="allOpen ? 'Collapse all' : 'Expand all'"
        @click="toggleAll"
      />
    </header>

    <p v-if="!groups.length" class="py-6 text-center text-sm text-muted">
      None of this repo's stacks has a PR you're part of.
    </p>

    <div v-for="group in groups" :key="group.turn" class="pt-3">
      <ThreadsSectionHeader
        :label="TURN_LABELS[group.turn]"
        :count="group.stacks.length"
        :collapsed="groupCollapsed(group.turn)"
        :highlight="group.turn === 'yours'"
        @toggle="toggle(groupKey(group.turn), groupCollapsedByDefault(group.turn))"
      />
      <div v-if="!groupCollapsed(group.turn)">
        <template v-for="stack in group.stacks" :key="stack.key">
          <StacksRow :stack="stack" :open="isOpen(stack)" @toggle="toggle(stackKey(stack), true)" />
          <StacksPrList v-if="isOpen(stack)" :members="stack.members" class="mb-3 ms-9 mt-1" @open="openPr" />
        </template>
      </div>
    </div>
  </section>
</template>
