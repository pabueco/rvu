<script setup lang="ts">
import { PROVIDER_LABELS, type ProviderMode } from '@core/domain/prLinks'
import { ROLE_LABELS, type PrRole } from '@core/domain/roles'
import type { SidebarRepo } from '@core/views/sidebar'

const props = defineProps<{ section: SidebarRepo }>()
const { removeRepo, providerModeOf, providerOf, setProviderMode } = useWorkspace()
const { isCollapsed, toggle } = useCollapsed()

const branchesKey = computed(() => `branches:${props.section.repo}`)
const groupKey = (role: PrRole) => `group:${props.section.repo}:${role}`
const defaultCollapsed = (role: PrRole) => role === 'other'
const visibleGroups = computed(() => props.section.groups.filter(g => g.count > 0))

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
  <section class="space-y-1">
    <div class="group flex items-center gap-1 px-1 pt-2">
      <h2 class="truncate flex-1 text-xs font-semibold text-highlighted select-text">
        {{ section.repo }}
      </h2>
      <UDropdownMenu :items="menu">
        <UButton
          icon="i-lucide-ellipsis"
          size="xs"
          variant="ghost"
          color="neutral"
          class="opacity-0 group-hover:opacity-100 focus:opacity-100"
          :aria-label="`Options for ${section.repo}`"
        />
      </UDropdownMenu>
    </div>

    <SidebarCheckoutDialog v-model:open="checkoutOpen" :repo="section.repo" />

    <p v-if="!visibleGroups.length" class="px-1 text-xs text-dimmed">
      No open PRs yet.
    </p>

    <div v-for="group in visibleGroups" :key="group.role">
      <SidebarCollapseHeader
        :collapsed="isCollapsed(groupKey(group.role), defaultCollapsed(group.role))"
        @toggle="toggle(groupKey(group.role), defaultCollapsed(group.role))"
      >
        <span class="text-xs text-muted">{{ ROLE_LABELS[group.role] }}</span>
        <span class="text-xs text-dimmed tabular-nums">{{ group.count }}</span>
      </SidebarCollapseHeader>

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

    <div v-if="section.localBranches.length">
      <SidebarCollapseHeader
        :collapsed="isCollapsed(branchesKey, true)"
        @toggle="toggle(branchesKey, true)"
      >
        <span class="text-xs text-muted">Local, no open PR</span>
        <span class="text-xs text-dimmed tabular-nums">{{ section.localBranches.length }}</span>
      </SidebarCollapseHeader>
      <ul v-if="!isCollapsed(branchesKey, true)" class="ml-[11px] border-l border-default pl-2.5 space-y-0.5">
        <li
          v-for="branch in section.localBranches"
          :key="branch"
          class="truncate font-mono text-xs text-muted select-text"
          :title="branch"
        >
          {{ branch }}
        </li>
      </ul>
    </div>
  </section>
</template>
