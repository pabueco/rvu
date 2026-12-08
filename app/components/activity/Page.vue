<script setup lang="ts">
import type { BreadcrumbItem } from '@nuxt/ui'
import { useHotkeys } from '@tanstack/vue-hotkeys'
import type { ActivityCategory, ActivityDay, ActivityEntry } from '@core/views/activity'
import { ACTIVITY_CATEGORIES } from '~/lib/badges'
import { ALL_REPOS, pickedRepo, repoPickerItems } from '~/lib/repoPicker'
import { clockTime } from '~/lib/time'
import { openExternal } from '~/platform/tauri'

// Activity: what happened on the viewer's PRs, by day, newest first, to be read rather than
// worked through. It can narrow to one PR or stack, back to the day it was opened.

const { repos, snapshots, prHeaderOf, openPr, openStack } = useWorkspace()
const {
  activityFilter,
  setActivityFilter,
  activityCategories,
  setActivityCategories,
  activitySeenAt,
  setActivityRepo,
} = usePreferences()
const { page, followed, repo, cursor, showEarlier, leaveFollow, markSeen } = useActivityPage()

const repoItems = computed(() => repoPickerItems(repos.value))
const pickRepo = (value: string) => void setActivityRepo(pickedRepo(value))

const categoryItems = Object.entries(ACTIVITY_CATEGORIES).map(([value, { icon, label }]) => ({ value, icon, label }))
const isCategory = (value: string): value is ActivityCategory => Object.hasOwn(ACTIVITY_CATEGORIES, value)
const pickCategories = (values: string[]) => void setActivityCategories(values.filter(isCategory))

/** What's followed, as the breadcrumb names it and its glyph shows it. */
const followedCrumb = computed(() => {
  const subject = followed.value
  if (!subject) return null
  if (subject.kind === 'stack') {
    return { label: subject.stack.title, glyph: { kind: 'stack', tone: subject.stack.tone } as const }
  }
  return {
    label: prHeaderOf(subject.prKey)?.title ?? subject.prKey,
    glyph: { kind: 'pr', prKey: subject.prKey } as const,
  }
})

/** At the title's size. Only the followed crumb gives way to a narrow window. */
const crumbUi = { item: 'shrink-0 last:shrink', link: 'text-xl', separatorIcon: 'size-5' }
const timelineUi = { wrapper: 'min-w-0 pb-5' }

// UBreadcrumb renders a crumb with only an onClick as a span, which a keyboard can't reach,
// so "Activity" gets a link inside.
const crumbs = computed<BreadcrumbItem[]>(() =>
  followedCrumb.value
    ? [
        { label: 'Activity', slot: 'activity' },
        { label: followedCrumb.value.label, slot: 'followed' },
      ]
    : [],
)

/** Where what's followed has its own page. A PR that isn't open has none here, so it's GitHub's. */
const openButton = computed(() => {
  const subject = followed.value
  if (!subject) return null
  if (subject.kind === 'stack') {
    return { label: 'Open in stack view', icon: 'i-lucide-layers', open: () => openStack(subject.stack.prKeys[0]!) }
  }

  const pr = snapshots.value.get(subject.prKey)?.pr
  if (pr && pr.status !== 'open') {
    return { label: 'Open on GitHub', icon: 'i-lucide-external-link', open: () => void openExternal(pr.url) }
  }
  return { label: 'Open in PR view', icon: 'i-lucide-git-pull-request', open: () => openPr(subject.prKey) }
})

/** Following one PR, its lines read under each day, like its thread, rather than as entries on a rail. */
const flat = computed(() => followed.value?.kind === 'pr')

/** In blue, as the unread dots, since it marks what's new to the viewer. */
const seenSeparator = computed(() => ({
  label: activitySeenAt.value ? `You were here · ${clockTime(activitySeenAt.value)}` : '',
  color: 'primary' as const,
  ui: { label: 'text-xs text-primary' },
}))

/**
 * A day's entries on its rail. "You were here" ends the newest entry from before that time, so the
 * rail runs on through it, as in one story. When that's the day's first, it sits under the heading.
 */
const timelineItems = (day: ActivityDay) =>
  day.entries.map((entry, index) => ({ entry, value: entry.key, seenAfter: index === (day.seenBefore ?? 0) - 1 }))

/**
 * Following one PR, a day's lines read oldest first, like its thread, without a rail. Each line is
 * its own entry, newest first, so "You were here" goes after the newest one from before it.
 */
function flatLines(day: ActivityDay) {
  const lastSeen = day.seenBefore === null ? -1 : day.entries.length - day.seenBefore - 1
  return [...day.entries].reverse().flatMap((entry, index) =>
    entry.lines.map((line, lineIndex) => ({
      line,
      seenAfter: index === lastSeen && lineIndex === entry.lines.length - 1,
    })),
  )
}

const glyphOf = ({ subject }: ActivityEntry) =>
  subject.kind === 'stack'
    ? ({ kind: 'stack', tone: subject.stack.tone } as const)
    : ({ kind: 'pr', prKey: subject.prKey } as const)

