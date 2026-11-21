<script setup lang="ts">
import { TURN_LABELS, type Turn } from '@core/domain/stackTurn'
import { collapseKeys } from '@core/views/collapseKeys'
import { groupByTurn } from '@core/views/dashboard'
import type { StackView } from '@core/views/stacks'

// The Dashboard: every open stack and PR the viewer has a part in, of one repo or all
// of them, grouped by whose move it is. Stacks start collapsed, and open to the same
// list as the Stack tab.
const { repos, dashboardRepo, setDashboardRepo } = useWorkspace()
const { dashboardItems, openPr } = useStacks()
const { isCollapsed, toggle, setCollapsed } = useCollapsed()

/** Reka's select can't hold null, and no repo is called this, as repos are `owner/name`. */
const ALL_REPOS = 'all'
const repoItems = computed(() => [{ label: 'All repos', value: ALL_REPOS }, ...repos.value.map(repo => ({ label: repo, value: repo }))])
const pickRepo = (value: string) => void setDashboardRepo(value === ALL_REPOS ? null : value)

const groups = computed(() => groupByTurn(dashboardItems.value))

const stackKey = (stack: StackView) => collapseKeys.dashboardStack(stack.key)
const isOpen = (stack: StackView) => !isCollapsed(stackKey(stack), true)

const groupCollapsedByDefault = (turn: Turn) => turn === 'draft'
const groupCollapsed = (turn: Turn) => isCollapsed(collapseKeys.dashboardGroup(turn), groupCollapsedByDefault(turn))

const stacks = computed(() => groups.value.flatMap(g => g.items.flatMap(item => (item.kind === 'stack' ? [item.stack] : []))))
const allOpen = computed(() => stacks.value.length > 0 && stacks.value.every(isOpen))
const toggleAll = () => setCollapsed(stacks.value.map(stackKey), allOpen.value)
</script>

<template>
  <!-- A container, as its rows drop columns by its width, see `ROW_COLUMNS`. -->
  <section class="@container flex-1 min-h-0 overflow-y-auto px-5 py-4" aria-label="Dashboard">
    <header class="flex items-center gap-2.5 pb-1">
      <h2 class="text-lg font-semibold text-highlighted">Dashboard</h2>
      <USelect
        v-if="repos.length > 1"
        :model-value="dashboardRepo ?? ALL_REPOS"
        :items="repoItems"
        size="xs"
        variant="soft"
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
      {{ dashboardRepo ? 'Nothing open in this repo has you in it.' : 'Nothing open has you in it.' }}
    </p>

    <div v-for="group in groups" :key="group.turn" class="pt-3">
      <ThreadsSectionHeader
        :label="TURN_LABELS[group.turn]"
        :count="group.items.length"
        :collapsed="groupCollapsed(group.turn)"
        :highlight="group.turn === 'yours'"
        @toggle="toggle(collapseKeys.dashboardGroup(group.turn), groupCollapsedByDefault(group.turn))"
      />
      <!-- Items are always this far apart, so opening a stack only adds rows below it. -->
      <div v-if="!groupCollapsed(group.turn)" class="space-y-1">
        <template v-for="item in group.items" :key="item.key">
          <!-- An open stack and its PRs share a frame, so it's clear where the stack ends.
               An outline takes no room and draws over the rows, so their columns and hover
               stay as they are. -->
          <div
            v-if="item.kind === 'stack'"
            :class="{ 'overflow-hidden rounded-lg pb-2 outline outline-(--ui-border) -outline-offset-1': isOpen(item.stack) }"
          >
            <DashboardStackRow
              :stack="item.stack"
              :open="isOpen(item.stack)"
              :show-repo="!dashboardRepo"
              @toggle="toggle(stackKey(item.stack), true)"
              @open="openPr"
            />
            <StacksPrList v-if="isOpen(item.stack)" :members="item.stack.members" @open="openPr" />
          </div>
          <PrRow v-else :item="item.pr" :show-repo="!dashboardRepo" @open="openPr(item.key)" />
        </template>
      </div>
    </div>
  </section>
</template>
