<script setup lang="ts">
import {
  buildThreadTimeline,
  inlineCommentsLabel,
  pushLabel,
} from "@core/domain/threadTimeline";
import { shortAgo } from "@core/domain/preview";
import { lineSpan } from "@core/domain/codeLocation";
import { canReplyIn } from "@core/domain/types";

const {
  selectedThread,
  selection,
  snapshots,
  currentPr,
  prLoad,
  openedAt,
  policy,
  replyPlacement,
  viewer,
} = useWorkspace();
const commands = usePrCommands();

const PANE_PADDING = 16;
const RESIZE_HANDLE =
  "before:transition-colors hover:before:bg-primary/40 active:before:bg-primary/60";

// The description can't be answered or marked done, so it has no reply box at all.
const hasReplyBox = computed(
  () => selectedThread.value?.thread.kind !== "description",
);

// With nothing to write, there'd be only a few buttons next to the thread.
const replyOnSide = computed(
  () =>
    replyPlacement.value === "right" &&
    selectedThread.value !== null &&
    canReplyIn(selectedThread.value.thread),
);

const {
  el: replyPane,
  size: replyWidth,
  onMouseDown,
  onTouchStart,
  onDoubleClick,
} = useResizable("codecomms-reply", {
  side: "right",
  unit: "px",
  storage: "local",
  defaultSize: 420,
  minSize: 320,
  maxSize: 900,
});

const now = ref(Date.now());
let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now();
  }, 60_000);
});
onUnmounted(() => clearInterval(timer));

const snapshot = computed(() =>
  selectedThread.value
    ? (snapshots.value.get(selectedThread.value.pr.key) ?? null)
    : null,
);

const timeline = computed(() => {
  const view = selectedThread.value;
  if (!view || !snapshot.value) return [];
  if (view.thread.kind === "description") {
    const main = snapshot.value.threads.find((t) => t.kind === "main");
    return main
      ? buildThreadTimeline(snapshot.value, main, policy.value).filter(
          (i) => i.kind === "message" && i.event.kind === "description",
        )
      : [];
  }
  return buildThreadTimeline(snapshot.value, view.thread, policy.value);
});

/** What a thread that isn't on a file is about. */
const subject = computed(() => {
  const kind = selectedThread.value?.thread.kind;
  if (kind === "main") return "Main conversation";
  if (kind === "review_summary") return "Review";
  if (kind === "description") return "Description";
  return "";
});

const lines = computed(() =>
  lineSpan(selectedThread.value?.thread.lineRange ?? null),
);

const menu = [
  [
    {
      label: "Copy path",
      icon: "i-lucide-copy",
      onSelect: commands.copyPlainPath,
    },
    {
      label: "Copy link to thread",
      icon: "i-lucide-link",
      onSelect: commands.copyThreadLink,
    },
  ],
];

const scroller = ref<HTMLElement | null>(null);
/**
 * Images load late and push the message down, and a draft's editor grows and shrinks
 * the pane, so this stays on the message until the viewer takes over.
 */
let following = false;
/** Where the thread was opened, or the viewer's reply once it shows up. Null is the top. */
let followedId: string | null = null;

function messageElement(id: string | null) {
  return id
    ? (scroller.value?.querySelector(`[data-message-id="${CSS.escape(id)}"]`) ??
        null)
    : null;
}

function scrollToFollowed() {
  const pane = scroller.value;
  if (!pane) return;
  const target = messageElement(followedId);
  // Not `scrollIntoView`, which can also move the page behind the pane.
  pane.scrollTop = target
    ? pane.scrollTop +
      target.getBoundingClientRect().top -
      pane.getBoundingClientRect().top -
      PANE_PADDING
    : 0;
}

function follow(messageId: string | null) {
  followedId = messageId;
  following = true;
  scrollToFollowed();
}

