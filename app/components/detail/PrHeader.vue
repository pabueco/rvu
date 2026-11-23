<script setup lang="ts">
import { shortAgo } from "@core/domain/preview";
import { PR_STATE_LABELS, prState } from "@core/domain/prStatus";
import { PR_STATE_BADGES } from "~/prStateBadges";
import { shortcutKeys, type ShortcutId } from "~/shortcuts";

const {
  currentPr,
  currentStack,
  selection,
  snapshots,
  titleParser,
  prTab,
  threads,
} = useWorkspace();
const commands = usePrCommands();
const files = usePrFiles();

const now = ref(Date.now());
let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now();
  }, 60_000);
});
onUnmounted(() => clearInterval(timer));

const parsed = computed(() =>
  currentPr.value ? titleParser.value(currentPr.value.title) : null,
);

/** What the PR is about leads; where it lives follows. */
const kind = computed(() =>
  [parsed.value?.type, parsed.value?.scope].filter(Boolean).join(" · "),
);

const state = computed(() =>
  currentPr.value ? prState(currentPr.value) : null,
);

const snapshot = computed(() =>
  currentPr.value ? (snapshots.value.get(currentPr.value.key) ?? null) : null,
);

const checks = computed(() => currentPr.value?.signals?.checks ?? null);
const conflicting = computed(
  () => currentPr.value?.signals?.mergeable === "conflicting",
);

const updatedAt = computed(() => currentPr.value?.updatedAt ?? null);
const updatedAgo = computed(() => {
  const ago = updatedAt.value ? shortAgo(updatedAt.value, now.value) : "";
  return ago === "now" ? "updated just now" : `updated ${ago} ago`;
});

const menuItem = (
  shortcut: ShortcutId,
  label: string,
  icon: string,
  onSelect: () => void | Promise<void>,
) => ({ label, icon, shortcut, onSelect: () => void onSelect() });

const branchMenu = computed(() => [
  [
    menuItem(
      "copyBranch",
      "Copy branch name",
      "i-lucide-git-branch",
      commands.copyBranch,
    ),
    menuItem(
      "copyCheckout",
      "Copy checkout command",
      "i-lucide-terminal",
      commands.copyCheckout,
    ),
  ],
]);

const inFolder = computed(() => selection.value.kind === "folder");

const tabs = computed(() => {
  const pr = currentPr.value;
  const { seen, total } = files.progress.value;
  const changedFiles = pr?.stats?.changedFiles;
  // Until the files are in, how many were seen isn't known, but the total already is.
  const filesCount = total
    ? `${seen}/${total}`
    : changedFiles
      ? `?/${changedFiles}`
      : undefined;
  const threadCount = threads.value.filter(
    (view) => view.pr.key === pr?.key && view.thread.kind !== "description",
  ).length;
  return [
    {
      value: "conversation",
      label: "Conversation",
      shortcut: "goConversation" as const,
      count: threadCount,
    },
    {
      value: "files",
      label: "Files",
      shortcut: "goFiles" as const,
      count: filesCount,
    },
    // Only a PR in a stack has one.
    ...(currentStack.value
      ? [
          {
            value: "stack",
            label: "Stack",
            shortcut: "goStack" as const,
            count: currentStack.value.members.length,
          },
        ]
      : []),
  ];
});

function showTab(value: string | number) {
  if (value === "conversation" || value === "files" || value === "stack")
    prTab.value = value;
}

