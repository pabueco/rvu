<script setup lang="ts">
import { agoText } from '@core/domain/preview'
import { PR_STATE_LABELS, prState } from '@core/domain/prStatus'
import { PR_STATE_BADGES } from '~/lib/badges'

const { currentPr, currentSnapshot: snapshot, selection } = useWorkspace()
const commands = usePrCommands()

const now = useNow(60_000)

const state = computed(() => (currentPr.value ? prState(currentPr.value) : null))

const checks = computed(() => currentPr.value?.signals?.checks ?? null)
const conflicting = computed(() => currentPr.value?.signals?.mergeable === 'conflicting')

const updatedAt = computed(() => currentPr.value?.updatedAt ?? null)
const updatedAgo = computed(() => (updatedAt.value ? `updated ${agoText(updatedAt.value, now.value)}` : ''))

const inFolder = computed(() => selection.value.kind === 'folder')
</script>

<template>
  <div v-if="currentPr && state" class="shrink-0">
    <DetailPrBar />

    <header class="px-4 pt-2.5 border-b border-default" :class="inFolder ? 'pb-2.5' : 'pb-0'" aria-label="Pull request">
      <!-- The buttons sit beside the facts and the title together, so they don't push the facts line down from the bar. -->
      <div class="flex items-center gap-3">
        <div class="min-w-0 flex-1">
          <!-- One line: what doesn't fit wraps out of sight, last items first. -->
          <p
            class="meta flex h-4 min-w-0 flex-wrap overflow-hidden text-xs leading-4 whitespace-nowrap text-muted *:min-w-0 *:truncate *:select-text"
          >
            <span v-if="currentPr.author">@{{ currentPr.author.login }}</span>
            <PrStats :stats="currentPr.stats" />
            <span v-if="updatedAt" :title="new Date(updatedAt).toLocaleString()">{{ updatedAgo }}</span>
          </p>

          <!-- One per PR, so a save that's still going when another PR opens can't show here. -->
          <DetailPrTitle :key="currentPr.key" />
        </div>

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
            <!-- One per PR, so a menu left open doesn't carry its note and ticks over to the next PR. -->
            <ActionsRunMenu :key="currentPr.key" :pr="currentPr" />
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
        </div>
      </div>

      <div class="mt-3.5 flex flex-wrap items-center gap-1.5 text-xs">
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

        <!-- One per PR, so neither a save still going nor a picker left open carries over to the next PR. -->
        <DetailPrLabels :key="currentPr.key" />

        <DetailPrBranch :head-ref="currentPr.headRef" :base-ref="currentPr.baseRef" />
      </div>

      <!-- Tabs only in PR view: a smart folder lists threads, so it's always the conversation there. -->
      <DetailPrTabs v-if="!inFolder" />
    </header>
  </div>
</template>

<style scoped>
.meta > * + *::before {
  content: '·';
  margin-inline: 0.375rem;
  color: var(--ui-text-dimmed);
}
</style>
