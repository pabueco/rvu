<script setup lang="ts">
import type { ShortcutId } from '~/lib/shortcuts'
import type { PageCrumb } from '../PageBar.vue'

// The bar on top of a PR: where it sits (repo, stack, title), its ⋯ menu, and its place in the stack.
const { currentPr, currentStack, selection, sidebar } = useWorkspace()
const { page } = useStacks()
const commands = usePrCommands()

const inFolder = computed(() => selection.value.kind === 'folder')

const crumbs = computed<PageCrumb[]>(() => {
  const pr = currentPr.value
  if (!pr) return []

  // As the sidebar does, the repo is only named once there's more than one.
  const repo = sidebar.value.length > 1 ? [{ label: pr.repo }] : []
  const stack = currentStack.value
    ? [{ label: currentStack.value.title, icon: 'i-lucide-layers', onClick: () => page.openFrom(pr.key) }]
    : []
  return [...repo, ...stack, { label: `#${pr.number} ${pr.title}`, glyph: { kind: 'pr', prKey: pr.key } }]
})

const menuItem = (shortcut: ShortcutId, label: string, icon: string, onSelect: () => unknown) => ({
  label,
  icon,
  shortcut,
  onSelect: () => void onSelect(),
})

const actionsMenu = computed(() => {
  const onGraphite = commands.provider.value === 'graphite'
  return [
    ...(inFolder.value
      ? [[menuItem('goPrView', 'Open in PR view', 'i-lucide-git-pull-request', commands.openPrView)]]
      : []),
    [
      menuItem('openPr', `Open on ${commands.hostName.value}`, 'i-lucide-external-link', commands.openPr),
      ...(onGraphite
        ? [menuItem('openOnGitHub', 'Open on GitHub', 'i-lucide-external-link', commands.openOnGitHub)]
        : []),
    ],
    [
      menuItem('copyPrLink', 'Copy link to PR', 'i-lucide-link', commands.copyPrLink),
      ...(onGraphite
        ? [menuItem('copyGitHubLink', 'Copy link to GitHub', 'i-lucide-github', commands.copyGitHubLink)]
        : []),
      menuItem('copyPrId', 'Copy PR ID', 'i-lucide-hash', commands.copyPrId),
      menuItem('copyTitle', 'Copy title', 'i-lucide-text-cursor', commands.copyTitle),
      menuItem('copyBranch', 'Copy branch name', 'i-lucide-git-branch', commands.copyBranch),
      menuItem('copyCheckout', 'Copy checkout command', 'i-lucide-terminal', commands.copyCheckout),
      menuItem('copyLocalCheckout', 'Copy local checkout command', 'i-lucide-terminal', commands.copyLocalCheckout),
    ],
    [menuItem('refreshPr', 'Refresh', 'i-lucide-refresh-cw', commands.refresh)],
  ]
})
</script>

<template>
  <PageBar v-if="currentPr" :items="crumbs" :menu="actionsMenu">
    <DetailStackStepper v-if="!inFolder && currentStack" />
    <ActionsPanelButton />
  </PageBar>
</template>
