<script setup lang="ts">
import { TURN_LABELS, type Turn } from "@core/domain/stackTurn";
import { collapseKeys } from "@core/views/collapseKeys";
import {
  DASHBOARD_SORTS,
  dashboardRoleCounts,
  filterDashboard,
  groupByTurn,
  type DashboardSort,
} from "@core/views/dashboard";
import type { StackView } from "@core/views/stacks";
import { ROW_COLUMNS, WIDE_ONLY } from "~/rowColumns";

// The Dashboard: every open stack and PR the viewer has a part in, of one repo or all
// of them, grouped by whose move it is. Stacks start collapsed, and open to the same
// list as the Stack tab. While selecting, a click picks PRs to change together.
const {
  repos,
  dashboardRepo,
  setDashboardRepo,
  dashboardFilter,
  setDashboardFilter,
  dashboardSort,
  setDashboardSort,
} = useWorkspace();
const { dashboardItems, openPr } = useStacks();
const { selecting, selectedKeys, toggle: toggleSelected } = usePrSelection();
const { isCollapsed, toggle, setCollapsed } = useCollapsed();

/** Reka's select can't hold null, and no repo is called this, as repos are `owner/name`. */
const ALL_REPOS = "all";
const repoItems = computed(() => [
  { label: "All repos", value: ALL_REPOS },
  ...repos.value.map((repo) => ({ label: repo, value: repo })),
]);
const pickRepo = (value: string) =>
  void setDashboardRepo(value === ALL_REPOS ? null : value);

const roleCounts = computed(() => dashboardRoleCounts(dashboardItems.value));
const groups = computed(() =>
  groupByTurn(
    filterDashboard(dashboardItems.value, dashboardFilter.value),
    dashboardSort.value,
  ),
);
/** Sorted by waiting, the rows say how long each has waited, so the order can be read off them. */
const time = computed(() =>
  dashboardSort.value === "waiting" ? "waiting" : "updated",
);

const emptyMessage = computed(() => {
  const where = dashboardRepo.value ? " in this repo" : "";
  switch (dashboardFilter.value) {
    case "mine":
      return `None of your PRs are open${where}.`;
    case "reviewing":
      return `You aren’t reviewing anything open${where}.`;
    case "all":
      return `Nothing open${where} has you in it.`;
  }
});

const stackKey = (stack: StackView) => collapseKeys.dashboardStack(stack.key);
const isOpen = (stack: StackView) => !isCollapsed(stackKey(stack), true);

const groupCollapsedByDefault = (turn: Turn) => turn === "draft";
const groupCollapsed = (turn: Turn) =>
  isCollapsed(collapseKeys.dashboardGroup(turn), groupCollapsedByDefault(turn));

const stacks = computed(() =>
  groups.value.flatMap((g) =>
    g.items.flatMap((item) => (item.kind === "stack" ? [item.stack] : [])),
  ),
);
const allOpen = computed(
  () => stacks.value.length > 0 && stacks.value.every(isOpen),
);
const toggleAll = () => setCollapsed(stacks.value.map(stackKey), allOpen.value);

/** The PR rows on the page, which selecting all picks: none in a collapsed group or stack. */
const shownPrs = computed(() =>
  groups.value
    .filter((g) => !groupCollapsed(g.turn))
    .flatMap((g) =>
      g.items.flatMap((item) => {
        if (item.kind === "pr") return [item.pr];
        return isOpen(item.stack) ? item.stack.members : [];
      }),
    ),
);
const shownKeys = computed(() => shownPrs.value.map((m) => m.pr.key));
const toggleRow = (prKey: string, range: boolean) =>
  toggleSelected(prKey, range ? shownKeys.value : undefined);
</script>

