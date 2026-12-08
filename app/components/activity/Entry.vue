<script setup lang="ts">
import { plural } from '@core/domain/words'
import type { ActivityEntry } from '@core/views/activity'

// A run of activity on one PR or stack: its title, which opens it, and its lines, oldest
// first. Hovering it offers to show only this PR or stack.
const props = defineProps<{ entry: ActivityEntry; highlighted: boolean }>()

const { snapshots, prHeaderOf, openPr, openStack } = useWorkspace()
const { followed, openEntry, follow } = useActivityPage()

/** A PR's title and where it is: "acme/web · #42". The repo goes while following, as it's in the page's title. */
function prTitle(prKey: string) {
  const header = prHeaderOf(prKey)
  const repo = snapshots.value.get(prKey)?.pr.repo
  const number = header ? `#${header.number}` : ''
  return { title: header?.title ?? prKey, where: followed.value || !repo ? number : `${repo} · ${number}` }
}

const title = computed(() => {
  const { subject } = props.entry
  if (subject.kind === 'pr') return { kind: 'pr', ...prTitle(subject.prKey) } as const

  const { stack, prKeys } = subject
  // Following a stack, its name is in the page's title. Only a push to several of its PRs is
  // named by the stack then, and the line shows their places.
  if (followed.value) {
    const which = prKeys.length === stack.prKeys.length ? `All ${prKeys.length} PRs` : plural(prKeys.length, 'PR')
    return { kind: 'plain', title: which, where: '' } as const
  }

  if (prKeys.length === 1) {
    return { kind: 'stackPr', stack: stack.title, prKey: prKeys[0]!, ...prTitle(prKeys[0]!) } as const
  }
  const repo = snapshots.value.get(stack.prKeys[0]!)?.pr.repo ?? ''
  return { kind: 'stack', title: stack.title, where: `${repo} · ${plural(prKeys.length, 'PR')}` } as const
})

const followLabel = computed(() =>
  props.entry.subject.kind === 'stack' ? 'Show only this stack' : 'Show only this PR',
)
/** Shown on hover, and while J and K have the entry highlighted. */
const followClass = computed(() =>
  props.highlighted ? '' : 'opacity-0 group-hover/entry:opacity-100 focus-visible:opacity-100',
)
/** What's followed already can't be narrowed to. */
const canFollow = computed(() => !(followed.value && props.entry.subject.kind === 'stack'))

const root = ref<HTMLElement | null>(null)
useScrollIntoView(root, () => props.highlighted)
</script>

<template>
  <div ref="root" class="group/entry min-w-0">
    <div class="-mx-2 flex min-h-7 items-center gap-2 rounded-md px-2" :class="{ 'list-item-selected': highlighted }">
      <span class="flex min-w-0 items-baseline gap-2">
        <span class="flex min-w-0 items-baseline font-medium text-highlighted">
          <template v-if="title.kind === 'stackPr'">
            <button type="button" class="title-link shrink-0 text-toned" @click="openStack(title.prKey)">
              {{ title.stack }}
            </button>
            <span class="mx-1.5 font-normal text-dimmed">/</span>
            <!-- A stack holds open PRs only, so its PR opens in PR view. -->
            <button type="button" class="title-link truncate" @click="openPr(title.prKey)">{{ title.title }}</button>
          </template>
          <span v-else-if="title.kind === 'plain'" class="truncate">{{ title.title }}</span>
          <button v-else type="button" class="title-link truncate" @click="openEntry(entry)">{{ title.title }}</button>
        </span>
        <span class="shrink-0 text-xs text-dimmed">{{ title.where }}</span>
      </span>

      <AppTooltip v-if="canFollow" :text="followLabel">
        <UButton
          icon="i-lucide-history"
          :aria-label="followLabel"
          variant="ghost"
          color="neutral"
          class="-my-1 ms-auto shrink-0"
          :class="followClass"
          @click="follow(entry)"
        />
      </AppTooltip>
    </div>

    <ActivityLine v-for="line in entry.lines" :key="line.key" :line="line" class="mt-1" />
  </div>
</template>

<style scoped>
.title-link {
  min-width: 0;
  cursor: pointer;
  border-radius: var(--radius-sm);
  text-align: left;
  text-decoration-color: var(--ui-text-dimmed);
  text-underline-offset: 3px;
}
.title-link:hover {
  text-decoration-line: underline;
}
.title-link:focus-visible {
  outline: 2px solid color-mix(in oklab, var(--ui-primary) 50%, transparent);
}
</style>
