<script setup lang="ts">
import type { PrLink, PrLinkGroup } from '@core/domain/commentLinks'
import { previewOf } from '@core/domain/preview'
import type { ThreadView } from '@core/domain/threadView'
import { collapseKeys } from '@core/views/collapseKeys'
import { openExternal } from '~/platform/tauri'

// What a PR is about, above its conversation: its description, then the links that
// tools posted as comments, such as its Linear issues or a deployed preview.
const props = defineProps<{ description: ThreadView | null }>()

const { selectedThreadKey, openThread, threads, currentPr, currentPrLinks } = useWorkspace()
const { isCollapsed, toggle } = useCollapsed()
const copy = useCopy()

const ICONS: Record<string, string> = { linear: 'i-lucide-square-kanban' }
const iconOf = (group: PrLinkGroup) => ICONS[group.sourceId] ?? 'i-lucide-link'

const selected = computed(() => props.description !== null && selectedThreadKey.value === props.description.thread.key)
const preview = computed(() => previewOf(props.description?.lastMessage?.body))

const button = ref<HTMLElement | null>(null)
watch(selected, isSelected => {
  if (isSelected) button.value?.scrollIntoView({ block: 'nearest' })
})

function showSource(link: PrLink) {
  const main = threads.value.find(t => t.pr.key === currentPr.value?.key && t.thread.kind === 'main')
  if (main) void openThread(main, link.eventId)
}

const menuOf = (link: PrLink) => [
  [
    { label: 'Open link', icon: 'i-lucide-external-link', onSelect: () => void openExternal(link.url) },
    { label: 'Copy link', icon: 'i-lucide-link', onSelect: () => void copy(link.url, 'link') },
    { label: 'Show source comment', icon: 'i-lucide-message-square', onSelect: () => showSource(link) },
  ],
]

const collapsed = (group: PrLinkGroup) => isCollapsed(collapseKeys.links(group.sourceId), false)
</script>

<template>
  <div class="space-y-0.5">
    <button
      v-if="description"
      ref="button"
      type="button"
      class="w-full rounded-md border border-transparent px-2.5 py-2 text-left transition-colors"
      :class="selected ? 'list-item-selected' : 'hover:bg-elevated/50'"
      :aria-current="selected ? 'true' : undefined"
      @click="openThread(description)"
    >
      <span class="flex items-center gap-1.5 text-sm">
        <UIcon name="i-lucide-file-text" class="size-3.5 shrink-0 text-muted" />
        <span class="font-medium text-default">Description</span>
      </span>
      <span v-if="preview" class="mt-0.5 block truncate pl-5 text-sm text-muted">{{ preview }}</span>
    </button>

    <template v-for="group in currentPrLinks" :key="group.sourceId">
      <template v-if="group.links.length > 1">
        <ThreadsSectionHeader
          :label="group.label"
          :count="group.links.length"
          :collapsed="collapsed(group)"
          @toggle="toggle(collapseKeys.links(group.sourceId), false)"
        />
        <!-- The line, under the header's start, says where the group ends, as for a stack in the sidebar. -->
        <div v-if="!collapsed(group)" class="ml-[17px] border-l border-default pl-1">
          <ThreadsPrLinkRow
            v-for="link in group.links"
            :key="link.url"
            :link="link"
            :icon="iconOf(group)"
            :menu="menuOf(link)"
          />
        </div>
      </template>
      <ThreadsPrLinkRow
        v-else
        :link="group.links[0]!"
        :icon="iconOf(group)"
        :menu="menuOf(group.links[0]!)"
        :group="group.links[0]!.label === group.label ? undefined : group.label"
      />
    </template>

    <!-- Where the threads start. -->
    <hr v-if="description || currentPrLinks.length" class="mx-2.5 !my-2 border-default" />
  </div>
</template>
