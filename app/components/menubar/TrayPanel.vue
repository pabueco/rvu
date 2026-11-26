<script setup lang="ts">
import { folderEmptyMessage } from '@core/views/folders'
import { syncStatusText } from '@core/views/syncStatus'
import type { ThreadCardModel } from '@core/views/threadCard'
import { emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  MAIN_WINDOW,
  MENU_BAR_ACTION,
  MENU_BAR_READY,
  MENU_BAR_STATE,
  type MenuBarAction,
  type MenuBarState,
} from '~/menuBar'

const state = shallowRef<MenuBarState | null>(null)

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval>
let stopListening: UnlistenFn | undefined

const hide = () => void getCurrentWindow().hide()
const send = (action: MenuBarAction) => void emitTo(MAIN_WINDOW, MENU_BAR_ACTION, action)

/** For what takes you somewhere else. The panel stays up to triage the next thing. */
function leave(action: MenuBarAction) {
  send(action)
  hide()
}

const onItemClick = (event: MouseEvent, { threadKey }: ThreadCardModel) =>
  leave({ kind: event.metaKey ? 'browser' : 'open', threadKey })

const menuFor = ({ threadKey, unread }: ThreadCardModel) => [
  [
    {
      label: 'Open in PR view',
      icon: 'i-lucide-git-pull-request',
      onSelect: () => leave({ kind: 'prView', threadKey }),
    },
    { label: 'Open in browser', icon: 'i-lucide-external-link', onSelect: () => leave({ kind: 'browser', threadKey }) },
  ],
  [
    unread
      ? { label: 'Mark as read', icon: 'i-lucide-mail-open', onSelect: () => send({ kind: 'read', threadKey }) }
      : { label: 'Mark as unread', icon: 'i-lucide-mail', onSelect: () => send({ kind: 'unread', threadKey }) },
    { label: 'Mark done', icon: 'i-lucide-check', onSelect: () => send({ kind: 'done', threadKey }) },
  ],
]

const status = computed(
  () =>
    state.value?.error ??
    (state.value ? syncStatusText(state.value.sync, state.value.reloading ? 'everything' : null, now.value) : null),
)

// `Esc` in an open context menu is for the menu.
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && !document.querySelector('[role="menu"]')) hide()
}

onMounted(async () => {
  // The window is see-through, so only the panel's rounded shape shows.
  document.documentElement.style.background = 'transparent'
  document.body.style.background = 'transparent'
  timer = setInterval(() => {
    now.value = Date.now()
  }, 15_000)
  window.addEventListener('keydown', onKeydown)
  stopListening = await listen<MenuBarState>(MENU_BAR_STATE, ({ payload }) => {
    state.value = payload
    now.value = Date.now()
  })
  await emitTo(MAIN_WINDOW, MENU_BAR_READY)
})

onUnmounted(() => {
  clearInterval(timer)
  window.removeEventListener('keydown', onKeydown)
  stopListening?.()
})
</script>

<template>
  <section
    class="h-full flex flex-col overflow-hidden rounded-[10px] border border-default bg-default"
    aria-label="Inbox"
  >
    <header class="@container grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 py-1.5 border-b border-default">
      <h1 class="text-sm font-semibold text-highlighted">Inbox</h1>
      <RoleFilter
        v-if="state"
        :model-value="state.filter"
        :counts="state.counts"
        size="xs"
        @update:model-value="send({ kind: 'setFilter', filter: $event })"
      />
      <span v-else />

      <div class="justify-self-end">
        <ThreadsGroupToggle size="xs" :grouped="state?.tree != null" @toggle="send({ kind: 'toggleGrouped' })" />
      </div>
    </header>

    <div class="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-2">
      <p v-if="state && !state.items.length" class="px-2 py-6 text-center text-sm text-muted">
        {{ folderEmptyMessage('inbox', state.filter) }}
      </p>

      <ThreadsGroupTree
        v-if="state?.tree"
        :nodes="state.tree"
        :item-key="item => item.threadKey"
        :header-of="key => state?.headers[key] ?? null"
      >
        <template #item="{ item, withTitle }">
          <UContextMenu :items="menuFor(item)">
            <ThreadsThreadCardButton
              :card="item"
              :with-title="withTitle"
              :now="now"
              @click="onItemClick($event, item)"
            />
          </UContextMenu>
        </template>
      </ThreadsGroupTree>

      <div v-else class="space-y-0.5">
        <UContextMenu v-for="item in state?.items" :key="item.threadKey" :items="menuFor(item)">
          <ThreadsThreadCardButton :card="item" with-title :now="now" @click="onItemClick($event, item)" />
        </UContextMenu>
      </div>
    </div>

    <footer class="flex items-center gap-1 px-3 py-1.5 border-t border-default">
      <p
        class="flex-1 min-w-0 truncate text-xs"
        :class="state?.error ? 'text-error' : 'text-dimmed'"
        :title="status ?? undefined"
        aria-live="polite"
      >
        {{ status }}
      </p>
      <UButton
        icon="i-lucide-refresh-cw"
        size="xs"
        variant="ghost"
        color="neutral"
        aria-label="Reload"
        title="Reload"
        :loading="state?.reloading"
        @click="send({ kind: 'reload' })"
      />
      <UButton label="Open CodeComms" size="xs" variant="ghost" color="neutral" @click="leave({ kind: 'openApp' })" />
    </footer>
  </section>
</template>
