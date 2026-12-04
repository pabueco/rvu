<script setup lang="ts">
import type { FileChange } from '@core/domain/prFiles'
import { sameLogin } from '@core/domain/threadState'
import type { Actor } from '@core/domain/types'
import type { CommentFilter } from '@core/views/diffComments'
import type { FileTreeNode } from '@core/views/fileTree'
import { sinceStatus, unchangedLabel } from '@core/views/filesSince'
import { localMark, syncSummary } from '@core/views/localSync'
import { plural } from '@core/domain/words'
import type { LocalUnavailable } from '~/composables/prFiles/load'

const { currentPr, viewer } = useWorkspace()
const files = usePrFiles()
const { isCollapsed, toggle } = useCollapsed()
const attempt = useAttempt()
const { chooseCheckout } = useChooseCheckout()
// Showing the Files tab after arriving at the PR is looking at it.
const { changes } = usePrSummary()
const { pointPushes, fellBack, choice, pushes } = useStartingPoint()

async function chooseCurrentCheckout() {
  if (currentPr.value) await chooseCheckout(currentPr.value.repo)
}

const local = computed(() => files.state.value?.local ?? null)
const sync = computed(() => files.localVersion.value?.sync ?? null)

const UNAVAILABLE: Record<LocalUnavailable, string> = {
  no_checkout: 'No local checkout set for this repo.',
  no_branch: 'This PR’s branch isn’t in the local checkout.',
  no_base: 'The base branch isn’t in the local checkout.',
}

const differingCount = computed(() => files.differing.value.size)

const short = (sha: string) => sha.slice(0, 7)

/** How Local stands, once both versions are in: by commits, and whether the changes differ. */
const syncLine = computed(() => {
  const status = sync.value
  if (!status || files.state.value?.remote.status !== 'ready') return null
  return syncSummary(status, files.content.value)
})

/** What follows the starting point on Remote: its pushes, or why they can't be counted. */
const since = computed(() => sinceStatus(changes.value, fellBack.value, pointPushes.value))

const localVersionMark = computed(() => {
  const version = files.localVersion.value
  return version ? localMark(version.sync, version.counts) : null
})

/** Why Local can't be shown, which then takes the line. */
const localProblem = computed(() => {
  const current = local.value
  if (current?.status === 'unavailable') return UNAVAILABLE[current.reason]
  if (current?.status === 'failed') return `Couldn’t read the local branch: ${current.error}`
  return null
})

/** Which sources are still loading, so the control can be there before they are. */
const loading = computed(() => {
  const current = files.state.value
  const localLoading = !current || current.local.status === 'loading'
  return {
    remote: !current || current.remote.status === 'loading',
    local: localLoading,
    difference: localLoading || files.localVersion.value?.difference.status === 'loading',
  }
})

/** The starting point is the line on Remote, and the first line when there's no switch. */
const showsStartingPoint = computed(() => Boolean(localProblem.value) || files.source.value === 'remote')

const options = computed(() => [
  {
    value: 'remote' as const,
    label: 'Remote',
    icon: 'i-lucide-cloud',
    tooltip: 'The PR as GitHub has it',
    loading: loading.value.remote,
  },
  {
    value: 'local' as const,
    label: 'Local',
    icon: 'i-lucide-laptop',
    tooltip: syncLine.value ?? 'The PR as your local branch has it, pushed or not',
    loading: loading.value.local,
  },
  {
    value: 'difference' as const,
    label: 'Difference',
    icon: 'i-lucide-git-compare',
    tooltip: 'How your local branch differs from GitHub',
    disabled: sync.value?.kind === 'in_sync',
    loading: loading.value.difference,
  },
])

const emptyMessage = computed(() => {
  const loaded = files.sourceFiles.value
  if (loaded.status === 'loading') return 'Loading files…'
  if (loaded.status === 'failed') return loaded.error
  if (files.commentFilterMisses.value)
    return `${filterName.value === 'You' ? 'You haven’t' : `${filterName.value} hasn’t`} commented on this PR.`
  if (files.filter.value || files.hideSeen.value || files.commentFilter.value) return 'No files match.'
  return files.source.value === 'difference' ? 'Local matches remote.' : 'No files changed.'
})

const isViewer = (login: string) => sameLogin(login, viewer.value?.login ?? '')

const sameFilter = (a: CommentFilter | null, b: CommentFilter) =>
  a?.kind === b.kind && (a.kind !== 'person' || (b.kind === 'person' && sameLogin(a.login, b.login)))

/** What the Comments menu's pick is called, on its button and in its empty state. */
const filterName = computed(() => {
  const filter = files.commentFilter.value
  switch (filter?.kind) {
    case undefined:
      return null
    case 'commented':
      return 'Files with comments'
    case 'person':
      return isViewer(filter.login) ? 'You' : filter.login
    case 'people':
      return 'People'
    case 'bots':
      return 'Agents & bots'
  }
})

