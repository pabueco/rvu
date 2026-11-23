<script setup lang="ts">
import { filePatch, isGenerated } from "@core/domain/prFiles";
import { dirOf, nameOf } from "@core/views/fileTree";
import { shortcutKeys } from "~/shortcuts";

const files = usePrFiles();
const commands = usePrCommands();
const toast = useToast();

const file = computed(() => files.selectedFile.value);
const seen = computed(() => (file.value ? files.seenOf(file.value) : null));
const patch = computed(() => file.value && filePatch(file.value));
/** One function per file, so the diff isn't set up again whenever this renders. */
const loadContents = computed(() => {
  const shownFile = file.value;
  return shownFile ? () => files.loadContents(shownFile) : undefined;
});
const differs = computed(() =>
  Boolean(file.value && files.differing.value.has(file.value.path)),
);

/** Says whose version was seen, when that's GitHub's and this one is the local one. */
const changedNote = computed(() => {
  const viewedOnGitHub =
    file.value && files.state.value?.viewed[file.value.path] === "viewed";
  return files.source.value === "local" && differs.value && viewedOnGitHub
    ? "Changed since you saw it: you marked GitHub’s version seen, and yours differs."
    : "Changed since you saw it.";
});

/** What the lines of the difference mean, which a file only one side has says more plainly. */
const differenceNote = computed(() => {
  if (file.value?.status === "added")
    return "This file exists only on your machine.";
  if (file.value?.status === "removed")
    return "Your local branch doesn’t have this file. GitHub’s version does.";
  return "How your local version differs from GitHub’s: + only yours, − only on GitHub.";
});

/** Generated files the viewer asked to see anyway, for as long as the app runs. */
const shownGenerated = ref(new Set<string>());
const folded = computed(() =>
  Boolean(
    file.value &&
    isGenerated(file.value.path) &&
    !shownGenerated.value.has(file.value.path),
  ),
);

const scroller = ref<HTMLElement | null>(null);
watch(
  () => file.value?.path,
  () => scroller.value?.scrollTo({ top: 0 }),
);

const emptyMessage = computed(() => {
  const loaded = files.sourceFiles.value;
  if (loaded.status === "loading") return "Loading…";
  return loaded.status === "failed" ? "" : "Select a file.";
});

/** Why there are no lines to show, or null when there are. */
const noLines = computed(() => {
  if (!file.value || file.value.patch) return null;
  if (file.value.status === "renamed")
    return `Renamed from ${file.value.previousPath}, with no changes.`;
  return "No diff to show. It’s a binary file, or too large.";
});

const menu = computed(() => [
  [
    {
      label: "Open on GitHub",
      icon: "i-lucide-github",
      onSelect: commands.openFileOnGitHub,
    },
    { label: "Copy path", icon: "i-lucide-copy", onSelect: commands.copyPath },
  ],
]);

async function toggleSeen() {
  if (!file.value) return;
  try {
    await files.toggleSeen(file.value, { advance: true });
  } catch (e) {
    toast.add({
      title: e instanceof Error ? e.message : String(e),
      color: "error",
    });
  }
}
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="File diff">
    <div
      v-if="!file"
      class="flex-1 flex items-center justify-center text-sm text-muted"
    >
      {{ emptyMessage }}
    </div>

    <template v-else>
      <div class="flex items-center gap-2 px-4 py-1.5 border-b border-default">
        <FilesFileIcon :status="file.status" />
        <div class="flex-1 min-w-0 flex">
          <AppTooltip text="Copy path" side="top">
            <!-- The folder gives way first, so the file's name stays readable. -->
            <button
              type="button"
              class="min-w-0 flex -mx-1.5 px-1.5 py-0.5 rounded-md font-mono text-sm text-muted hover:bg-elevated cursor-pointer"
              @click="commands.copyPath"
            >
              <span v-if="dirOf(file.path)" class="truncate"
                >{{ dirOf(file.path) }}/</span
              ><span class="shrink-0 text-highlighted">{{
                nameOf(file.path)
              }}</span>
            </button>
          </AppTooltip>
        </div>
        <PrStats
          :stats="{
            additions: file.additions,
            deletions: file.deletions,
            changedFiles: 1,
          }"
          hide-files
          class="shrink-0 text-xs"
        />
        <AppTooltip
          v-if="seen"
          :text="
            seen === 'seen'
              ? 'Mark not seen'
              : 'Mark seen, and go to the next file'
          "
        >
          <UButton
            :icon="
              seen === 'seen' ? 'i-lucide-circle-check' : 'i-lucide-circle'
            "
            :label="seen === 'seen' ? 'Seen' : 'Mark seen'"
            :variant="seen === 'seen' ? 'soft' : 'ghost'"
            :color="seen === 'seen' ? 'success' : 'neutral'"
            class="shrink-0"
            @click="toggleSeen"
          >
            <template #trailing>
              <ShortcutKeys :keys="shortcutKeys('toggleSeen')" size="sm" />
            </template>
          </UButton>
        </AppTooltip>
        <AppTooltip
          v-if="commands.canOpenInEditor.value"
          shortcut="openInEditor"
          :text="
            files.source.value === 'remote' && differs
              ? 'Open your local copy, which differs from this one'
              : 'Open in editor'
          "
        >
          <UButton
            icon="i-lucide-code"
            label="Open in editor"
            variant="ghost"
            color="neutral"
            class="shrink-0"
            @click="commands.openInEditor"
          />
        </AppTooltip>
        <UDropdownMenu :items="menu" :content="{ align: 'end' }">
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

      <div
        ref="scroller"
        class="flex-1 min-h-0 overflow-y-auto p-4 pb-16 space-y-2"
      >
        <p
          v-if="seen === 'changed'"
          class="flex items-center gap-1 text-xs text-warning"
        >
          <UIcon name="i-lucide-history" class="size-3.5 shrink-0" />
          {{ changedNote }}
        </p>
        <p
          v-if="files.source.value === 'remote' && differs"
          class="flex items-center gap-1 text-xs text-muted"
        >
          <UIcon name="i-lucide-git-compare" class="size-3.5" />
          Your local branch has a different version of this file.
        </p>
        <p
          v-if="files.source.value === 'difference'"
          class="flex items-center gap-1 text-xs text-muted"
        >
          <UIcon name="i-lucide-git-compare" class="size-3.5 shrink-0" />
          {{ differenceNote }}
        </p>
        <p v-if="file.previousPath && file.patch" class="text-xs text-muted">
          Renamed from <span class="font-mono">{{ file.previousPath }}</span>
        </p>

        <div
          v-if="folded"
          class="rounded-md border border-dashed border-accented px-4 py-6 text-center text-sm text-muted space-y-2"
        >
          <p>Generated file. Its diff is hidden.</p>
          <UButton
            label="Show diff"
            variant="soft"
            color="neutral"
            @click="shownGenerated = new Set([...shownGenerated, file.path])"
          />
        </div>
        <p
          v-else-if="noLines"
          class="rounded-md border border-dashed border-accented px-4 py-6 text-center text-sm text-muted"
        >
          {{ noLines }}
        </p>
        <figure
          v-else-if="patch"
          class="rounded-md border border-default overflow-hidden"
          :aria-label="`Changes in ${file.path}`"
        >
          <!-- Each version gets its own diff: the same patch can sit in different files, and lines shown are loaded from one. -->
          <CodeDiff
            :key="`${files.source.value}:${file.path}`"
            :patch="patch"
            :load-contents="loadContents"
          />
        </figure>
      </div>
    </template>
  </section>
</template>
