<script setup lang="ts">
import type { FileChange } from '@core/domain/prFiles'
import { sameLogin } from '@core/domain/threadState'
import type { Actor } from '@core/domain/types'
import type { CommentFilter } from '@core/views/diffComments'
import type { FileTreeNode } from '@core/views/fileTree'
import { unchangedLabel } from '@core/views/filesSince'
import { plural } from '@core/domain/words'
import { AGENT_ICON } from '~/lib/badges'

const { viewer, currentSubject } = useWorkspace()
const files = useFiles()
const { isCollapsed, toggle } = useCollapsed()
const attempt = useAttempt()
const { changes } = usePrSummary()
const { choice, words } = useStartingPoint()

/** A stack's combined diff has no sources and no seen marks: its PRs' own Files tabs have those. */
const onStack = computed(() => currentSubject.value?.kind === 'stack')

const subjectNoun = computed(() => (onStack.value ? 'this stack' : 'this PR'))

const emptyMessage = computed(() => {
  // The line under the list says why, and how to set one.
  if (files.needsCheckout.value) return null

  const loaded = files.shownFiles.value?.files
  if (!loaded || loaded.status === 'loading') return 'Loading files…'
  if (loaded.status === 'failed') return loaded.error
  if (files.commentFilterMisses.value)
    return `${filterName.value === 'You' ? 'You haven’t' : `${filterName.value} hasn’t`} commented on ${subjectNoun.value}.`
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
    case 'agent':
      return 'Local agent'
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
      ...menu.people.map(({ actor, count }) =>
        option(actor.login, { kind: 'person', login: actor.login }, plural(count, 'comment'), { actor }),
      ),
    ],
    [
      option('People', { kind: 'people' }, plural(menu.peopleTotal, 'comment'), { icon: 'i-lucide-users' }),
      option('Agents & bots', { kind: 'bots' }, plural(menu.botsTotal, 'comment'), { icon: 'i-lucide-bot' }),
      option('Local agent', { kind: 'agent' }, plural(menu.items, 'item'), { icon: AGENT_ICON }),
    ],
  ]
})

const hideSeenItem = computed(() => ({
  label: 'Hide seen',
  type: 'checkbox' as const,
  checked: files.hideSeen.value,
  onUpdateChecked: (on: boolean) => {
    files.hideSeen.value = on
  },
}))

/** Whether a view option hides something here, which its button's dot says. */
const viewFiltered = computed(() => (files.hideSeen.value && !onStack.value) || files.hideResolved.value)

const viewMenu = computed(() => [
  [
    ...(onStack.value ? [] : [hideSeenItem.value]),
    {
      label: 'Hide resolved',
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

const unchangedText = (count: number) => unchangedLabel(count, choice.value, words.value)

/** Remote splits off the unchanged files once the comparison is in, so until then a line says it's comparing. */
const comparing = computed(() => files.source.value === 'remote' && changes.value?.kind === 'loading')

async function toggleSeen(file: FileChange) {
  await attempt(() => files.toggleSeen(file, { advance: false }))
}
</script>

<template>
  <section class="@container h-full min-h-0 flex flex-col min-w-0" aria-label="Changed files">
    <header class="space-y-1.5 px-3 py-2 border-b border-default">
      <FilesSourceBar v-if="!onStack" />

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
            <UChip :show="viewFiltered" size="sm" inset>
              <UButton icon="i-lucide-sliders-horizontal" color="neutral" variant="ghost" aria-label="View options" />
            </UChip>
          </UDropdownMenu>
        </template>
      </div>
    </header>

    <div class="flex-1 min-h-0 overflow-y-auto p-1.5">
      <div
        v-if="!files.rows.value.length && emptyMessage"
        class="flex flex-col items-center gap-2 px-2 py-6 text-sm text-muted"
      >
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
        <FoldedGroupLine
          v-if="node.kind === 'unchanged'"
          :label="unchangedText(node.fileCount)"
          :folded="files.unchangedFolded.value"
          :indent="indent(depth)"
          @toggle="files.toggleUnchanged()"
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
          :items="files.canComment.value ? (files.itemCounts.value.get(node.file.path) ?? null) : null"
          :selected="node.file.path === files.selectedFile.value?.path"
          :places="files.placesOf(node.file.path)"
          @select="files.select(node.file.path)"
          @toggle-seen="toggleSeen(node.file)"
        />
      </template>
      <FoldedGroupLine v-if="comparing" label="Comparing…" inert :folded="true" />
      <FilesSideBranchLine v-if="onStack" />
      <FilesNoCheckoutLine
        v-if="files.needsCheckout.value && currentSubject"
        :repo="currentSubject.snapshot.pr.repo"
        class="px-2 py-1.5"
      />
    </div>
  </section>
</template>
