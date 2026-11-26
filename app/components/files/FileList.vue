<script setup lang="ts">
import type { FileChange } from '@core/domain/prFiles'
import { sameLogin } from '@core/domain/threadState'
import type { Actor } from '@core/domain/types'
import type { CommentFilter } from '@core/views/diffComments'
import { syncSummary } from '@core/views/localSync'
import type { LocalUnavailable } from '~/composables/usePrFiles'
import { errorText } from '~/errorText'

const { currentPr, viewer } = useWorkspace()
const files = usePrFiles()
const { isCollapsed, toggle } = useCollapsed()
const toast = useToast()
const checkoutOpen = ref(false)

const local = computed(() => files.state.value?.local ?? null)
const sync = computed(() => files.localVersion.value?.sync ?? null)

const UNAVAILABLE: Record<LocalUnavailable, string> = {
  no_checkout: 'No local checkout set for this repo.',
  no_branch: 'This PR’s branch isn’t in the local checkout.',
  no_base: 'The base branch isn’t in the local checkout.',
}

const short = (sha: string) => sha.slice(0, 7)

/** How Local stands, once both versions are in: by commits, and whether the changes differ. */
const syncLine = computed(() => {
  const status = sync.value
  if (!status || files.state.value?.remote.status !== 'ready') return null
  return syncSummary(status, files.content.value)
})

/** Why Local can't be shown, which then takes the line. */
const localProblem = computed(() => {
  const current = local.value
  if (current?.status === 'unavailable') return UNAVAILABLE[current.reason]
  if (current?.status === 'failed') return `Couldn’t read the local branch: ${current.error}`
  return null
})

const options = computed(() => [
  { value: 'remote' as const, label: 'Remote', icon: 'i-lucide-cloud', tooltip: 'The PR as GitHub has it', count: 0 },
  {
    value: 'local' as const,
    label: 'Local',
    icon: 'i-lucide-laptop',
    tooltip: 'The PR as your local branch has it, pushed or not',
    count: 0,
  },
  {
    value: 'difference' as const,
    label: 'Difference',
    icon: 'i-lucide-git-compare',
    count: files.differing.value.size,
    tooltip: 'How your local branch differs from GitHub',
    disabled: sync.value?.kind === 'in_sync',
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

const counted = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${count} ${many}`)
const comments = (count: number) => counted(count, 'comment', 'comments')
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
      option('Files with comments', { kind: 'commented' }, counted(menu.files, 'file', 'files'), {
        icon: 'i-lucide-files',
      }),
    ],
    [
      ...(me
        ? [
            option('You', { kind: 'person', login: me.login }, comments(menu.viewer), {
              actor: { login: me.login, kind: 'user' },
            }),
          ]
        : []),
      ...menu.people.map(({ actor, comments: count }) =>
        option(actor.login, { kind: 'person', login: actor.login }, comments(count), { actor }),
      ),
    ],
    [
      option('People', { kind: 'people' }, comments(menu.peopleTotal), { icon: 'i-lucide-users' }),
      option('Agents & bots', { kind: 'bots' }, comments(menu.botsTotal), { icon: 'i-lucide-bot' }),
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

function setSource(value: string | number) {
  if (value === 'remote' || value === 'local' || value === 'difference') void files.setSource(value)
}

/** A file's icon sits under its folder's icon, one chevron in. */
const indent = (depth: number) => 8 + depth * 18

async function toggleSeen(file: FileChange) {
  try {
    await files.toggleSeen(file, { advance: false })
  } catch (e) {
    toast.add({ title: errorText(e), color: 'error' })
  }
}
</script>

<template>
  <section class="@container h-full min-h-0 flex flex-col min-w-0" aria-label="Changed files">
    <header class="space-y-1.5 px-3 py-2 border-b border-default">
      <!-- A segmented control: equal parts on a grey track, the selected one raised. -->
      <UTabs
        v-if="files.localDiffers.value"
        :model-value="files.source.value"
        :items="options"
        :content="false"
        variant="pill"
        color="neutral"
        aria-label="Which version of the PR to show"
        @update:model-value="setSource"
      >
        <template #default="{ item }">
          <AppTooltip :text="item.tooltip">
            <span>{{ item.label }}</span>
          </AppTooltip>
        </template>
        <template #trailing="{ item }">
          <span v-if="item.count" class="font-normal text-dimmed tabular-nums">{{ item.count }}</span>
        </template>
      </UTabs>
      <!-- One line, the most relevant: why Local can't be shown, what's compared, or how Local stands. -->
      <p class="flex min-h-5 items-center gap-1.5 text-sm text-muted">
        <template v-if="localProblem">
          <span class="truncate" :title="localProblem">{{ localProblem }}</span>
          <UButton
            v-if="local?.status === 'unavailable' && local.reason === 'no_checkout'"
            label="Set local checkout…"
            variant="link"
            color="neutral"
            class="shrink-0 p-0"
            @click="checkoutOpen = true"
          />
        </template>
        <template v-else-if="files.source.value === 'difference' && files.localVersion.value && currentPr">
          <UIcon name="i-lucide-git-compare" class="size-3.5 shrink-0" />
          <span class="truncate">
            Local <span class="font-mono">{{ short(files.localVersion.value.tip) }}</span> compared with remote
            <span class="font-mono">{{ short(currentPr.headOid) }}</span>
          </span>
        </template>
        <template v-else-if="syncLine">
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
      <template
        v-for="{ node, depth } in files.rows.value"
        :key="node.kind === 'file' ? node.file.path : `${node.path}/`"
      >
        <FilesFolderRow
          v-if="node.kind === 'folder'"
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
    <SidebarCheckoutDialog v-if="currentPr" v-model:open="checkoutOpen" :repo="currentPr.repo" />
  </section>
</template>
