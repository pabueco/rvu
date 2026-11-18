<script setup lang="ts">
import type { FileChange, SyncStatus } from '@core/domain/prFiles'
import type { LocalUnavailable } from '~/composables/usePrFiles'

const { currentPr } = useWorkspace()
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

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

function syncText(status: SyncStatus, differing: number): string {
  const differ = differing ? ` · ${plural(differing, 'file')} differ${differing === 1 ? 's' : ''}` : ''
  switch (status.kind) {
    case 'in_sync': return 'Local matches GitHub.'
    case 'ahead': return `${plural(status.commits, 'commit')} not pushed${differ}`
    case 'behind': return `GitHub has ${plural(status.commits, 'commit')} you haven’t pulled${differ}`
    case 'diverged': return `Rebased or amended since the last push${differ}`
    case 'unknown': return `Local differs from GitHub${differ}`
  }
}

/** One line under the switch, saying what's shown and how local stands. */
const status = computed(() => {
  const current = local.value
  if (current?.status === 'unavailable') return UNAVAILABLE[current.reason]
  if (current?.status === 'failed') return `Couldn’t read the local branch: ${current.error}`
  if (!sync.value) return ''
  return syncText(sync.value, files.differing.value.size)
})

const localDisabled = computed(() => local.value?.status === 'unavailable' || local.value?.status === 'failed')

const options = computed(() => [
  { value: 'remote' as const, label: 'Remote', icon: 'i-lucide-cloud', tooltip: 'The PR as GitHub has it', count: 0, disabled: false },
  { value: 'local' as const, label: 'Local', icon: 'i-lucide-laptop', tooltip: 'The PR as your local branch has it, pushed or not', count: 0, disabled: localDisabled.value },
  {
    value: 'difference' as const,
    label: 'Difference',
    icon: 'i-lucide-git-compare',
    count: files.differing.value.size,
    tooltip: 'How your local branch differs from GitHub',
    disabled: localDisabled.value || sync.value?.kind === 'in_sync',
  },
])

const emptyMessage = computed(() => {
  const loaded = files.sourceFiles.value
  if (loaded.status === 'loading') return 'Loading files…'
  if (loaded.status === 'failed') return loaded.error
  if (files.filter.value || files.hideSeen.value) return 'No files match.'
  return files.source.value === 'difference' ? 'Local matches GitHub.' : 'No files changed.'
})

function setSource(value: string | number) {
  if (value === 'remote' || value === 'local' || value === 'difference') void files.setSource(value)
}

/** A file's icon sits under its folder's icon, one chevron in. */
const indent = (depth: number) => 8 + depth * 18

async function toggleSeen(file: FileChange) {
  try {
    await files.toggleSeen(file, { advance: false })
  }
  catch (e) {
    toast.add({ title: e instanceof Error ? e.message : String(e), color: 'error' })
  }
}
</script>

<template>
  <section class="@container h-full min-h-0 flex flex-col min-w-0" aria-label="Changed files">
    <header class="space-y-1.5 px-3 py-2 border-b border-default">
      <!-- A segmented control: equal parts on a grey track, the selected one raised. -->
      <UTabs
        :model-value="files.source.value"
        :items="options"
        :content="false"
        variant="pill"
        color="neutral"
        size="xs"
        :ui="{ list: 'p-0.5', indicator: 'inset-y-0.5', trigger: 'py-1', leadingIcon: 'size-3' }"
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
      <p v-if="status" class="flex items-center gap-1.5 text-xs text-muted">
        <span class="truncate" :title="status">{{ status }}</span>
        <UButton
          v-if="local?.status === 'unavailable' && local.reason === 'no_checkout'"
          label="Set local checkout…"
          size="xs"
          variant="link"
          color="neutral"
          class="shrink-0 p-0"
          @click="checkoutOpen = true"
        />
      </p>
      <div class="flex items-center gap-1.5">
        <UInput
          v-model="files.filter.value"
          icon="i-lucide-search"
          size="xs"
          placeholder="Filter files"
          class="flex-1 min-w-0"
          aria-label="Filter files by path"
        />
        <UButton
          v-if="files.source.value !== 'difference'"
          icon="i-lucide-eye-off"
          label="Hide seen"
          size="xs"
          color="neutral"
          :variant="files.hideSeen.value ? 'soft' : 'ghost'"
          :aria-pressed="files.hideSeen.value"
          @click="files.hideSeen.value = !files.hideSeen.value"
        />
      </div>
    </header>

    <div class="flex-1 min-h-0 overflow-y-auto p-1.5">
      <p v-if="!files.rows.value.length" class="px-2 py-6 text-center text-sm text-muted">
        {{ emptyMessage }}
      </p>
      <template v-for="{ node, depth } in files.rows.value" :key="node.kind === 'file' ? node.file.path : `${node.path}/`">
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
          :selected="node.file.path === files.selectedFile.value?.path"
          @select="files.select(node.file.path)"
          @toggle-seen="toggleSeen(node.file)"
        />
      </template>
    </div>
    <SidebarCheckoutDialog v-if="currentPr" v-model:open="checkoutOpen" :repo="currentPr.repo" />
  </section>
</template>
