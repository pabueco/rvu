<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { PR_STATE_LABELS, prState } from '@core/domain/prStatus'
import { PR_STATE_BADGES } from '~/lib/badges'
import { shortcutKeys, type ShortcutId } from '~/lib/shortcuts'

const { currentPr, selection, snapshots, titleParser } = useWorkspace()
const commands = usePrCommands()

const now = useNow(60_000)

const parsed = computed(() => (currentPr.value ? titleParser.value(currentPr.value.title) : null))

/** What the PR is about leads; where it lives follows. */
const kind = computed(() => [parsed.value?.type, parsed.value?.scope].filter(Boolean).join(' · '))

const state = computed(() => (currentPr.value ? prState(currentPr.value) : null))

const snapshot = computed(() => (currentPr.value ? (snapshots.value.get(currentPr.value.key) ?? null) : null))

const checks = computed(() => currentPr.value?.signals?.checks ?? null)
const conflicting = computed(() => currentPr.value?.signals?.mergeable === 'conflicting')

const updatedAt = computed(() => currentPr.value?.updatedAt ?? null)
const updatedAgo = computed(() => {
  const ago = updatedAt.value ? shortAgo(updatedAt.value, now.value) : ''
  return ago === 'now' ? 'updated just now' : `updated ${ago} ago`
})

const menuItem = (shortcut: ShortcutId, label: string, icon: string, onSelect: () => void | Promise<void>) => ({
  label,
  icon,
  shortcut,
  onSelect: () => void onSelect(),
})

const inFolder = computed(() => selection.value.kind === 'folder')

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
      menuItem('copyTitle', 'Copy title', 'i-lucide-text-cursor', commands.copyTitle),
      menuItem('copyBranch', 'Copy branch name', 'i-lucide-git-branch', commands.copyBranch),
      menuItem('copyCheckout', 'Copy checkout command', 'i-lucide-terminal', commands.copyCheckout),
    ],
    [menuItem('refreshPr', 'Refresh', 'i-lucide-refresh-cw', commands.refresh)],
  ]
})
</script>

<template>
  <header
    v-if="currentPr && state"
    class="px-4 pt-2.5 border-b border-default"
    :class="inFolder ? 'pb-2.5' : 'pb-0'"
    aria-label="Pull request"
  >
    <div class="flex items-center gap-3">
      <!-- One line: what doesn't fit wraps out of sight, last items first. -->
      <p
        class="meta flex h-4 min-w-0 flex-1 flex-wrap overflow-hidden text-xs leading-4 whitespace-nowrap text-muted *:min-w-0 *:truncate *:select-text"
      >
        <span v-if="kind" class="text-toned" :title="kind">{{ kind }}</span>
        <span>{{ currentPr.repo }} #{{ currentPr.number }}</span>
        <span v-if="currentPr.author">@{{ currentPr.author.login }}</span>
        <PrStats :stats="currentPr.stats" />
        <span v-if="updatedAt" :title="new Date(updatedAt).toLocaleString()">{{ updatedAgo }}</span>
      </p>

      <div class="flex shrink-0 items-center gap-1.5">
        <!-- A folder shows one thread, so working on the PR happens in PR view, which this leads to. -->
        <AppTooltip v-if="inFolder" shortcut="goPrView" text="Open in PR view">
          <UButton
            icon="i-lucide-git-pull-request"
            label="Open in PR view"
            variant="soft"
            color="neutral"
            @click="commands.openPrView"
          />
        </AppTooltip>
        <template v-else>
          <ActionsActionMenu :pr="currentPr" />
          <DetailReviewButton v-if="commands.canReview.value" />
        </template>

        <AppTooltip shortcut="openPr" :text="`Open PR on ${commands.hostName.value}`">
          <UButton
            icon="i-lucide-external-link"
            color="neutral"
            variant="soft"
            :label="commands.hostName.value"
            @click="commands.openPr"
          />
        </AppTooltip>

        <UDropdownMenu :items="actionsMenu" :content="{ align: 'end' }">
          <AppTooltip text="More">
            <UButton icon="i-lucide-ellipsis" variant="ghost" color="neutral" aria-label="More" />
          </AppTooltip>
          <template #item-trailing="{ item: entry }">
            <ShortcutKeys v-if="entry.shortcut" :keys="shortcutKeys(entry.shortcut)" class="ms-4" />
          </template>
        </UDropdownMenu>
      </div>
    </div>

    <h2
      class="mt-1 text-2xl font-semibold leading-snug text-highlighted break-words select-text"
      :class="{ 'first-letter:uppercase': parsed?.type }"
    >
      <button
        v-if="inFolder"
        type="button"
        class="cursor-pointer text-start hover:underline"
        :class="{ 'first-letter:uppercase': parsed?.type }"
        @click="commands.openPrView"
      >
        {{ parsed?.description }}
      </button>
      <template v-else>{{ parsed?.description }}</template>
    </h2>

    <div class="mt-3.5 flex items-center gap-1.5 text-xs">
      <!-- Only the author changes the state here, and nobody changes a merged PR's. -->
      <!-- The badges here are padded to the buttons' height, a size up from a badge with the same text. -->
      <UBadge
        v-if="state === 'merged' || !commands.isMine.value"
        variant="soft"
        :icon="PR_STATE_BADGES[state].icon"
        :color="PR_STATE_BADGES[state].color"
        :label="PR_STATE_LABELS[state]"
        class="shrink-0 gap-1.5 px-2.5 py-1.5"
      />
      <DetailPrStateButton v-else :state="state" />

      <DetailReviewers
        v-if="snapshot"
        :snapshot="snapshot"
        :now="now"
        :can-request="commands.isMine.value && (state === 'open' || state === 'draft')"
      />
      <DetailChecksBadge v-if="checks" :checks="checks" />
      <UBadge
        v-if="conflicting"
        variant="soft"
        color="error"
        icon="i-lucide-git-merge-conflict"
        label="Conflicts"
        class="shrink-0 gap-1.5 px-2.5 py-1.5"
      />

      <USeparator orientation="vertical" decorative class="mx-1.5 h-3.5 shrink-0" />

      <DetailPrBranch :head-ref="currentPr.headRef" :base-ref="currentPr.baseRef" />
    </div>

    <!-- Tabs only in PR view: a smart folder lists threads, so it's always the conversation there. -->
    <DetailPrTabs v-if="!inFolder" />
  </header>
</template>

<style scoped>
.meta > * + *::before {
  content: '·';
  margin-inline: 0.375rem;
  color: var(--ui-text-dimmed);
}
</style>
