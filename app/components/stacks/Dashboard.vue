<script setup lang="ts">
import { TURN_LABELS, type Turn } from '@core/domain/stackTurn'
import { collapseKeys } from '@core/views/collapseKeys'
import { groupByTurn, type StackView } from '@core/views/stacks'

// The Stacks page: every stack the viewer has a part in, of one repo or all of them,
// grouped by whose move it is. Stacks start collapsed, and open to the same list as the
// Stack tab.
const { repos, stacksRepo, setStacksRepo } = useWorkspace()
const { pageStacks, openPr } = useStacks()
const { isCollapsed, toggle, setCollapsed } = useCollapsed()

/** Reka's select can't hold null, and no repo is called this, as repos are `owner/name`. */
const ALL_REPOS = 'all'
const repoItems = computed(() => [{ label: 'All repos', value: ALL_REPOS }, ...repos.value.map(repo => ({ label: repo, value: repo }))])
const pickRepo = (value: string) => void setStacksRepo(value === ALL_REPOS ? null : value)

const groups = computed(() => groupByTurn(pageStacks.value))

const stackKey = (stack: StackView) => collapseKeys.dashboardStack(stack.key)
const isOpen = (stack: StackView) => !isCollapsed(stackKey(stack), true)

const groupCollapsedByDefault = (turn: Turn) => turn === 'draft'
const groupCollapsed = (turn: Turn) => isCollapsed(collapseKeys.dashboardGroup(turn), groupCollapsedByDefault(turn))

const stacks = computed(() => groups.value.flatMap(g => g.stacks))
const allOpen = computed(() => stacks.value.length > 0 && stacks.value.every(isOpen))
const toggleAll = () => setCollapsed(stacks.value.map(stackKey), allOpen.value)
</script>

<template>
  <section class="flex-1 min-h-0 overflow-y-auto px-5 py-4" aria-label="Stacks">
    <header class="flex items-center gap-2.5 pb-1">
      <h2 class="text-lg font-semibold text-highlighted">Stacks</h2>
      <USelect
        v-if="repos.length > 1"
        :model-value="stacksRepo ?? ALL_REPOS"
        :items="repoItems"
        size="xs"
        variant="ghost"
        :ui="{ content: 'min-w-fit' }"
        aria-label="Repo"
        @update:model-value="pickRepo($event as string)"
      />
      <span class="flex-1" />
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
      {{ stacksRepo ? 'None of this repo’s stacks has a PR you’re part of.' : 'No stack has a PR you’re part of.' }}
    </p>

    <div v-for="group in groups" :key="group.turn" class="pt-3">
      <ThreadsSectionHeader
        :label="TURN_LABELS[group.turn]"
        :count="group.stacks.length"
        :collapsed="groupCollapsed(group.turn)"
        :highlight="group.turn === 'yours'"
        @toggle="toggle(collapseKeys.dashboardGroup(group.turn), groupCollapsedByDefault(group.turn))"
      />
      <div v-if="!groupCollapsed(group.turn)">
        <template v-for="stack in group.stacks" :key="stack.key">
          <StacksRow
            :stack="stack"
            :open="isOpen(stack)"
            :show-repo="!stacksRepo"
            @toggle="toggle(stackKey(stack), true)"
            @open="openPr"
          />
          <StacksPrList v-if="isOpen(stack)" :members="stack.members" class="mb-3 ms-9 mt-1" @open="openPr" />
        </template>
      </div>
    </div>
  </section>
</template>
