<script setup lang="ts">
import { takesItems, takesNote, type Action } from '@core/actions/action'
import { itemId, type ItemRef, type PickableItem } from '@core/actions/items'
import type { PullRequest } from '@core/domain/types'
import { actionIcon } from '~/lib/actionModes'
import { keepMovedFocus } from '~/lib/keepMovedFocus'

// The viewer's actions for a PR, and what one starts with: a note, and the comments and items
// ticked. Both count for one run, so opening the menu starts them over.
// WebKit's Tab skips buttons that have no tabindex, so the ones in here have one.
const props = defineProps<{ pr: PullRequest }>()

const { actionsOn, itemsOn, start } = usePrActions()
const { actions, checkouts } = usePreferences()
const { actionEdit, openSettings } = useAppDialogs()
const { chooseCheckout } = useChooseCheckout()

const open = ref(false)
const note = ref('')
/** What the viewer ticked, or null while they changed nothing. */
const ownTicks = shallowRef<ItemRef[] | null>(null)
/** The action whose items show in place of the actions. */
const picking = shallowRef<Action | null>(null)

watch(open, isOpen => {
  if (!isOpen) return
  note.value = ''
  ownTicks.value = null
  picking.value = null
})

/** The same ones until something about them changes, as the list goes back to its first entry for new ones. */
const items = computed<PickableItem[]>(shown => {
  const current = itemsOn(props.pr)
  return shown && JSON.stringify(shown) === JSON.stringify(current) ? shown : current
})

/** Only of items that are still there, as a sync can take one away while the menu is open. */
const ticked = computed<ItemRef[]>({
  get() {
    const own = ownTicks.value && new Set(ownTicks.value.map(itemId))
    return items.value.filter(item => own?.has(itemId(item.ref)) ?? item.ticked).map(item => item.ref)
  },
  set(refs) {
    ownTicks.value = refs
  },
})

/** What the list shows without a search: information is only there to be found. */
const listed = computed(() =>
  items.value.filter(
    item => item.section !== 'information' || ticked.value.some(ref => itemId(ref) === itemId(item.ref)),
  ),
)

const forRepo = computed(() => actionsOn(props.pr))
const hasNote = computed(() => note.value.trim() !== '')

/** What has to be set up before anything can run here. */
const setup = computed(() => {
  const { repo } = props.pr
  if (!actions.value.length) {
    return {
      label: 'Create an action…',
      icon: 'i-lucide-plus',
      onClick: () => {
        actionEdit.value = { action: null }
      },
    }
  }
  if (forRepo.value.length && !checkouts.value[repo]) {
    return {
      label: `Set a checkout for ${repo} to run actions`,
      icon: 'i-lucide-folder-git-2',
      onClick: () => void chooseCheckout(repo),
    }
  }
  return null
})

const rows = computed(() => {
  if (setup.value) return []

  return forRepo.value.map(({ action, going, problem }) => ({
    action,
    going,
    problem,
    disabled: problem !== null || (hasNote.value && !takesNote(action)),
    takesItems: takesItems(action),
    countLabel: `${ticked.value.length} of ${listed.value.length} comments and items for ${action.name}`,
  }))
})

const showsNote = computed(() => rows.value.some(({ action }) => takesNote(action)))

const runButton = ref<{ $el: HTMLElement } | null>(null)

/**
 * Closes first, so what it opens isn't behind this. Run has the focus by then, as a dialog gives it
 * back to what had it, and the row is gone.
 */
function closeAnd(then: () => void) {
  runButton.value?.$el.focus()
  open.value = false
  then()
}

const run = (action: Action, fresh = false) =>
  closeAnd(() => void start(action, props.pr, { note: note.value, items: ticked.value, fresh }))

/** The count that opened the list, which gets the focus back from it. */
let listButton: HTMLElement | null = null

function openList(action: Action, event: MouseEvent) {
  listButton = event.currentTarget as HTMLElement
  picking.value = action
}

async function closeList() {
  picking.value = null
  await nextTick()
  listButton?.focus()
}

/** Escape in the list only leaves the list. */
function onEscapeKeyDown(event: KeyboardEvent) {
  if (!picking.value) return
  event.preventDefault()
  void closeList()
}
</script>

<template>
  <UPopover
    v-model:open="open"
    :content="{ align: 'end', onCloseAutoFocus: keepMovedFocus, onEscapeKeyDown }"
    :ui="{
      content: 'flex w-96 max-w-[90vw] max-h-[min(32rem,var(--reka-popover-content-available-height))] flex-col',
    }"
  >
    <UButton
      ref="runButton"
      icon="i-lucide-play"
      trailing-icon="i-lucide-chevron-down"
      variant="soft"
      color="neutral"
      label="Run"
      class="shrink-0"
    />

    <template #content>
      <ActionsItemList
        v-if="picking"
        v-model:ticked="ticked"
        :items="items"
        :action="picking"
        @back="closeList"
        @run="run(picking, true)"
      />

      <!-- Hidden rather than gone while the list shows, so the count is still there to go back to. -->
      <div v-show="!picking" class="flex min-h-0 flex-col divide-y divide-default">
        <div v-if="showsNote" class="p-2">
          <UTextarea
            v-model="note"
            :rows="1"
            autoresize
            :maxrows="6"
            placeholder="Add a note…"
            aria-label="Note"
            class="w-full"
          />
        </div>

        <div v-if="setup" class="p-1">
          <UButton
            :icon="setup.icon"
            :label="setup.label"
            variant="ghost"
            color="neutral"
            tabindex="0"
            block
            class="justify-start font-normal"
            @click="closeAnd(setup.onClick)"
          />
        </div>
        <p v-else-if="!rows.length" class="px-3.5 py-2.5 text-sm text-muted">No actions for {{ pr.repo }}</p>
        <ul v-else class="min-h-0 overflow-y-auto p-1">
          <!-- Hovering lights up the whole row, under both of its buttons. -->
          <li
            v-for="row in rows"
            :key="row.action.id"
            class="flex items-center rounded-md transition-colors"
            :class="{ 'hover:bg-elevated': !row.disabled }"
          >
            <UButton
              :icon="actionIcon(row.action)"
              :disabled="row.disabled"
              variant="ghost"
              color="neutral"
              tabindex="0"
              class="min-w-0 flex-1 font-normal hover:bg-transparent active:bg-transparent"
              @click="run(row.action)"
            >
              <span class="min-w-0 flex-1 text-left">
                <span class="block truncate" :title="row.action.name">{{ row.action.name }}</span>
                <span v-if="row.problem" class="block text-xs text-muted">{{ row.problem }}</span>
              </span>
              <span v-if="row.going" class="shrink-0 text-xs text-muted">running…</span>
            </UButton>
            <UButton
              v-if="row.takesItems"
              :label="String(ticked.length)"
              :aria-label="row.countLabel"
              :disabled="row.disabled"
              trailing-icon="i-lucide-chevron-right"
              size="xs"
              variant="soft"
              color="neutral"
              tabindex="0"
              class="mx-1 shrink-0 bg-accented/50 tabular-nums hover:bg-accented"
              @click="openList(row.action, $event)"
            />
          </li>
        </ul>

        <div v-if="actions.length" class="p-1">
          <UButton
            icon="i-lucide-settings"
            label="Manage actions…"
            variant="ghost"
            color="neutral"
            tabindex="0"
            block
            class="justify-start font-normal"
            @click="closeAnd(() => openSettings('actions'))"
          />
        </div>
      </div>
    </template>
  </UPopover>
</template>
