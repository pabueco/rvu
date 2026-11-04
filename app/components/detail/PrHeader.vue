<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import {
  checksBreakdown, checksLabel, PR_STATE_LABELS, prState, REVIEW_STATUS_LABELS, reviewStatus, type PrState, type ReviewStatus,
} from '@core/domain/prStatus'
import type { CheckSummary } from '@core/domain/types'
import { shortcutHint, shortcutKeys, type ShortcutId } from '~/shortcuts'

type BadgeColor = 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'caution' | 'error' | 'neutral'

const { currentPr, selection, snapshots, titleParser } = useWorkspace()
const actions = usePrActions()

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval>
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 60_000) })
onUnmounted(() => clearInterval(timer))

const STATE_BADGES: Record<PrState, { icon: string, color: BadgeColor }> = {
  draft: { icon: 'i-lucide-git-pull-request-draft', color: 'neutral' },
  open: { icon: 'i-lucide-git-pull-request', color: 'success' },
  merged: { icon: 'i-lucide-git-merge', color: 'secondary' },
  closed: { icon: 'i-lucide-git-pull-request-closed', color: 'error' },
}

const REVIEW_BADGES: Record<ReviewStatus, { icon: string, color: BadgeColor }> = {
  approved: { icon: 'i-lucide-check', color: 'success' },
  changes_requested: { icon: 'i-lucide-file-diff', color: 'caution' },
  review_required: { icon: 'i-lucide-eye', color: 'warning' },
  review_requested: { icon: 'i-lucide-eye', color: 'neutral' },
}

const CHECK_BADGES: Record<CheckSummary['state'], { icon: string, color: BadgeColor }> = {
  success: { icon: 'i-lucide-circle-check', color: 'success' },
  failure: { icon: 'i-lucide-circle-x', color: 'error' },
  cancelled: { icon: 'i-lucide-circle-slash', color: 'neutral' },
  pending: { icon: 'i-lucide-circle-dashed', color: 'warning' },
}

const parsed = computed(() => currentPr.value ? titleParser.value(currentPr.value.title) : null)

const kicker = computed(() => {
  const pr = currentPr.value
  if (!pr) return ''
  return [parsed.value?.type, parsed.value?.scope, `#${pr.number}`, pr.repo].filter(Boolean).join(' · ')
})

const state = computed(() => currentPr.value ? prState(currentPr.value) : null)

const review = computed(() => {
  const snapshot = currentPr.value && snapshots.value.get(currentPr.value.key)
  return snapshot ? reviewStatus(snapshot) : null
})

const reviewers = computed(() => (currentPr.value?.reviewRequests ?? [])
  .map(r => r.kind === 'user' ? `@${r.login}` : r.slug))

const reviewTitle = computed(() => reviewers.value.length ? `Requested: ${reviewers.value.join(', ')}` : undefined)

const checks = computed(() => currentPr.value?.signals?.checks ?? null)
const conflicting = computed(() => currentPr.value?.signals?.mergeable === 'conflicting')

const updatedAt = computed(() => currentPr.value?.updatedAt ?? null)
const updatedAgo = computed(() => {
  const ago = updatedAt.value ? shortAgo(updatedAt.value, now.value) : ''
  return ago === 'now' ? 'updated just now' : `updated ${ago} ago`
})

const item = (shortcut: ShortcutId, label: string, icon: string, onSelect: () => void, description?: string) =>
  ({ label, icon, shortcut, onSelect, description })

const branchMenu = computed(() => [[
  item('copyBranch', 'Copy branch name', 'i-lucide-git-branch', actions.copyBranch),
  item('copyCheckout', 'Copy checkout command', 'i-lucide-terminal', actions.copyCheckout, actions.checkout.value ?? undefined),
]])

const inFolder = computed(() => selection.value.kind === 'folder')

const actionsMenu = computed(() => {
  const onGraphite = actions.provider.value === 'graphite'
  return [
    ...inFolder.value ? [[item('goPrView', 'Open in PR view', 'i-lucide-git-pull-request', actions.openPrView)]] : [],
    [
      item('openPr', `Open on ${actions.hostName.value}`, 'i-lucide-external-link', actions.openPr),
      ...onGraphite ? [item('openOnGitHub', 'Open on GitHub', 'i-lucide-github', actions.openOnGitHub)] : [],
    ],
    [
      item('copyPrLink', 'Copy link to PR', 'i-lucide-link', actions.copyPrLink),
      ...onGraphite ? [item('copyGitHubLink', 'Copy link to GitHub', 'i-lucide-github', actions.copyGitHubLink)] : [],
      item('copyTitle', 'Copy title', 'i-lucide-text-cursor', actions.copyTitle),
      item('copyBranch', 'Copy branch name', 'i-lucide-git-branch', actions.copyBranch),
      item('copyCheckout', 'Copy checkout command', 'i-lucide-terminal', actions.copyCheckout),
    ],
  ]
})
</script>