/** Removing the class first, with a layout between, restarts it on a thread opened again. */
function highlightOpened() {
  scroller.value
    ?.querySelector(".message-highlight")
    ?.classList.remove("message-highlight");
  const target = messageElement(openedAt.value.messageId);
  if (!target) return;
  void target.getBoundingClientRect();
  target.classList.add("message-highlight");
  target.addEventListener(
    "animationend",
    () => target.classList.remove("message-highlight"),
    { once: true },
  );
}

watch(
  openedAt,
  ({ messageId }) => {
    follow(messageId);
    highlightOpened();
  },
  { flush: "post", immediate: true },
);

const ownMessageIds = computed(() => {
  const login = viewer.value?.login;
  if (!login) return [];
  return timeline.value.flatMap((item) =>
    item.kind === "message" && item.event.actor?.login === login
      ? [item.event.id]
      : [],
  );
});

// A reply lands after the refresh that follows sending it. Messages arriving in an
// empty timeline are a thread loading, not new.
const threadState = computed(() => ({
  key: selectedThread.value?.thread.key,
  loaded: timeline.value.length > 0,
}));
watch(
  [threadState, ownMessageIds],
  ([thread, ids], [previousThread, previousIds]) => {
    if (thread.key !== previousThread.key || !previousThread.loaded) return;
    const added = ids.find((id) => !previousIds.includes(id));
    if (added) follow(added);
  },
  { flush: "post" },
);

const paneSize = new ResizeObserver(() => following && scrollToFollowed());
watch(scroller, (pane, previous) => {
  if (previous) paneSize.unobserve(previous);
  if (pane) paneSize.observe(pane);
});
onUnmounted(() => paneSize.disconnect());

const emptyMessage = computed(() => {
  const pr = currentPr.value;
  if (pr?.status === "closed")
    return pr.merged ? "This PR was merged." : "This PR was closed.";
  if (
    selection.value.kind === "pr" &&
    prLoad.value[selection.value.prKey] === "loading"
  )
    return "Loading…";
  return "Select a thread.";
});
</script>