const actionsMenu = computed(() => {
  const onGraphite = commands.provider.value === "graphite";
  return [
    ...(inFolder.value
      ? [
          [
            menuItem(
              "goPrView",
              "Open in PR view",
              "i-lucide-git-pull-request",
              commands.openPrView,
            ),
          ],
        ]
      : []),
    [
      menuItem(
        "openPr",
        `Open on ${commands.hostName.value}`,
        "i-lucide-external-link",
        commands.openPr,
      ),
      ...(onGraphite
        ? [
            menuItem(
              "openOnGitHub",
              "Open on GitHub",
              "i-lucide-github",
              commands.openOnGitHub,
            ),
          ]
        : []),
    ],
    [
      menuItem(
        "copyPrLink",
        "Copy link to PR",
        "i-lucide-link",
        commands.copyPrLink,
      ),
      ...(onGraphite
        ? [
            menuItem(
              "copyGitHubLink",
              "Copy link to GitHub",
              "i-lucide-github",
              commands.copyGitHubLink,
            ),
          ]
        : []),
      menuItem(
        "copyTitle",
        "Copy title",
        "i-lucide-text-cursor",
        commands.copyTitle,
      ),
      menuItem(
        "copyBranch",
        "Copy branch name",
        "i-lucide-git-branch",
        commands.copyBranch,
      ),
      menuItem(
        "copyCheckout",
        "Copy checkout command",
        "i-lucide-terminal",
        commands.copyCheckout,
      ),
    ],
    [menuItem("refreshPr", "Refresh", "i-lucide-refresh-cw", commands.refresh)],
  ];
});
</script>