const showEarlierLabel = computed(() => (page.value.earlier ? `Show ${page.value.earlier.name}` : null))

const endText = computed(() => {
  switch (page.value.end) {
    case 'twoWeeks':
      return 'That’s two weeks. Older activity is on each PR.'
    case 'prStart':
      return 'The PR started here.'
    case null:
      return null
  }
})

// "You were here" moves up to now when the viewer leaves, so it stays put while they read.
const windowFocused = useWindowFocus()
watch(windowFocused, focused => {
  if (!focused) markSeen()
})
onBeforeUnmount(markSeen)

// Escape leaves following, unless something else, such as an open menu, used it.
useHotkeys([
  {
    hotkey: 'Escape',
    callback: () => {
      if (followed.value) leaveFollow()
    },
    options: { ignoreInputs: true, ignoreDefaultPrevented: true, preventDefault: false, stopPropagation: false },
  },
])
</script>

<template>
  <section class="min-h-0 flex-1 overflow-y-auto px-5 py-4" aria-label="Activity">
    <header class="mb-2 flex items-center gap-2 pb-1">
      <template v-if="followedCrumb">
        <UBreadcrumb :items="crumbs" color="neutral" class="min-w-0" :ui="crumbUi">
          <template #activity="{ item }: { item: BreadcrumbItem }">
            <ULink
              raw
              class="cursor-pointer rounded-md hover:text-default focus-visible:outline-2 focus-visible:outline-primary/50"
              @click="leaveFollow"
            >
              {{ item.label }}
            </ULink>
          </template>
          <template #followed-leading>
            <StatusGlyph :subject="followedCrumb.glyph" />
          </template>
        </UBreadcrumb>
        <span class="flex-1" />
      </template>

      <template v-else>
        <h2 class="mr-4 text-xl font-semibold text-highlighted">Activity</h2>
        <USelect
          v-if="repos.length > 1"
          :model-value="repo ?? ALL_REPOS"
          :items="repoItems"
          variant="ghost"
          :ui="{ base: 'text-muted', content: 'min-w-fit' }"
          aria-label="Repo"
          @update:model-value="pickRepo($event as string)"
        />
        <div class="grid flex-1 place-items-center">
          <RoleFilter
            :model-value="activityFilter"
            :counts="page.roleCounts"
            keyed
            @update:model-value="setActivityFilter"
          />
        </div>
      </template>

      <ActivityPeopleSelect />
      <USelectMenu
        :model-value="activityCategories"
        :items="categoryItems"
        value-key="value"
        multiple
        :search-input="false"
        placeholder="Everything"
        icon="i-lucide-list-filter"
        variant="ghost"
        :ui="{ base: 'text-muted', placeholder: 'text-muted', content: 'min-w-60' }"
        aria-label="What"
        @update:model-value="pickCategories"
      />

      <UButton
        v-if="openButton"
        :label="openButton.label"
        :icon="openButton.icon"
        variant="soft"
        color="neutral"
        class="ms-2"
        @click="openButton.open"
      />
    </header>

    <div class="mx-auto max-w-[780px]">
      <section v-for="day in page.days" :key="day.date" :aria-label="day.name">
        <div class="flex items-baseline gap-2 pt-5 pb-3">
          <h3 class="font-semibold text-highlighted">{{ day.name }}</h3>
          <span class="text-xs text-muted">{{ day.label }}</span>
          <USeparator class="flex-1 self-center" :ui="{ border: 'border-accented' }" />
        </div>

        <p v-if="!day.entries.length" class="pb-2 text-sm text-muted">Nothing yet today.</p>

        <div v-if="flat" class="space-y-2">
          <template v-for="{ line, seenAfter } in flatLines(day)" :key="line.key">
            <ActivityLine :line="line" />
            <USeparator v-if="seenAfter" v-bind="seenSeparator" class="py-3" />
          </template>
        </div>

        <template v-else>
          <USeparator v-if="day.seenBefore === 0" v-bind="seenSeparator" class="pb-3" />
          <UTimeline :items="timelineItems(day)" size="xs" :ui="timelineUi">
            <template #indicator="{ item }">
              <StatusGlyph :subject="glyphOf(item.entry)" />
            </template>
            <template #wrapper="{ item }">
              <ActivityEntry :entry="item.entry" :highlighted="item.entry.key === cursor" />
              <USeparator v-if="item.seenAfter" v-bind="seenSeparator" class="pt-5" />
            </template>
          </UTimeline>
        </template>
      </section>

      <div class="pt-4 pb-6">
        <UButton
          v-if="showEarlierLabel"
          :label="showEarlierLabel"
          variant="link"
          color="neutral"
          class="px-0"
          @click="showEarlier"
        />
        <p v-else-if="endText" class="text-sm text-dimmed">{{ endText }}</p>
      </div>
    </div>
  </section>
</template>