/** As in Linear: which files have comments, and who wrote them. Picking the one picked clears it. */
const commentMenu = computed(() => {
  const menu = files.commentMenu.value
  const option = (label: string, filter: CommentFilter, suffix: string, extra: { icon?: string; actor?: Actor }) => ({
    label,
    suffix,
    type: 'checkbox' as const,
    checked: sameFilter(files.commentFilter.value, filter),
    onSelect: () => {
      files.commentFilter.value = sameFilter(files.commentFilter.value, filter) ? null : filter
    },
    ...(extra.actor ? { slot: 'person', actor: extra.actor } : { icon: extra.icon }),
  })
  const me = viewer.value
  return [
    [
      option('Files with comments', { kind: 'commented' }, plural(menu.files, 'file'), {
        icon: 'i-lucide-files',
      }),
    ],
    [
      ...(me
        ? [
            option('You', { kind: 'person', login: me.login }, plural(menu.viewer, 'comment'), {
              actor: { login: me.login, kind: 'user' },
            }),
          ]
        : []),
      ...menu.people.map(({ actor, comments: count }) =>
        option(actor.login, { kind: 'person', login: actor.login }, plural(count, 'comment'), { actor }),
      ),
    ],
    [
      option('People', { kind: 'people' }, plural(menu.peopleTotal, 'comment'), { icon: 'i-lucide-users' }),
      option('Agents & bots', { kind: 'bots' }, plural(menu.botsTotal, 'comment'), { icon: 'i-lucide-bot' }),
    ],
  ]
})

const viewMenu = computed(() => [
  [
    {
      label: 'Hide seen',
      type: 'checkbox' as const,
      checked: files.hideSeen.value,
      onUpdateChecked: (on: boolean) => {
        files.hideSeen.value = on
      },
    },
    {
      label: 'Hide resolved threads',
      type: 'checkbox' as const,
      checked: files.hideResolved.value,
      onUpdateChecked: (on: boolean) => {
        files.hideResolved.value = on
      },
    },
  ],
])

/** A file's icon sits under its folder's icon, one chevron in. */
const indent = (depth: number) => 8 + depth * 18

function rowKey(node: FileTreeNode) {
  switch (node.kind) {
    case 'file':
      return node.file.path
    case 'folder':
      return `${node.path}/`
    case 'unchanged':
      return 'unchanged'
  }
}

const unchangedText = (count: number) => unchangedLabel(count, choice.value, pushes.value)

const unchangedFolded = computed(() => isCollapsed(files.unchangedKey(), true))
const unchangedIcon = computed(() => (unchangedFolded.value ? 'i-lucide-chevron-right' : 'i-lucide-chevron-down'))

async function toggleSeen(file: FileChange) {
  await attempt(() => files.toggleSeen(file, { advance: false }))
}
</script>