<template>
  <section
    class="h-full min-h-0 flex flex-col min-w-0"
    aria-label="Thread detail"
  >
    <DetailPrHeader v-if="selection.kind === 'folder' && selectedThread" />

    <div
      v-if="!selectedThread"
      class="flex-1 flex items-center justify-center text-sm text-muted"
    >
      {{ emptyMessage }}
    </div>

    <template v-else>
      <div class="flex items-center gap-2 px-4 py-1.5 border-b border-default">
        <AppTooltip
          v-if="selectedThread.thread.kind !== 'description'"
          :text="selectedThread.reason"
        >
          <StateBadge :state="selectedThread.state" class="shrink-0" />
        </AppTooltip>
        <div class="flex-1 min-w-0 flex">
          <CodePath
            v-if="selectedThread.thread.path"
            :path="selectedThread.thread.path"
            :lines="lines"
            @copy="commands.copyPath"
          />
          <p v-else class="truncate text-xs font-medium text-toned">
            {{ subject }}
          </p>
        </div>
        <AppTooltip
          v-if="commands.canOpenInEditor.value"
          shortcut="openInEditor"
          text="Open in editor"
        >
          <UButton
            icon="i-lucide-code"
            variant="ghost"
            color="neutral"
            label="Open in editor"
            class="shrink-0"
            @click="commands.openInEditor"
          />
        </AppTooltip>
        <AppTooltip
          shortcut="openThread"
          :text="`Open this thread on ${commands.hostName.value}`"
        >
          <UButton
            icon="i-lucide-external-link"
            variant="ghost"
            color="neutral"
            label="Open thread"
            class="shrink-0"
            @click="commands.openThread"
          />
        </AppTooltip>
        <UDropdownMenu
          v-if="selectedThread.thread.path"
          :items="menu"
          :content="{ align: 'end' }"
        >
          <AppTooltip text="More">
            <UButton
              icon="i-lucide-ellipsis"
              variant="ghost"
              color="neutral"
              aria-label="More"
              class="shrink-0"
            />
          </AppTooltip>
        </UDropdownMenu>
      </div>

      <!-- Only the classes change between placements, so the editor isn't rebuilt and keeps its state. -->
      <div
        class="flex-1 min-h-0 flex"
        :class="replyOnSide ? 'flex-row' : 'flex-col'"
      >
        <div
          ref="scroller"
          tabindex="-1"
          data-arrow-scroll
          class="flex-1 min-w-0 min-h-0 overflow-y-auto p-4 pb-16 space-y-4 outline-none"
          @load.capture="following && scrollToFollowed()"
          @wheel.passive="following = false"
          @pointerdown="following = false"
        >
          <div v-if="selectedThread.thread.diffHunk" class="space-y-2">
            <CodeNote
              v-if="selectedThread.thread.isOutdated"
              icon="i-lucide-history"
              tone="warning"
            >
              Outdated: the code here has changed since this comment.
            </CodeNote>
            <DetailDiffHunk
              :hunk="selectedThread.thread.diffHunk"
              :path="selectedThread.thread.path"
              :range="selectedThread.thread.lineRange"
            />
          </div>

          <!-- The description on its own keeps its headings at full size, as on GitHub. -->
          <div
            v-if="timeline.length"
            class="thread-timeline"
            :class="{
              'thread-markdown': selectedThread.thread.kind !== 'description',
            }"
          >
            <template v-for="item in timeline" :key="item.key">
              <DetailMessageItem
                v-if="item.kind === 'message'"
                :data-message-id="item.event.id"
                :event="item.event"
                :view="selectedThread"
                :counted="item.counted"
                :now="now"
                :clamped="
                  selectedThread.thread.kind === 'main' &&
                  item.event.kind === 'description'
                "
              />
              <div
                v-else
                data-event
                class="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-2.5 text-xs text-muted"
                role="note"
              >
                <span class="flex h-4 justify-center bg-default">
                  <UIcon
                    :name="
                      item.kind === 'inline'
                        ? 'i-lucide-message-square'
                        : 'i-lucide-git-commit-horizontal'
                    "
                    class="size-3.5 self-center"
                  />
                </span>
                <span
                  v-if="item.kind === 'inline'"
                  :title="new Date(item.at).toLocaleString()"
                >
                  <span class="font-medium text-toned">{{
                    item.actor ?? "ghost"
                  }}</span>
                  left {{ inlineCommentsLabel(item.count) }} ·
                  {{ shortAgo(item.at, now) }}
                </span>
                <span
                  v-else
                  :title="
                    item.approx
                      ? 'Time is the commit date, not when it was pushed'
                      : new Date(item.at).toLocaleString()
                  "
                >
                  <span v-if="item.actor" class="font-medium text-toned">{{
                    item.actor
                  }}</span>
                  {{ pushLabel(item) }} · {{ item.approx ? "~" : ""
                  }}{{ shortAgo(item.at, now) }}
                </span>
              </div>
            </template>
          </div>
          <p v-else class="text-sm text-muted">
            {{
              selectedThread.thread.kind === "main"
                ? "No description or comments yet."
                : "No messages yet."
            }}
          </p>
        </div>

        <UDashboardResizeHandle
          v-if="replyOnSide"
          :class="RESIZE_HANDLE"
          @mousedown="onMouseDown"
          @touchstart="onTouchStart"
          @dblclick="onDoubleClick"
        />
        <div
          v-if="hasReplyBox"
          ref="replyPane"
          class="min-w-0 shrink-0"
          :class="{ 'w-(--width) max-w-[calc(100%-280px)]': replyOnSide }"
          :style="replyOnSide ? { '--width': `${replyWidth}px` } : undefined"
        >
          <DetailReplyBox
            :key="selectedThread.thread.key"
            :view="selectedThread"
            :side="replyOnSide"
          />
        </div>
      </div>
    </template>
  </section>
</template>