<template>
  <header v-if="currentPr && state" class="px-4 py-2.5 border-b border-default space-y-1.5" aria-label="Pull request">
    <div class="flex items-start gap-2">
      <div class="flex-1 min-w-0">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-dimmed">
          <p class="min-w-0 truncate select-text" :title="kicker">
            {{ kicker }}
          </p>
          <span v-if="currentPr.author" class="select-text">@{{ currentPr.author.login }}</span>
          <PrStats :stats="currentPr.stats" />
          <span v-if="updatedAt" :title="new Date(updatedAt).toLocaleString()">{{ updatedAgo }}</span>
        </div>
        <h2
          class="mt-1.5 text-lg font-semibold leading-snug text-highlighted break-words select-text"
          :class="{ 'first-letter:uppercase': parsed?.type }"
        >
          {{ parsed?.description }}
        </h2>
      </div>
      <UButton
        v-if="inFolder"
        icon="i-lucide-git-pull-request"
        size="xs"
        variant="soft"
        color="neutral"
        label="PR view"
        :title="`Open in PR view (${shortcutHint('goPrView')})`"
        class="shrink-0"
        @click="actions.openPrView"
      />
      <UButton
        icon="i-lucide-external-link"
        size="xs"
        variant="soft"
        color="neutral"
        :label="actions.hostName.value"
        :title="`Open PR on ${actions.hostName.value} (${shortcutHint('openPr')})`"
        class="shrink-0"
        @click="actions.openPr"
      />
      <UDropdownMenu :items="actionsMenu" :content="{ align: 'end' }">
        <UButton
          icon="i-lucide-ellipsis"
          size="xs"
          variant="ghost"
          color="neutral"
          class="shrink-0"
          aria-label="PR actions"
        />
        <template #item-trailing="{ item: entry }">
          <ShortcutKeys v-if="entry.shortcut" :keys="shortcutKeys(entry.shortcut)" class="ms-4" />
        </template>
      </UDropdownMenu>
    </div>

    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
      <span class="flex flex-wrap items-center gap-1.5">
        <UBadge size="sm" variant="subtle" v-bind="STATE_BADGES[state]" :label="PR_STATE_LABELS[state]" />
        <UBadge
          v-if="review"
          size="sm"
          variant="subtle"
          v-bind="REVIEW_BADGES[review]"
          :label="REVIEW_STATUS_LABELS[review]"
          :title="reviewTitle"
        />
        <button
          v-if="checks"
          type="button"
          class="inline-flex rounded-md"
          :title="`${checksBreakdown(checks)}. Open them on GitHub.`"
          @click="actions.openChecks"
        >
          <UBadge size="sm" variant="subtle" v-bind="CHECK_BADGES[checks.state]" :label="checksLabel(checks)" />
        </button>
        <UBadge v-if="conflicting" size="sm" variant="subtle" color="error" icon="i-lucide-triangle-alert" label="Conflicts" />
      </span>

      <span class="flex min-w-0 items-center gap-1">
        <UDropdownMenu :items="branchMenu" :content="{ align: 'start' }">
          <UButton
            icon="i-lucide-git-branch"
            trailing-icon="i-lucide-chevron-down"
            size="xs"
            variant="ghost"
            color="neutral"
            :label="currentPr.headRef"
            :title="currentPr.headRef"
            class="min-w-0 max-w-72 font-mono"
            :ui="{ label: 'truncate' }"
          />
          <template #item-trailing="{ item: entry }">
            <ShortcutKeys v-if="entry.shortcut" :keys="shortcutKeys(entry.shortcut)" class="ms-4" />
          </template>
          <template #item-description="{ item: entry }">
            <span class="font-mono select-text">{{ entry.description }}</span>
          </template>
        </UDropdownMenu>
        <UIcon name="i-lucide-arrow-right" class="size-3 shrink-0 text-dimmed" aria-label="into" />
        <span class="truncate font-mono select-text" :title="currentPr.baseRef">{{ currentPr.baseRef }}</span>
      </span>
    </div>
  </header>
</template>