<template>
  <section class="@container h-full min-h-0 flex flex-col min-w-0" aria-label="Changed files">
    <header class="space-y-1.5 px-3 py-2 border-b border-default">
      <!-- Only a missing or broken local branch leaves nothing to pick, which the line below then says. -->
      <SegmentedControl
        v-if="!localProblem"
        :model-value="files.source.value"
        :items="options"
        full
        aria-label="Which version of the PR to show"
        @update:model-value="files.setSource"
      >
        <template #trailing="{ item }">
          <span v-if="item.value === 'local' && localVersionMark" class="text-xs font-normal text-dimmed tabular-nums">
            {{ localVersionMark }}
          </span>
          <span v-if="item.value === 'difference' && differingCount" class="font-normal text-dimmed tabular-nums">
            {{ differingCount }}
          </span>
        </template>
      </SegmentedControl>

      <div v-if="showsStartingPoint" class="flex min-h-8 items-center gap-1">
        <SummaryStartingPointMenu class="min-w-0" />
        <AppTooltip v-if="since.tip" :text="since.tip">
          <span class="ms-auto shrink-0 text-xs text-dimmed">{{ since.text }}</span>
        </AppTooltip>
        <span v-else class="ms-auto shrink-0 text-xs text-dimmed">{{ since.text }}</span>
      </div>

      <!-- Below the starting point: why Local can't be shown, what's compared, or how Local stands. -->
      <p v-if="localProblem" class="flex min-h-5 items-center gap-1.5 text-sm text-muted">
        <span class="truncate" :title="localProblem">{{ localProblem }}</span>
        <UButton
          v-if="local?.status === 'unavailable' && local.reason === 'no_checkout'"
          label="Set local checkout…"
          variant="link"
          color="neutral"
          class="shrink-0 p-0"
          @click="chooseCurrentCheckout"
        />
      </p>
      <p
        v-else-if="files.source.value === 'difference' && files.localVersion.value && currentPr"
        class="flex min-h-8 items-center gap-1.5 text-sm text-muted"
      >
        <UIcon name="i-lucide-git-compare" class="size-3.5 shrink-0" />
        <span class="truncate">
          Local <span class="font-mono">{{ short(files.localVersion.value.tip) }}</span> compared with remote
          <span class="font-mono">{{ short(currentPr.headOid) }}</span>
        </span>
      </p>
      <p v-else-if="files.source.value === 'local'" class="flex min-h-8 items-center gap-1.5 text-sm text-muted">
        <template v-if="syncLine">
          <UIcon :name="files.localDiffers.value ? 'i-lucide-laptop' : 'i-lucide-check'" class="size-3.5 shrink-0" />
          <span class="truncate" :title="syncLine">{{ syncLine }}</span>
        </template>
      </p>

      <div class="flex items-center gap-1.5 pt-1">
        <UInput
          v-model="files.filter.value"
          icon="i-lucide-search"
          placeholder="Filter files"
          class="flex-1 min-w-0"
          aria-label="Filter files by path"
        />

        <!-- Comments are about GitHub's version, and nothing in the difference is seen or not. -->
        <template v-if="files.canComment.value">
          <UFieldGroup class="shrink-0">
            <UDropdownMenu :items="commentMenu" :content="{ align: 'end' }" :ui="{ content: 'min-w-64 max-h-96' }">
              <UButton
                icon="i-lucide-message-square"
                color="neutral"
                :variant="filterName ? 'soft' : 'ghost'"
                :label="filterName ?? 'Comments'"
                :ui="{ label: 'max-w-32 truncate' }"
              >
                <template v-if="!filterName" #trailing>
                  <span class="font-normal text-dimmed tabular-nums">{{ files.commentMenu.value.files }}</span>
                </template>
              </UButton>
              <template #item-trailing="{ item }">
                <span class="text-dimmed tabular-nums">{{ item.suffix }}</span>
              </template>
              <template #person-leading="{ item }">
                <DetailMessageAvatar :actor="item.actor" size="small" />
              </template>
              <template #person-trailing="{ item }">
                <span class="text-dimmed tabular-nums">{{ item.suffix }}</span>
              </template>
            </UDropdownMenu>
            <AppTooltip v-if="filterName" text="Show all files">
              <UButton
                icon="i-lucide-x"
                color="neutral"
                variant="soft"
                aria-label="Clear the comment filter"
                @click="files.commentFilter.value = null"
              />
            </AppTooltip>
          </UFieldGroup>

          <UDropdownMenu :items="viewMenu" :content="{ align: 'end' }">
            <UChip :show="files.hideSeen.value || files.hideResolved.value" size="sm" inset>
              <UButton icon="i-lucide-sliders-horizontal" color="neutral" variant="ghost" aria-label="View options" />
            </UChip>
          </UDropdownMenu>
        </template>
      </div>
    </header>

    <div class="flex-1 min-h-0 overflow-y-auto p-1.5">
      <div v-if="!files.rows.value.length" class="flex flex-col items-center gap-2 px-2 py-6 text-sm text-muted">
        <p class="text-center">{{ emptyMessage }}</p>
        <UButton
          v-if="files.commentFilterMisses.value"
          label="Clear"
          variant="soft"
          color="neutral"
          @click="files.commentFilter.value = null"
        />
      </div>

      <template v-for="{ node, depth } in files.rows.value" :key="rowKey(node)">
        <UButton
          v-if="node.kind === 'unchanged'"
          :label="unchangedText(node.fileCount)"
          :icon="unchangedIcon"
          color="neutral"
          variant="ghost"
          class="w-full justify-start text-sm text-dimmed"
          :style="{ paddingInlineStart: `${indent(depth)}px` }"
          :aria-expanded="!unchangedFolded"
          @click="toggle(files.unchangedKey(), true)"
        />
        <FilesFolderRow
          v-else-if="node.kind === 'folder'"
          :name="node.name"
          :count="node.fileCount"
          :indent="indent(depth)"
          :collapsed="isCollapsed(files.folderKey(node.path), false)"
          @toggle="toggle(files.folderKey(node.path), false)"
        />
        <FilesFileRow
          v-else
          :file="node.file"
          :indent="indent(depth)"
          :seen="files.seenOf(node.file)"
          :differs="files.source.value !== 'difference' && files.differing.value.has(node.file.path)"
          :threads="files.canComment.value ? (files.threadCounts.value.get(node.file.path) ?? null) : null"
          :selected="node.file.path === files.selectedFile.value?.path"
          @select="files.select(node.file.path)"
          @toggle-seen="toggleSeen(node.file)"
        />
      </template>
    </div>
  </section>
</template>
