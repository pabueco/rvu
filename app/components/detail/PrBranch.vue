<script setup lang="ts">
import { shortcutKeys, type ShortcutId } from '~/lib/shortcuts'

defineProps<{
  headRef: string
  baseRef: string
}>()

const commands = usePrCommands()

const menuItem = (shortcut: ShortcutId, label: string, icon: string, onSelect: () => unknown) => ({
  label,
  icon,
  shortcut,
  onSelect: () => void onSelect(),
})

const branchMenu = computed(() => [
  [
    menuItem('copyBranch', 'Copy branch name', 'i-lucide-git-branch', commands.copyBranch),
    menuItem('copyCheckout', 'Copy checkout command', 'i-lucide-terminal', commands.copyCheckout),
    menuItem('copyLocalCheckout', 'Copy local checkout command', 'i-lucide-terminal', commands.copyLocalCheckout),
  ],
])
</script>

<template>
  <!-- The head branch is the one people copy, so the base gives up its room first. Where all of it would be squeezed, it takes a line of its own. -->
  <span class="flex min-w-88 flex-1 items-center gap-1 font-mono text-muted">
    <UDropdownMenu :items="branchMenu" :content="{ align: 'start' }" :ui="{ content: 'max-w-80' }">
      <UButton
        icon="i-lucide-git-branch"
        trailing-icon="i-lucide-chevron-down"
        size="sm"
        variant="ghost"
        color="neutral"
        :label="headRef"
        :title="headRef"
        class="-ms-1.5 min-w-[calc(4ch+4rem)] font-mono font-normal text-toned"
        :ui="{ label: 'truncate', trailingIcon: 'text-dimmed' }"
      />
      <template #content-top>
        <p class="px-2.5 py-2 border-b border-default font-mono text-xs text-muted break-words select-text">
          {{ headRef }}
        </p>
      </template>
      <template #item-trailing="{ item: entry }">
        <ShortcutKeys v-if="entry.shortcut" :keys="shortcutKeys(entry.shortcut)" class="ms-4" />
      </template>
    </UDropdownMenu>
    <UIcon name="i-lucide-arrow-right" class="size-3 shrink-0 text-dimmed" aria-label="into" />
    <!-- Keeps four characters, all of `main`, so a short base leaves no gap before what follows. -->
    <span class="min-w-[4ch] shrink-[100] truncate select-text" :title="baseRef">{{ baseRef }}</span>
    <!-- Right after the base, which gives up its room first, so where it's checked out stays in sight. -->
    <template v-if="commands.worktree.value || commands.canCheckOut.value">
      <USeparator orientation="vertical" decorative class="mx-1.5 h-3.5 shrink-0" />
      <DetailWorktreeBadge v-if="commands.worktree.value" />
      <DetailCheckoutButton v-else />
    </template>
  </span>
</template>
