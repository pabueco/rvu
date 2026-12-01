<script setup lang="ts">
import { PROVIDER_MODE_LABELS, providerNote, type ProviderMode } from '@core/domain/prLinks'
import { ROLE_LABELS, type PrRole } from '@core/domain/roles'
import { collapseKeys } from '@core/views/collapseKeys'
import type { SidebarRepo } from '@core/views/sidebar'

const props = defineProps<{
  section: SidebarRepo
  /** Left out when it's the only repo, which needs no name; its menu's actions are in Settings too. */
  named: boolean
}>()
const { removeRepo, providerModeOf, providerOf, setProviderMode, loadingRepos } = useWorkspace()
const { isCollapsed, toggle } = useCollapsed()
const { openSettings } = useAppDialogs()

const repoKey = computed(() => collapseKeys.repo(props.section.repo))
const branchesKey = computed(() => collapseKeys.branches(props.section.repo))
// Without its name there is nothing to open it by, so it can't stay collapsed.
const repoCollapsed = computed(() => props.named && isCollapsed(repoKey.value, false))
const groupKey = (role: PrRole) => collapseKeys.role(props.section.repo, role)
const defaultCollapsed = (role: PrRole) => role === 'other'
const visibleGroups = computed(() => props.section.groups.filter(g => g.count > 0))
const loading = computed(() => loadingRepos.value.includes(props.section.repo))
const groupCollapsed = (role: PrRole) => isCollapsed(groupKey(role), defaultCollapsed(role))

/**
 * The space above a section: apart from the rows of an open section before it, so its heading
 * stands out from them, and close under the repo's name or a closed section, as a list of them.
 */
function gapAbove(previous: PrRole | undefined) {
  if (!previous) return 'pt-2'
  return groupCollapsed(previous) ? '' : 'pt-5'
}

const { chooseCheckout } = useChooseCheckout()

const providerLabel = computed(
  () => `Provider: ${providerNote(providerOf(props.section.repo), providerModeOf(props.section.repo))}`,
)

const providerItem = (mode: ProviderMode) => ({
  label: PROVIDER_MODE_LABELS[mode],
  type: 'checkbox' as const,
  checked: providerModeOf(props.section.repo) === mode,
  onSelect: () => void setProviderMode(props.section.repo, mode),
})

const menu = computed(() => [
  [
    {
      label: 'Set local checkout…',
      icon: 'i-lucide-folder-code',
      onSelect: () => void chooseCheckout(props.section.repo),
    },
    {
      label: providerLabel.value,
      icon: 'i-lucide-git-pull-request',
      children: [[providerItem('auto'), providerItem('graphite'), providerItem('github')]],
    },
    {
      label: 'Repo settings…',
      icon: 'i-lucide-settings',
      onSelect: () => openSettings('repos'),
    },
    {
      label: 'Remove repo',
      icon: 'i-lucide-trash-2',
      onSelect: () => void removeRepo(props.section.repo),
    },
  ],
])
</script>

<template>
  <section class="pt-2 space-y-1">
    <div v-if="named" class="group relative">
      <h2>
        <CollapseHeader :collapsed="repoCollapsed" chevron-end quiet-chevron @toggle="toggle(repoKey, false)">
          <span class="truncate flex-1 text-base font-semibold text-highlighted">{{ section.repo }}</span>
          <!-- Collapsed, it still says when something in it needs the viewer. -->
          <template v-if="repoCollapsed">
            <PrGlyph v-if="section.yourMove" tone="action" title="Your move" />
            <CountBadge v-if="section.needsYou" :count="section.needsYou" />
          </template>
          <!-- Room for the options button. -->
          <span class="w-5 shrink-0" />
        </CollapseHeader>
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

    <template v-if="!repoCollapsed">
      <p v-if="!visibleGroups.length && loading" class="flex items-center gap-1.5 px-2 text-sm text-muted">
        <UIcon name="i-lucide-loader-circle" class="size-3.5 animate-spin" />
        Loading open PRs…
      </p>
      <p v-else-if="!visibleGroups.length" class="px-2 text-sm text-muted">No open PRs yet.</p>

      <div v-for="(group, index) in visibleGroups" :key="group.role" :class="gapAbove(visibleGroups[index - 1]?.role)">
        <SidebarSectionHeader
          :label="ROLE_LABELS[group.role]"
          :count="group.count"
          :rollup="group"
          :collapsed="groupCollapsed(group.role)"
          @toggle="toggle(groupKey(group.role), defaultCollapsed(group.role))"
        />

        <div v-if="!groupCollapsed(group.role)" class="space-y-px">
          <template v-for="item in group.items" :key="item.key">
            <SidebarStackGroup
              v-if="item.kind === 'stack'"
              :stack="item"
              :role="group.role"
              :collapsed-by-default="defaultCollapsed(group.role)"
            />
            <SidebarPrRow v-else :item="item.item" />
          </template>
        </div>
      </div>

      <div v-if="section.localBranches.length" :class="gapAbove(visibleGroups.at(-1)?.role)">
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
