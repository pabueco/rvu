<script setup lang="ts">
import { PROVIDER_LABELS, type ProviderMode } from '@core/domain/prLinks'
import { ROLE_LABELS, type PrRole } from '@core/domain/roles'
import { collapseKeys } from '@core/views/collapseKeys'
import type { SidebarRepo } from '@core/views/sidebar'
import { groupByTurn } from '@core/views/stacks'

const props = defineProps<{ section: SidebarRepo }>()
const { removeRepo, providerModeOf, providerOf, setProviderMode, stackViews, selection, select } = useWorkspace()
const { isCollapsed, toggle } = useCollapsed()

const repoKey = computed(() => collapseKeys.repo(props.section.repo))
const branchesKey = computed(() => collapseKeys.branches(props.section.repo))
const groupKey = (role: PrRole) => collapseKeys.role(props.section.repo, role)
const defaultCollapsed = (role: PrRole) => role === 'other'
const visibleGroups = computed(() => props.section.groups.filter(g => g.count > 0))

const stackGroups = computed(() => groupByTurn(stackViews.value.get(props.section.repo) ?? []))
/** Stacks where it's the viewer's move. */
const yourStacks = computed(() => stackGroups.value.find(g => g.turn === 'yours')?.stacks.length ?? 0)
const stacksShown = computed(() => selection.value.kind === 'stacks' && selection.value.repo === props.section.repo)

const checkoutOpen = ref(false)

const providerLabel = computed(() => {
  const name = PROVIDER_LABELS[providerOf(props.section.repo)]
  return providerModeOf(props.section.repo) === 'auto' ? `Provider: auto (${name})` : `Provider: ${name}`
})

const providerItem = (label: string, mode: ProviderMode) => ({
  label,
  type: 'checkbox' as const,
  checked: providerModeOf(props.section.repo) === mode,
  onSelect: () => void setProviderMode(props.section.repo, mode),
})

const menu = computed(() => [[{
  label: 'Set local checkout…',
  icon: 'i-lucide-folder-code',
  onSelect: () => { checkoutOpen.value = true },
}, {
  label: providerLabel.value,
  icon: 'i-lucide-git-pull-request',
  children: [[
    providerItem('Auto-detect', 'auto'),
    providerItem(PROVIDER_LABELS.graphite, 'graphite'),
    providerItem(PROVIDER_LABELS.github, 'github'),
  ]],
}, {
  label: 'Remove repo',
  icon: 'i-lucide-trash-2',
  onSelect: () => void removeRepo(props.section.repo),
}]])
</script>

<template>
  <section class="pt-2 space-y-1">
    <div class="group relative">
      <h2>
        <SidebarCollapseHeader
          :collapsed="isCollapsed(repoKey, false)"
          chevron-end
          @toggle="toggle(repoKey, false)"
        >
          <span class="truncate flex-1 pe-6 text-sm font-semibold text-highlighted">{{ section.repo }}</span>
        </SidebarCollapseHeader>
      </h2>
      <UDropdownMenu :items="menu">
        <AppTooltip text="Repo options">
          <UButton
            icon="i-lucide-ellipsis"
            size="xs"
            variant="ghost"
            color="neutral"
            class="absolute right-5 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus:opacity-100"
            :aria-label="`Options for ${section.repo}`"
          />
        </AppTooltip>
      </UDropdownMenu>
    </div>

    <SidebarCheckoutDialog v-model:open="checkoutOpen" :repo="section.repo" />

    <template v-if="!isCollapsed(repoKey, false)">
      <SidebarNavRow
        v-if="stackGroups.length"
        icon="i-lucide-layers"
        label="Stacks"
        :current="stacksShown"
        @select="select({ kind: 'stacks', repo: section.repo })"
      >
        <SidebarCountBadge v-if="yourStacks" :count="yourStacks" />
      </SidebarNavRow>
      <p v-if="!visibleGroups.length" class="px-2 text-xs text-muted">
        No open PRs yet.
      </p>

      <div v-for="group in visibleGroups" :key="group.role" class="pt-2">
        <SidebarSectionHeader
          :label="ROLE_LABELS[group.role]"
          :count="group.count"
          :collapsed="isCollapsed(groupKey(group.role), defaultCollapsed(group.role))"
          @toggle="toggle(groupKey(group.role), defaultCollapsed(group.role))"
        />

        <div v-if="!isCollapsed(groupKey(group.role), defaultCollapsed(group.role))" class="space-y-px">
          <template v-for="item in group.items" :key="item.key">
            <SidebarStackGroup
              v-if="item.kind === 'stack'"
              :stack="item"
              :role="group.role"
              :collapsed-by-default="group.role === 'other'"
            />
            <SidebarPrRow v-else :item="item.item" />
          </template>
        </div>
      </div>

      <div v-if="section.localBranches.length" class="pt-2">
        <SidebarSectionHeader
          label="Local, no open PR"
          :count="section.localBranches.length"
          :collapsed="isCollapsed(branchesKey, true)"
          @toggle="toggle(branchesKey, true)"
        />
        <div v-if="!isCollapsed(branchesKey, true)" class="space-y-px">
          <SidebarLocalBranchRow v-for="branch in section.localBranches" :key="branch.name" :branch="branch" />
        </div>
      </div>
    </template>
  </section>
</template>