<template>
  <header
    v-if="currentPr && state"
    class="px-4 pt-2.5 border-b border-default"
    :class="inFolder ? 'pb-2.5' : 'pb-0'"
    aria-label="Pull request"
  >
    <div class="flex items-center gap-3">
      <!-- One line: what doesn't fit wraps out of sight, last items first. -->
      <p
        class="flex h-4 min-w-0 flex-1 flex-wrap overflow-hidden text-xs leading-4 whitespace-nowrap text-muted *:min-w-0 *:truncate *:select-text *:not-first:before:mx-1.5 *:not-first:before:text-dimmed *:not-first:before:content-['·']"
      >
        <span v-if="kind" class="text-toned" :title="kind">{{ kind }}</span>
        <span>{{ currentPr.repo }} #{{ currentPr.number }}</span>
        <span v-if="currentPr.author">@{{ currentPr.author.login }}</span>
        <PrStats :stats="currentPr.stats" />
        <span v-if="updatedAt" :title="new Date(updatedAt).toLocaleString()">{{
          updatedAgo
        }}</span>
      </p>
      <div class="flex shrink-0 items-center gap-1.5">
        <!-- A folder shows one thread, so working on the PR happens in PR view, which this leads to. -->
        <AppTooltip v-if="inFolder" shortcut="goPrView" text="Open in PR view">
          <UButton
            icon="i-lucide-git-pull-request"
            label="Open in PR view"
            variant="soft"
            color="neutral"
            @click="commands.openPrView"
          />
        </AppTooltip>
        <template v-else>
          <ActionsActionMenu :pr="currentPr" />
          <DetailReviewButton v-if="commands.canReview.value" />
        </template>
        <AppTooltip
          shortcut="openPr"
          :text="`Open PR on ${commands.hostName.value}`"
        >
          <UButton
            icon="i-lucide-external-link"
            color="neutral"
            :label="commands.hostName.value"
            @click="commands.openPr"
          />
        </AppTooltip>
        <UDropdownMenu :items="actionsMenu" :content="{ align: 'end' }">
          <AppTooltip text="More">
            <UButton
              icon="i-lucide-ellipsis"
              variant="ghost"
              color="neutral"
              aria-label="More"
            />
          </AppTooltip>
          <template #item-trailing="{ item: entry }">
            <ShortcutKeys
              v-if="entry.shortcut"
              :keys="shortcutKeys(entry.shortcut)"
              class="ms-4"
            />
          </template>
        </UDropdownMenu>
      </div>
    </div>

    <h2
      class="mt-1 text-2xl font-semibold leading-snug text-highlighted break-words select-text"
      :class="{ 'first-letter:uppercase': parsed?.type }"
    >
      <button
        v-if="inFolder"
        type="button"
        class="cursor-pointer text-start hover:underline"
        :class="{ 'first-letter:uppercase': parsed?.type }"
        @click="commands.openPrView"
      >
        {{ parsed?.description }}
      </button>
      <template v-else>{{ parsed?.description }}</template>
    </h2>

    <div class="mt-3.5 flex items-center gap-1.5 text-xs">
      <!-- Only the author changes the state here, and nobody changes a merged PR's. -->
      <UBadge
        v-if="state === 'merged' || !commands.isMine.value"
        size="md"
        variant="soft"
        :icon="PR_STATE_BADGES[state].icon"
        :color="PR_STATE_BADGES[state].color"
        :label="PR_STATE_LABELS[state]"
        class="shrink-0"
      />
      <template v-else>
        <DetailPrStateButton :state="state" />
        <ReviewerSelect
          v-if="state !== 'closed'"
          size="sm"
          :repo="currentPr.repo"
          :chosen="commands.requestedReviewers.value"
          :exclude="currentPr.author ? [currentPr.author.login] : []"
          @apply="commands.setReviewers"
        />
      </template>
      <DetailReviewersBadge v-if="snapshot" :snapshot="snapshot" :now="now" />
      <DetailChecksBadge v-if="checks" :checks="checks" />
      <UBadge
        v-if="conflicting"
        size="md"
        variant="soft"
        color="error"
        icon="i-lucide-git-merge-conflict"
        label="Conflicts"
        class="shrink-0"
      />

      <span
        class="mx-1.5 h-3.5 shrink-0 border-l border-default"
        aria-hidden="true"
      />

      <!-- The head branch is the one people copy, so the base gives up its room first. -->
      <span class="flex min-w-0 flex-1 items-center gap-1 font-mono text-muted">
        <UDropdownMenu
          :items="branchMenu"
          :content="{ align: 'start' }"
          :ui="{ content: 'max-w-80' }"
        >
          <UButton
            icon="i-lucide-git-branch"
            trailing-icon="i-lucide-chevron-down"
            size="sm"
            variant="ghost"
            color="neutral"
            :label="currentPr.headRef"
            :title="currentPr.headRef"
            class="-ms-1.5 min-w-0 font-mono font-normal text-toned"
            :ui="{ label: 'truncate', trailingIcon: 'text-dimmed' }"
          />
          <template #content-top>
            <p
              class="px-2.5 py-2 border-b border-default font-mono text-xs text-muted break-words select-text"
            >
              {{ currentPr.headRef }}
            </p>
          </template>
          <template #item-trailing="{ item: entry }">
            <ShortcutKeys
              v-if="entry.shortcut"
              :keys="shortcutKeys(entry.shortcut)"
              class="ms-4"
            />
          </template>
        </UDropdownMenu>
        <UIcon
          name="i-lucide-arrow-right"
          class="size-3 shrink-0 text-dimmed"
          aria-label="into"
        />
        <!-- Keeps four characters, all of `main`, so a short base leaves no gap before what follows. -->
        <span
          class="min-w-[4ch] shrink-[100] truncate select-text"
          :title="currentPr.baseRef"
          >{{ currentPr.baseRef }}</span
        >
        <!-- Right after the base, which gives up its room first, so where it's checked out stays in sight. -->
        <template v-if="commands.worktree.value">
          <span
            class="mx-1.5 h-3.5 shrink-0 border-l border-default"
            aria-hidden="true"
          />
          <DetailWorktreeBadge />
        </template>
      </span>
    </div>

    <!-- Tabs only in PR view: a smart folder lists threads, so it's always the conversation there. -->
    <!-- On the header's bottom edge, so the selected tab's line sits on its border. -->
    <UTabs
      v-if="!inFolder"
      :model-value="prTab"
      :items="tabs"
      :content="false"
      variant="link"
      color="neutral"
      class="mt-5 -ms-2"
      :ui="{
        root: 'items-start',
        list: 'w-auto border-b-0 p-0',
        trigger: 'px-2 pt-1 pb-2',
      }"
      aria-label="What to show of the PR"
      @update:model-value="showTab"
    >
      <template #default="{ item }">
        <AppTooltip :shortcut="item.shortcut">
          <span>{{ item.label }}</span>
        </AppTooltip>
      </template>
      <template #trailing="{ item }">
        <span v-if="item.count" class="font-normal text-dimmed tabular-nums">{{
          item.count
        }}</span>
      </template>
    </UTabs>
  </header>
</template>