<template>
  <!-- The bar floats over the bottom of the scrolling list, which leaves room for it below its last row. -->
  <div class="relative flex min-h-0 flex-1 flex-col">
    <!-- A container, as its rows drop columns by its width, see `ROW_COLUMNS`. -->
    <section
      class="@container min-h-0 flex-1 overflow-y-auto px-5 py-4"
      :class="{ 'pb-20': selecting }"
      aria-label="Dashboard"
    >
      <!-- One quiet style throughout: the repo reads as the title's subtitle, and the
           actions rarely used are icons, their names in tooltips. -->
      <header class="flex items-center gap-2 pb-1 mb-6">
        <h2 class="text-xl font-semibold text-highlighted mr-4">Dashboard</h2>
        <USelect
          v-if="repos.length > 1"
          :model-value="dashboardRepo ?? ALL_REPOS"
          :items="repoItems"
          size="md"
          variant="ghost"
          :ui="{ base: 'text-muted', content: 'min-w-fit' }"
          aria-label="Repo"
          @update:model-value="pickRepo($event as string)"
        />
        <div class="flex-1 grid place-items-center">
          <RoleFilter
            class="ml-2"
            size="md"
            :model-value="dashboardFilter"
            :counts="roleCounts"
            keyed
            @update:model-value="setDashboardFilter"
          />
        </div>
        <USelect
          :model-value="dashboardSort"
          :items="DASHBOARD_SORTS"
          size="md"
          variant="ghost"
          icon="i-lucide-arrow-down-wide-narrow"
          :ui="{ base: 'text-muted', content: 'min-w-fit' }"
          aria-label="Sort"
          @update:model-value="setDashboardSort($event as DashboardSort)"
        />
        <template v-if="groups.length">
          <span class="h-5 w-px bg-(--ui-border-accented)" aria-hidden="true" />
          <AppTooltip
            v-if="stacks.length"
            :text="allOpen ? 'Collapse all' : 'Expand all'"
          >
            <UButton
              size="md"
              variant="ghost"
              color="neutral"
              :icon="
                allOpen
                  ? 'i-lucide-chevrons-down-up'
                  : 'i-lucide-chevrons-up-down'
              "
              :aria-label="allOpen ? 'Collapse all' : 'Expand all'"
              @click="toggleAll"
            />
          </AppTooltip>
          <StacksSelectButton />
        </template>
      </header>

      <p v-if="!groups.length" class="py-6 text-center text-sm text-muted">
        {{ emptyMessage }}
      </p>

      <!-- Stays in view while scrolling, above the rows' glyphs and rails. Sticking stops
           short of the page's padding, so it's offset by that padding to reach the top edge. -->
      <div
        v-else
        :class="[
          ROW_COLUMNS,
          'sticky -top-4 z-30 h-8 border-b border-default bg-default text-xs text-muted',
        ]"
      >
        <span class="col-start-3">Stack or PR</span>
        <span>Status</span>
        <span :class="WIDE_ONLY">Progress</span>
        <span>Signals</span>
        <span>Author</span>
        <span class="justify-end" :class="WIDE_ONLY">Size</span>
        <span />
        <span class="text-right">{{
          time === "waiting" ? "Waiting" : "Updated"
        }}</span>
      </div>

      <div v-for="group in groups" :key="group.turn" class="pt-3">
        <ThreadsSectionHeader
          :label="TURN_LABELS[group.turn]"
          :count="group.items.length"
          :collapsed="groupCollapsed(group.turn)"
          :highlight="group.turn === 'yours'"
          @toggle="
            toggle(
              collapseKeys.dashboardGroup(group.turn),
              groupCollapsedByDefault(group.turn),
            )
          "
        />
        <!-- Items are always this far apart, so opening a stack only adds rows below it. -->
        <div v-if="!groupCollapsed(group.turn)" class="space-y-1">
          <template v-for="item in group.items" :key="item.key">
            <!-- An open stack and its PRs share a frame, so it's clear where the stack ends.
                 An outline takes no room and draws over the rows, so their columns and hover
                 stay as they are. -->
            <div
              v-if="item.kind === 'stack'"
              :class="{
                'overflow-hidden rounded-lg pb-2 outline outline-(--ui-border) -outline-offset-1':
                  isOpen(item.stack),
              }"
            >
              <DashboardStackRow
                :stack="item.stack"
                :open="isOpen(item.stack)"
                :show-repo="!dashboardRepo"
                :time="time"
                @toggle="toggle(stackKey(item.stack), true)"
                @open="openPr"
              />
              <StacksPrList
                v-if="isOpen(item.stack)"
                :members="item.stack.members"
                :time="time"
                :selecting="selecting"
                :selected-keys="selectedKeys"
                @open="openPr"
                @toggle="toggleRow"
              />
            </div>
            <PrRow
              v-else
              :item="item.pr"
              :show-repo="!dashboardRepo"
              :time="time"
              :selecting="selecting"
              :selected="selectedKeys.has(item.pr.pr.key)"
              @open="openPr(item.key)"
              @toggle="toggleRow(item.pr.pr.key, $event)"
            />
          </template>
        </div>
      </div>
    </section>
    <StacksBulkBar
      :shown="shownPrs"
      class="absolute inset-x-0 bottom-4 mx-auto w-fit"
    />
  </div>
</template>
