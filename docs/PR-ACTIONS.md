# PR actions: design and implementation plan

Status: agreed design, Nov 9, 2026. Built on the `pr-actions` branch; SPEC.md and ARCHITECTURE.md describe what shipped, and the deviations from this plan. This document is written so that someone new to the codebase, a person or an agent, can carry it out from start to finish.

- §0 explains how to work in this repo.
- §1–§6 describe what to build.
- §7–§8 give the tests and the order of the work.

## 0. Before you start

### 0.1 Read first

- **`CLAUDE.md`**: code rules. One responsibility per unit, pure logic apart from side effects, no speculative abstractions, comments explain *why*, delete dead code, keep changes focused.
- **`docs/ARCHITECTURE.md`**: the layers and their reasons. Read "Layers", "Rust or TypeScript", "Local persistence", "Collapse state" and "How views get data".
- **`docs/SPEC.md`**: the product as it is today. Skim the UI and Features sections.

### 0.2 Stack and commands

- **Tauri 2.** The Rust code lives in `src-tauri/`. Rust is a thin capability layer: process spawning, SQLite, HTTP, OS integration.
- **Nuxt 4 as a single-page app** (`ssr: false`) in `app/`.
  - The UI uses Vue 3 `<script setup>`, Nuxt UI 4 components (`UButton`, `UDropdownMenu`, `UContextMenu`, `UDashboardPanel`, `UModal` and so on), Tailwind 4, and lucide icons (`i-lucide-*`).
- **Pure TypeScript domain code** in `core/`.
  - ESLint stops it importing Vue, Tauri, `app/` or `adapters/`.
  - Adapters live in `adapters/`.
- **Auto-imports.** Components are imported automatically, with their folder as a prefix: `app/components/actions/RunPanel.vue` is `<ActionsRunPanel>`. Composables in `app/composables/` are auto-imported too.
- **Icons named only in `.ts` files** must be added to `icon.clientBundle.icons` in `nuxt.config.ts`, because the bundle scan only reads templates.

| Task | Command |
|---|---|
| Everything below, before a commit | `pnpm check` |
| Formatting | `pnpm format:check`, fixed with `pnpm format` |
| Unit tests (core, adapters) | `pnpm test` |
| Lint, types | `pnpm lint`, `pnpm lint:rust`, `pnpm typecheck` |
| Rust tests | `pnpm test:rust` |
| Run the app | `pnpm dev` |
| Drive a debug build | `pnpm tauri build --debug`, then `scripts/drive.sh start / eval '<js>' / shot f.png / stop` |

### 0.3 Patterns to follow (with where they live)

| Need | Follow |
|---|---|
| App-wide state | Module-level `ref`s plus an exported `useX()`, for example `app/composables/useWorkspace.ts` and `useDrafts.ts`. Startup work goes through `whenReady(fn)` from `useWorkspace.ts` (see `useNotifications.ts`). |
| Settings | `store.getSetting<T>(KEY)` / `store.setSetting(KEY, value)`, with a `*_SETTING` constant. Load them in `start()` in `useWorkspace.ts` (around L292–330) or in the new composable's `whenReady`. Each gets a setter function. |
| Local tables | Add **one new array** to `MIGRATIONS` in `adapters/store/migrations.ts`, and never edit an old one. Add methods to `SqliteStore` and to the `Store` interface (`core/sync/interfaces.ts`), with tests in `adapters/store/sqliteStore.test.ts`. |
| Tauri commands | `#[tauri::command]` in a module, registered in **both** `handlers()` lists in `src-tauri/src/lib.rs` (debug and release). Blocking work goes in `spawn_blocking`. Typed TS wrappers go in `app/platform/` (see `tauri.ts`). |
| Shortcuts | Add the id to `ShortcutId` and an entry to `SHORTCUTS` in `app/shortcuts.ts`, and a handler in `useShortcutActions` (`useKeyboardShortcuts.ts`), whose `Record<ShortcutId, …>` type makes a missing handler an error. A key that starts a sequence can't have a shortcut of its own (`app/shortcuts.test.ts`). |
| Dialogs reached from several places | `app/composables/useAppDialogs.ts` (see `linkRuleEdit`) |
| Tooltips with keys | `<AppTooltip shortcut="…">` |
| Card context menus | `UContextMenu` around the card (see `app/components/threads/ThreadCard.vue`) |
| Grouped lists | `groupByStackAndPr` (`core/views/threadGroups.ts`) plus `<ThreadsGroupTree>`. Its collapse keys are shared with the Inbox and Waiting grouped views, which is the existing behavior and fine. |
| Role filter | `filterByRole`, `roleCounts` and `matchesRole` (`core/views/roleFilter.ts`) plus `<RoleFilter>` |
| Notifications | `app/composables/useNotifications.ts` and `core/domain/notifications.ts` |
| PR on screen | `useWorkspace().currentPr`: the selected PR, or the open thread's PR |
| Local checkout per repo | `useWorkspace().checkouts` (`Record<repo, path>`), set through `CheckoutDialog.vue` |

### 0.4 Working rules

- **Order and commits.** Follow §8 in order. Each step is one commit or a few. Run `pnpm check` before each commit. Don't push.
- **Stopping processes.** When testing runs, stop only processes you started, by their recorded PID. **Never `pkill`, `killall` or kill by name pattern**: that has taken down the user's own apps before.
- **End-to-end tests** (`pnpm test:e2e`) write to GitHub. Only run them if a step needs it. They are guarded to a sandbox repo.
- **Docs.** Update `docs/SPEC.md` and `docs/ARCHITECTURE.md` in the last step, in their existing voice: plain, short, and explaining why.

## 1. What we're building

PR actions are shell commands the user defines once in Settings and runs on a PR from its header. Examples: check out the branch in a worktree, run the tests, open an agent on the PR, run `gt sync`, deploy a preview.

- **Action**: a user-defined command with a name, a mode and a repo scope. It is stored as a setting.
- **Run**: one execution of an action on one PR, in that repo's local checkout. Runs are kept in a history, and their output is kept as a capped log.
- **Mode**: each action is one of two.
  - **Background** runs quietly. The terminal is read-only, and the user is notified when it ends.
  - **Interactive** opens and focuses a real terminal the user types into.
- **Run panel**: a right-hand pane that shows the runs of the **PR on screen**, with the selected run's terminal below them.
- **Actions folder**: a new smart folder in the left sidebar. It lists every run.
  - Like the Inbox, it has a flat or grouped view and the All, Mine and Reviewing filter.
  - Its detail pane shows the selected run and its terminal.

## 2. UX

### 2.1 Run menu in the PR header

A new `Run ▾` dropdown button (`i-lucide-play`) goes in `app/components/detail/PrHeader.vue`, just before `<DetailReviewButton>`. It shows on every PR.

```
 feat · auth · #1234 · acme/web   @lucy  +120 −30   updated 5m ago
 Keep the session after a reload          [▶ Run ▾] [Review ▾] [GitHub] […]
                                          ┌──────────────────────────────┐
                                          │ ▸_ Open Claude in worktree   │  interactive
                                          │ ◌  Run tests        running… │  background, running on this PR
                                          │ ◌  gt sync                   │
                                          │──────────────────────────────│
                                          │ ⚙  Manage actions…           │
                                          └──────────────────────────────┘
```

- **What's listed.** The actions whose repo scope includes the PR's repo (all repos, or a list). An icon shows each one's mode.
- **No checkout.** If the repo has no local checkout, the menu shows "Set a checkout for acme/web to run actions". That opens the existing `CheckoutDialog`.
- **An action already running on this PR.** Picking it doesn't start a second, parallel run of the same command. It selects the running one and shows its terminal. The menu marks it "running…". To start another run on purpose, use **Run again** on the run's card.
- **No actions defined.** The menu only offers "Create an action…", which opens the editor (§2.5).
- **"Manage actions…"** opens Settings.
- **The existing `…` menu.** Its tooltip says "PR actions", so rename it to "More".

### 2.2 Run panel (right): the PR on screen

```
 ┌ folders ┐┌ threads ┐┌ detail ──────────┐┌ runs on #1234 ──────────── ⟩ ┐
 │ Inbox  •││         ││                  ││ ● Run tests          0:42  ■ │ ← running, cancel
 │ Waiting ││         ││                  ││ ✓ gt sync            2m    • │ ← unread
 │ Drafts  ││         ││                  ││ ✗ Deploy preview  exit 1   ✕ │ ← failed, dismiss
 │ Actions•││         ││                  ││──────────────────────────────│
 │ acme/web││         ││                  ││ Run tests · running 0:42  ■ ↻│
 │  #1234  ││         ││                  ││ $ pnpm test                  │
 │  #1230 •││         ││                  ││  ✓ core/views (12)           │
 └─────────┘└─────────┘└──────────────────┘└──────────────────────────────┘
```

- **Panel.** A fourth `UDashboardPanel` in `app/components/AppShell.vue`, after the lanes. It is resizable, 460 px wide by default, at least 340 px.
- **Scope.** Runs of `currentPr` that aren't dismissed. With no PR on screen, or a PR with no such runs, there is no panel.
  - Runs on other PRs stay reachable through the Actions folder, PR-row dots and notifications.
- **Visible when:** there are such runs, the panel isn't collapsed, and the selection isn't the Actions folder. The folder shows the terminal in its own detail pane (§2.3), so the panel would show it twice.
- **Collapsing.**
  - `Mod+J` or a header button collapses the panel. The state is saved in the setting `runPanelCollapsed`.
  - While collapsed, a small button on the right edge brings it back. It is like the left sidebar's "Show the sidebar" button in `AppShell.vue`.
  - The button shows only when the PR on screen has runs. It shows a spinner while one of them is running, and a dot when one is unread.
- **Cards**, newest first. Each shows:
  - the status icon: running, succeeded, failed with its exit code, cancelled, or interrupted
  - the action's name
  - time since start while running, otherwise time since it ended
  - the unread dot
- **Card actions.**
  - **Cancel** while running. **Dismiss** once finished: it hides the run from the panel, but the run stays in history.
  - **Right-click:** Run again, Mark as read or unread, Copy command, Dismiss.
  - **Clear finished** in the panel header dismisses all of this PR's finished runs.
- **Selection.** There is one `selectedRunId` app-wide, and only that run's terminal is visible.
  - When the PR on screen changes, or the selected run leaves the list, select the newest run in the panel.
  - Showing a run in a visible panel marks it read.
- **Terminal header.** Action name, status and duration, with **Cancel** while running and **Run again**.
- **Starting a run** selects it, unless the selected run is a *running interactive* one: that session shouldn't be taken away.
  - An interactive run also opens the panel if it's collapsed, and focuses its terminal.
  - A background run started while the panel is collapsed shows a toast, "Started Run tests", with a **Show** action.
- **At startup**, finished runs that were already read are dismissed. Panels then open with only what's news.

### 2.3 Actions folder (left sidebar)

```
 ┌ folders ┐┌ Actions  All 12 · Mine 7 · Reviewing 3  ≡ ┐┌ detail ───────────────────────────────┐
 │ Inbox   ││ ● Run tests        #1234 Keep the s…  0:42  ││ ● Run tests · running 0:42      ■  ↻ │
 │ Waiting ││ ✓ gt sync          #1230 Add retry…    2m • ││ #1234 Keep the session after a reload │
 │ Drafts  ││ ✗ Deploy preview   #1228 Fix cache…   1h    ││   [Open PR]   pnpm test     copy     │
 │ Actions•││                                             ││───────────────────────────────────────│
 │ …       ││                                             ││ $ pnpm test                           │
 └─────────┘└─────────────────────────────────────────────┘└───────────────────────────────────────┘
```

- **The folder.** It comes after Drafts in the folder list, with `i-lucide-square-terminal` and `G A`. Its count is the number of running runs. It shows a dot when any run is unread.
- **Middle pane.** Every run in history, newest first by start time.
  - Cards are the same `RunCard` as in the panel, plus the PR's title row (`<ThreadsPrTitleRow>`), as cards in other folders have.
  - The header is the shared folder header: title, then the All, Mine and Reviewing filter (`F A`, `F M`, `F R`) with counts by the PR's role, then the flat or grouped toggle.
  - Grouped uses `groupByStackAndPr` and `<ThreadsGroupTree>`. The view starts flat and remembers the choice, like the other folders.
- **Detail pane.** It shows `RunDetail` for the selected run:
  - a header like the card's, with status, action, duration, the PR's number and title, and **Open PR** (switches to PR view)
  - the command, with a copy button
  - **Cancel** and **Run again**
  - the run's terminal filling the rest
- **Nothing selected.** An empty state: "Select a run to see its output."
- **No right panel here** (§2.2).

### 2.4 Unread state and notifications

- **When a run becomes unread.** When it ends, unless the user was watching. Watching means three things at once: it was the selected run, its terminal was on screen (panel visible, or the Actions folder's detail pane), and the window was focused.
- **Never unread:** a run the user cancelled, or one interrupted by quitting.
- **Where the dot shows.** It is the same primary dot everywhere:
  - run cards, in the panel and in the folder
  - the **Actions** folder item
  - the **Inbox** folder item, when any inbox thread is unread. This is new. Waiting and Drafts get no dot.
  - **PR rows in the sidebar**, when the PR has an unread *run*. Unread threads don't add a row dot: rows already show a Needs-you count, and unread threads on Other-open PRs would be noise.
  - **Stack headers in the sidebar**, when any member PR has the row dot, so a collapsed stack still shows it.
- **Notifications** go out when a run ends, following the same "unless watching" rule, and never for a run the user cancelled.
  - The title is `✓ Run tests` or `✗ Run tests failed (exit 1)`. The body is `#1234 Keep the session after a reload`.
  - Clicking one shows the window and opens the **Actions folder** with that run selected. That works even if the PR has since closed.
  - They aren't batched like inbox notifications: each one answers something the user started.

### 2.5 Settings: defining actions

- **The list.** A new **Actions** section in `app/components/sidebar/SettingsDialog.vue` lists actions with their name, a mode badge and the repo scope.
  - Each has edit and remove, and there's an "Add action…" button.
  - Changes save immediately, the same way the PR-links list in that dialog does (`removeLinkRule`), not through the dialog's Save button.
- **The editor.** Editing happens in `ActionEditDialog`, opened through a new `useAppDialogs().actionEdit` ref. It works like `linkRuleEdit` and `AddLinkDialog.vue`.

```
 Name      [Run tests                                ]
 Command   [gh pr checkout "$CODECOMMS_PR_NUMBER" && pnpm test ] (i)   ← monospace textarea
           ┌ Variables for this PR ───────────────────────────┐
           │ $CODECOMMS_PR_NUMBER   PR number      1234       │  ← click inserts "$NAME" at the cursor
           │ $CODECOMMS_BRANCH      Head branch    feat/x     │
           │ …                                                │
           └──────────────────────────────────────────────────┘
           Runs with your shell in the repo's checkout, with your terminal's environment.
           Aliases aren't loaded; use zsh -ic '…' if you need them.
 Mode      (•) Background   ( ) Interactive terminal
 Repos     [All repos ▾]      ← or pick one or more of the added repos
```

- **The (i) popover** lists the variables from §3, with their values for the open PR (or the newest PR when none is open).
- **Validation.** The name and the command are required. Nothing else is checked.

### 2.6 Command bar

`app/components/CommandBar.vue` builds groups (`pr-commands`, `app-commands`). Add a group **"Run on this PR"** while a PR is on screen.

- It has one item per action for that repo: label `Run: <name>`, the mode's icon, and selecting it does the same as picking it in the Run menu.
- When the repo has no checkout, the group has a single item that opens `CheckoutDialog` instead.
- `goActions` and `toggleRunPanel` join `APP_COMMANDS` in `app/shortcuts.ts`.

### 2.7 Quitting with runs active

**Cmd+Q, File > Quit or the menu bar's Quit, while any run is running**, shows the main window with a confirm dialog: "2 actions are still running. Quit anyway?", with **Cancel** and **Quit**. **Quit** cancels every run (§4.2), then exits. With nothing running, quitting behaves as today.

**How it's wired:**

- **One Rust entry point, `request_quit(app)`.**
  - With no live runs, it calls `app.exit(0)`.
  - Otherwise it shows the main window and emits `quit-requested { running }`. The webview shows the dialog, and **Quit** calls the new command `app_quit`, which kills all runs and exits.
- **Every quit path routes into it:**
  - The menu bar panel's Quit (`QUIT_MENU_ID` in `src-tauri/src/tray.rs`, which calls `app.exit(0)` today).
  - Cmd+Q and the app menu's Quit, through `RunEvent::ExitRequested { api, code: None, .. }` in `lib.rs`'s `run` closure: call `api.prevent_exit()`, then `request_quit`.
  - `app.exit(0)` sends `ExitRequested` with `Some(code)`, which must go through, or quitting would loop.
- **Verify first** that the default menu's Quit (`Menu::default`) actually raises `ExitRequested` on macOS. If it doesn't, replace that item with a custom `quit` item (`CmdOrCtrl+Q`) in `build_menu` and route it through `on_menu` to `request_quit`.

### 2.8 Keyboard

| Id | Keys | Notes |
|---|---|---|
| `goActions` | `G A` | Selects the Actions folder |
| `toggleRunPanel` | `Mod+J` | Must also work while the terminal has focus |
| `filterAll` / `filterMine` / `filterReviewing` | existing | Apply to the Actions folder through the registry (§6.1) |

- **Single-key shortcuts must not fire while a terminal has focus**, or a `j` typed into a shell would move the thread list. xterm.js takes input through a hidden `textarea`. Check that `@tanstack/vue-hotkeys` already ignores keys there. If it doesn't, add a guard like `overlayOpen()` in `useKeyboardShortcuts.ts`.
- **`Mod+J`, `Mod+K`, `Mod+B`, `Mod+,` and `Mod+R` must work inside the terminal.**
  - xterm's `attachCustomKeyEventHandler` returns `false` for them, so xterm doesn't consume them.
  - They may need the hotkey library's option to fire inside inputs.
  - `Mod+C` and `Mod+V` stay with the terminal for copy and paste.
- **`Esc` goes to the program** in an interactive terminal, because vim and agents need it. Clicking elsewhere leaves the terminal.

## 3. PR context as environment variables

**Why the app has to pass them.** A command can't work out which PR it was run on. The checkout is a single clone, usually *not* on the PR's branch, especially for PRs the user reviews. So `git branch --show-current` or a bare `gh pr view` would answer for the wrong PR.

**The variables**, which the app sets on every run and commands use directly:

| Variable | Value | Source (`PullRequest` in `core/domain/types.ts`) |
|---|---|---|
| `CODECOMMS_PR_NUMBER` | `1234` | `pr.number` |
| `CODECOMMS_PR_URL` | the PR's GitHub URL | `pr.url` |
| `CODECOMMS_BRANCH` | head branch | `pr.headRef` |
| `CODECOMMS_BASE_BRANCH` | base branch | `pr.baseRef` |
| `CODECOMMS_HEAD_SHA` | head commit | `pr.headOid` |
| `CODECOMMS_REPO` | `owner/name` | `pr.repo` |

```sh
gt checkout "$CODECOMMS_BRANCH" && pnpm test
git worktree add "../wt/$CODECOMMS_PR_NUMBER" "$CODECOMMS_BRANCH" && cd "../wt/$CODECOMMS_PR_NUMBER" && claude
```

- **No templates.** The app does no substitution, and the command text runs exactly as written.
- **Values stay data.** Branch names and titles are other people's text and may contain `$(…)`. The shell never parses an expanded variable as code, so there is no injection by construction.
- **Scripts see them too.** Scripts the command calls get the same variables.
- **Every shell reads them the same way.** `"$NAME"` works the same in sh, bash, zsh and fish.
- **Adding one later** is a line in `core/actions/env.ts`. Candidates are `CODECOMMS_PR_TITLE`, `CODECOMMS_STACK_BRANCHES` and `CODECOMMS_PR_ROLE`.

## 4. Execution model

### 4.1 Environment: "like my terminal"

A Finder-launched app gets launchd's minimal environment. `src-tauri/src/tools.rs` only patches `PATH` (`child_path()`). That is enough for `gh`, but not for user commands that depend on mise, nvm, `GOPATH`, `AWS_PROFILE` and so on.

- **Resolve the login environment once** (`shell_env.rs`). This is VS Code's approach.
  - Run `$SHELL -l -i -c 'printf "\n__CODECOMMS_ENV__\n"; env -0'` with a 10 s timeout, the same way `ask_login_shell` in `tools.rs` times out.
  - Parse what follows the marker as NUL-separated `KEY=value` pairs. The marker skips rc-file noise, and NUL separators survive values with newlines. `env -0` was checked on macOS.
  - Cache the result for the app's lifetime, resolved on the first run.
  - If resolving fails, fall back to the app's environment plus `child_path()`.
- **Clean it up.**
  - Drop `PWD`, `OLDPWD`, `SHLVL`, `_`, `COLUMNS`, `LINES` and `TERM_PROGRAM*`.
  - Set `TERM=xterm-256color`, `COLORTERM=truecolor` and `CODECOMMS=1`.
  - Set `LANG=en_US.UTF-8` if it's missing.
- **Add the run's variables on top**, as `run_start` sends them:
  - the PR variables from §3
  - for background runs, `GIT_TERMINAL_PROMPT=0`, so a credential prompt fails at once instead of hanging where nobody sees it. The webview adds this; Rust doesn't know about modes.
- **The command** runs as `$SHELL -c <command>`.
  - It isn't a login shell, because the environment is already resolved. That saves rc-file time and noise on every run.
  - `$SHELL` is used if its basename is `sh`, `bash`, `zsh`, `fish`, `dash` or `ksh`. Otherwise use `/bin/zsh`.
- **Working directory.** Always the repo's checkout.
  - The app never changes the checkout's branch. An action that needs the PR's code checks it out itself or uses a worktree.
  - Rust checks that `cwd` is a directory before spawning.

### 4.2 A PTY for both modes

- **Every run spawns in a PTY**, through `portable-pty` 0.9. Colours, progress bars and line buffering then behave as they would in a terminal, and both modes share one pipeline.
- **Background differs only in the webview.** It never sends input, and it adds the variable above. A background command that waits for input stays running until the user cancels it.
- **Spawn details.**
  - Call `drop(pair.slave)` right after spawning, or the reader never sees end-of-file.
  - Read on a thread with a 16 KiB buffer. On macOS, `EIO` after exit means end-of-file.
- **Size.** A run starts at the size the terminal host last measured, or 100×30. The visible terminal's fit addon resizes its own PTY. Hidden runs keep their last size.
- **Cancel.**
  - `portable-pty` uses `setsid`, so the child's pid is also its process-group id.
  - Send `libc::killpg(pid, SIGTERM)`, poll `try_wait` for up to 3 s, then `killpg(pid, SIGKILL)`.
  - `Child::kill` isn't enough: it signals only the direct child, so `pnpm test` workers would survive.
  - The card shows "Cancelling…" in between.
- **Quitting the app** cancels every run (§2.7). Closing the window only hides it, so runs keep going.

### 4.3 Output: Rust keeps it, the webview attaches

- **While running**, Rust keeps each run's raw output in memory, capped to the last 8 MiB (a `VecDeque<u8>` or a chunk ring).
- **When it ends**, Rust writes that to `<app_data_dir>/runs/<id>.log`.
- **`run_attach(runId, channel)`** sends the backlog, then live chunks.
  - It does both while holding the run's lock, so no chunk is lost or duplicated between the two.
  - For a finished run it sends the log file.
  - So terminals are created on first view, history survives restarts, and a webview reload loses nothing.
  - Each run has at most one channel, and attaching again replaces it. Only finished runs can be dismissed, which is when terminals are disposed, so nothing ever needs detaching mid-stream.
- **Bytes stay raw.**
  - Use `tauri::ipc::Channel<tauri::ipc::InvokeResponseBody>` and send `InvokeResponseBody::Raw(bytes)`. JS receives an `ArrayBuffer` and passes `new Uint8Array(buf)` to `term.write`.
  - A `Channel<Vec<u8>>` would arrive as a JSON number array.
  - Never decode chunks one by one, because a UTF-8 character can be split across two chunks.
- **Endings are a global event**, `run-ended { runId, exitCode, signal }`. It has to reach the webview even for runs no terminal ever attached to.
- **`runs_list()`** returns `{ runId, exitCode?, signal?, running }` for every run Rust knows in this process. At startup or after a webview reload, `reconcile` in `core/actions/run.ts` uses it:
  - a stored running run that Rust doesn't know becomes `interrupted`
  - a stored running run that Rust saw end gets its real outcome
- **The cap's cost.** A run that went past 8 MiB loses its beginning, so an interactive program replayed from it can start in the wrong modes. Background logs are fine.

### 4.4 Trust boundary: an accepted trade-off

Rust is a generic process host. `run_start` takes the command, working directory and extra environment from the webview and runs them.

- **The risk.** If script ever ran in the webview, it could run any command.
- **Why it's accepted for v1.** That would take three things together:
  - a DOMPurify bypass *and* a way past the CSP (`script-src 'self'` blocks inline script even after a sanitizer failure)
  - a payload written for this app's IPC
  - the content landing in a repo the user has added

  That is a targeted attack on a niche, single-user app.
- **The realistic threat is covered.** That's other people's text, and §3 keeps it as data.
- **`ARCHITECTURE.md` records this** next to the token rule.
- **A guard later would be contained.** Move action definitions into a file only Rust writes, confirm new or changed commands in a native dialog that script can't click, and have `run_start` take an action id. Even then, script could type into an interactive run that's open at the time.

## 5. Terminal: xterm.js

**Why xterm.js.** It is VS Code's terminal: a stable API, a GPU renderer, Unicode and screen-reader support, no WASM, and no CSP change.

**Why not `ghostty-web` for now.** It is a browser build of libghostty-vt.

- It needs `'wasm-unsafe-eval'` and a workaround for its inlined WASM.
- Disposing a terminal can corrupt shared WASM memory.
- Every instance redraws every frame.
- It is pre-1.0, with slow releases.

It copies xterm's API, so switching later stays inside `terminals.ts` and `RunTerminal.vue`.

**Costs.** Emulation is less complete than Ghostty's (no Kitty keyboard protocol). Agent TUIs and vim run fine. Emoji and wide-character widths need the Unicode 11 addon.

**Packages**, each pinned to an exact version at install:

| Package | Use |
|---|---|
| `@xterm/xterm` | The terminal. Import `@xterm/xterm/css/xterm.css` once. |
| `@xterm/addon-fit` | Fits the terminal to its host and reports cols and rows |
| `@xterm/addon-webgl` | GPU renderer |
| `@xterm/addon-unicode11` | Emoji and wide-character widths. Set `allowProposedApi: true` and `term.unicode.activeVersion = '11'`. |
| `@xterm/addon-web-links` | Clickable URLs. Its handler calls `openExternal` from `app/platform/tauri.ts`. |

**Design.**

- **One `Terminal` per run**, kept in a registry (`app/components/actions/terminals.ts`, a `Map<runId, entry>`).
  - It is created on first show, attached to the run's output (§4.3), and disposed when the run is dismissed or deleted.
  - Hidden terminals keep their exact state, so switching runs costs nothing.
  - Replaying output into a single terminal was rejected. It would re-send terminal replies to the program, garble full-screen programs at a different size, and replay everything on every switch.
- **Hosts borrow terminals.** `RunTerminal.vue` (prop `runId`) is a host.
  - **On mount**, it calls `term.open(el)` the first time, and otherwise moves `term.element` into its own container. It then fits.
  - **On unmount**, it leaves the terminal detached in memory.
  - The run panel and the Actions folder's detail pane are never both on screen (§2.2), so exactly one host holds a terminal at a time.
  - If moving `term.element` misbehaves, dispose the terminal and recreate it from Rust's backlog on the next mount. That costs only the replay.
- **Input.** `onData` calls `run_input` only for interactive runs that are running. Background terminals use `disableStdin: true`.
- **Resize.** `onResize` calls `run_resize` while the run is running.
- **WebGL only while shown.** WebKit allows about 16 WebGL contexts.
  - The host loads `WebglAddon` on mount and disposes it on unmount. Hidden terminals fall back to the default renderer, which draws only when something changes.
  - On `onContextLoss`, dispose the addon and stay on the default renderer.
- **Theme and font.**
  - The theme comes from the app's CSS tokens (read with `getComputedStyle`). Set it again through `term.options.theme` when the system appearance changes.
  - The font is `Menlo, monospace`, since remote fonts aren't allowed. Its size follows the content text size setting (`useWorkspace().contentTextSize`).

## 6. Architecture

The layers stay as they are:

- **`core/`** holds the pure rules: PR variables, run state, list views and unread marks.
- **One new composable** is the reactive glue.
- **Rust** gets PTY and environment capabilities.

### 6.1 Renames and refactors first (no change in behavior)

0. **Renames, in one mechanical commit.**
   - `core/actions/` becomes `core/compose/`. It holds `attachments.ts`, `editing.ts` and `reply.ts` (where a reply goes, mentions, suggestion blocks). About 15 files import it, including `adapters/github/adapter.ts`, `core/drafts/*` and `core/sync/interfaces.ts`. Find them with `grep -rn "core/actions\|\.\./actions/"`.
   - `app/composables/usePrActions.ts` becomes `usePrCommands.ts` (`usePrCommands()`). It holds the header's open, copy and review commands.
   - In `PrHeader.vue`, the `…` menu's "PR actions" tooltip and `aria-label` become "More".
   - Update the layer diagram in `docs/ARCHITECTURE.md`.
1. **Folder registry, `core/views/folders.ts`.**
   - It holds `FolderId` (moved from `useWorkspace.ts`) and one `FOLDERS` array: id, label, icon, shortcut, default view (flat or grouped), and whether it's filterable.
   - `FilterableFolder` and the empty messages move here from `core/views/roleFilter.ts`.
   - `AppSidebar.vue` renders from it.
   - Adding Actions is then one entry, not a search for `=== 'drafts'` in `ThreadList.vue` and `useWorkspace.ts`.
2. **List and detail panes chosen by selection.**
   - Move the folder header in `ThreadList.vue` (title, role filter, group toggle) into `app/components/threads/FolderHeader.vue`.
   - The middle pane picks its body: thread groups, `<ThreadsDraftsList>`, or the new `<ActionsRunList>`.
   - The detail pane in `AppShell.vue` picks `<DetailThreadDetail>`, or the new `<ActionsRunDetail>` in the Actions folder.
3. **One unread model, `core/views/unread.ts`.**

   ```ts
   export interface UnreadMarks { folders: ReadonlySet<FolderId>, prs: ReadonlySet<string> }
   export function unreadMarks(inbox: ThreadView[], runs: ActionRun[]): UnreadMarks
   ```

   - In step 1 of §8 it takes threads only. Runs are added in step 5.
   - It's computed once, in `useActionRuns` or the workspace.
   - `app/components/UnreadDot.vue` replaces the two inline copies (`ThreadCardButton.vue`, `PrTitleRow.vue`). Folder items, PR rows (`sidebar/PrRow.vue`), stack headers (`sidebar/StackGroup.vue`) and run cards use it too.
4. **Notification targets.**
   - `useNotifications.ts` maps a notification id to `threadKey | null`. Replace that with `NotificationTarget = { kind: 'thread', threadKey } | { kind: 'inbox' } | { kind: 'run', runId }`.
   - Thread and run notifications both go through one exported `notify(content, target)`.
   - The click handler acts on the kind. A run target selects the Actions folder and the run.

### 6.2 New code

```
core/actions/
  action.ts          Action type, validateAction, actionsForRepo
  env.ts             PR_VARIABLES (name, description, value(pr)), prEnv(pr), BACKGROUND_ENV
  run.ts             ActionRun type, startRun/endRun transitions, isUnread, reconcile(runs, live),
                     runNotification, runsToPrune
core/views/
  folders.ts         (refactor 1)
  unread.ts          (refactor 3)
  runList.ts         runCard model, panelRuns(runs, prKey), folder filtering by role, grouping

adapters/store/
  migrations.ts      + action_run table
  sqliteStore.ts     listRuns, saveRun, deleteRuns (the Store interface grows to match)

src-tauri/src/
  shell_env.rs       resolve and cache the login environment (§4.1)
  runs.rs            Runs state: spawn in a PTY, output buffer, attach, input, resize, cancel
                     (killpg), the run-ended event, log files, prune, list, cancel_all
  lib.rs             register commands; request_quit and app_quit; ExitRequested (§2.7)
  tray.rs            Quit goes through request_quit

app/platform/runs.ts            typed wrappers for the commands and events in §6.4
app/composables/useActionRuns.ts
                                actions (setting), runs (DB), selectedRunId, panel collapsed,
                                start / cancel / runAgain / dismiss / clearFinished / markRead /
                                markUnread, run-ended handling, notifications, the quit dialog's state
app/components/actions/
  ActionMenu.vue     the header's Run dropdown
  RunPanel.vue       the right panel: cards and the selected run's terminal
  RunCard.vue        one card, in the panel and the folder
  RunList.vue        the Actions folder's middle pane (flat or GroupTree)
  RunDetail.vue      the Actions folder's detail pane: run header and terminal
  RunTerminal.vue    a terminal host (§5)
  terminals.ts       the registry of terminals (§5)
  QuitDialog.vue     "N actions are still running" (§2.7)
app/components/sidebar/
  ActionsSettings.vue  the list in Settings
  ActionEditDialog.vue the editor, with the variables popover
```

- **Run state lives in `useActionRuns`, not `useWorkspace`.** `useWorkspace` is already 970 lines.
- **It reads from the workspace** (`snapshots`, `currentPr`, `selection`, `checkouts`, `roleOf`, `stackOf`, `openPr`/`select`). Nothing in the workspace reads from it.
- **In code,** `Action` is a definition and `ActionRun` is one execution of it. The UI says "Actions".

### 6.3 Data

```ts
// core/actions/action.ts. Stored as the `actions` setting, plain JSON like `linkRules`, so no migration.
export interface Action {
  id: string                          // crypto.randomUUID()
  name: string
  command: string
  mode: 'background' | 'interactive'
  repos: string[] | null              // null = all repos
}

// core/actions/run.ts
export type RunEnd =
  | { status: 'succeeded', at: string }
  | { status: 'failed', at: string, exitCode: number | null, error: string | null }  // error = couldn't start
  | { status: 'cancelled', at: string }
  | { status: 'interrupted', at: string }

export interface ActionRun {
  id: string                          // crypto.randomUUID(), made before starting
  actionId: string
  actionName: string                  // as it was when it ran
  command: string                     // as it ran, for "Copy command" and the detail header
  mode: Action['mode']
  prKey: string
  prTitle: string                     // for history after the PR is pruned
  startedAt: string
  end: RunEnd | null                  // null while running
  readAt: string | null
  dismissed: boolean
}
```

```sql
-- migrations.ts: append one new array; never edit earlier ones
CREATE TABLE action_run (
  id TEXT PRIMARY KEY, action_id TEXT NOT NULL, action_name TEXT NOT NULL, command TEXT NOT NULL,
  mode TEXT NOT NULL, pr_key TEXT NOT NULL, pr_title TEXT NOT NULL, started_at TEXT NOT NULL,
  end_status TEXT, ended_at TEXT, exit_code INTEGER, error TEXT,
  read_at TEXT, dismissed INTEGER NOT NULL DEFAULT 0
)
```

- **Save before each step that can't be undone**, as drafts do:
  1. Insert the run as running.
  2. Call `run_start`.
  3. If it throws, end the run as `failed` with the error.
- **Keep the newest 200 runs.** At startup, delete older rows, then call `runs_prune(keepIds)` to remove their logs.
- **New settings:** `actions` and `runPanelCollapsed`. The existing `folderViews` and `folderFilters` settings gain an `actions` key.

### 6.4 Rust commands and events

| Command | What it does |
|---|---|
| `run_start({runId, command, cwd, env, cols, rows})` | Checks `cwd`, merges `env` over the resolved login environment, spawns `$SHELL -c command` in a PTY |
| `run_attach(runId, channel)` | Sends the backlog, then live output (§4.3) |
| `run_input(runId, data)` | Writes to the PTY |
| `run_resize(runId, cols, rows)` | Resizes the PTY |
| `run_cancel(runId)` | `killpg` TERM, then KILL |
| `runs_list()` | What this process knows, for reconciling |
| `runs_prune(keep)` | Deletes logs of runs not in `keep` |
| `app_quit()` | Cancels all runs, then exits (§2.7) |
| event `run-ended` | `{runId, exitCode, signal}` |
| event `quit-requested` | `{running}`: show the quit dialog |

- **New crates:** `portable-pty` and `libc`.
- **Permissions:** commands need no capability entries, and `core:default` covers events.

## 7. Testing

- **Core (Vitest, next to the code as `*.test.ts`):**
  - `prEnv` for a sample PR, including a branch named `$(touch pwned)`.
  - `actionsForRepo`.
  - Run transitions.
  - `isUnread`: watched or not, and a run the user cancelled.
  - `reconcile`: a stored running run that Rust doesn't know becomes interrupted, and one Rust saw end gets its real outcome.
  - `runsToPrune`.
  - `panelRuns`.
  - Filtering and grouping the run list.
  - `unreadMarks`.
  - The folder registry.
- **Rust (`cargo test`):**
  - Environment parsing, with marker noise before it.
  - Spawning `echo "$CODECOMMS_BRANCH"` with the branch `$(touch pwned)` prints it literally and creates no file.
  - `run_cancel` also stops grandchildren. Spawn `sh -c 'sleep 100 & wait'`, then check the `sleep` pid is gone.
  - Attaching mid-run gives backlog plus live output with no gap.
- **Store:** `sqliteStore.test.ts` covers saving and loading runs, and pruning.
- **The real app** (`scripts/drive.sh` on a debug build, plus screenshots):
  - A background `sleep 2 && echo ok` shows a card, ends unread, sends a notification, and puts a dot on its PR row and on Actions.
  - An interactive `bash` takes typed input and can be cancelled.
  - Switching runs keeps each terminal's state.
  - The Actions folder shows the run and its terminal in the detail pane, and the panel is hidden there.
  - Reloading the webview mid-run keeps the output.
  - `j` typed into the terminal doesn't move the list, and `Mod+J` works from inside it.
  - Cmd+Q while a run is running shows the quit dialog.
  - Stop only processes you started, by PID (§0.4).

## 8. Build order

Each step leaves the app working. The checks in §0.4 pass at the end of every step.

0. **Renames** (§6.1, step 0).
1. **Refactors** (§6.1, steps 1–4). The only visible change is the Inbox's unread dot.
2. **Action definitions.**
   - `core/actions/action.ts` and `env.ts`, with tests.
   - The Settings section, `ActionEditDialog` and the variables popover.
   - Nothing runs yet.
3. **Running from the header.** This is the first end-to-end slice, and it proves the riskiest parts first.
   - Rust: `shell_env.rs`, `runs.rs` and their commands, with tests.
   - `app/platform/runs.ts`.
   - The `action_run` migration and store methods.
   - `useActionRuns`, `ActionMenu`, `RunPanel`, `RunCard`, `RunTerminal` and `terminals.ts`.
   - Cancel, Run again, Dismiss, Clear finished, `Mod+J`, the collapsed button, reconciling at startup, and pruning.
4. **Actions folder.**
   - The registry entry.
   - `RunList` (flat and grouped, with the role filter).
   - `RunDetail`, with the terminal moving between hosts.
   - Hiding the panel in this folder.
   - `G A`.
5. **Unread and notifications.**
   - The unread rule for runs.
   - `unreadMarks` with runs: dots on the Actions item, PR rows and stack headers.
   - Mark as read or unread on cards.
   - Run notifications through `notify(target)`.
6. **Command bar and quit.**
   - The "Run on this PR" group.
   - `goActions` and `toggleRunPanel` in `APP_COMMANDS`.
   - `request_quit`, `app_quit`, the `ExitRequested` handling, the tray's Quit and `QuitDialog` (§2.7).
7. **Docs.**
   - `SPEC.md`: Actions in the UI and Features sections, the folder, the panel, and notifications.
   - `ARCHITECTURE.md`: runs and their output, the login environment, the terminal, and the trust trade-off from §4.4.
   - README if it lists features.

## 9. Decisions made

| Question | Decision |
|---|---|
| Template placeholders | No. Environment variables (§3). |
| Working directory | Always the repo's checkout. |
| Terminal library | xterm.js with WebGL, fit, Unicode 11 and web-links. ghostty-web may come later. |
| Webview trust | Accepted for v1 (§4.4). Not worth a per-repo switch. |
| Run panel scope | The PR on screen. |
| Actions folder detail pane | The run's details with its terminal below. No right panel in that folder. |
| PR row dots | Unread runs only. |
| Picking an action already running on the PR | Shows that run. "Run again" starts another. |
| Command bar entries and quit confirmation | In v1. |

## 10. Not in v1

- Actions on local branches with no PR.
- A keyboard shortcut per action.
- Confirming before a run.
- Triggers such as "after push".
- The menu bar panel.
- Reordering actions.
- A cap on terminals, which WebGL-only-while-shown makes unnecessary.

## 11. Risks

- **Four panes at the 1024 px minimum width are tight.** The run panel collapses with `Mod+J`, and the panes already give way in proportion.
- **Resolving the login environment can hang or be slow** with heavy rc files. It has a timeout and a fallback, and the cost is paid once.
- **Moving an xterm.js terminal between hosts** isn't an official API. The fallback is recreating it from Rust's backlog (§5).
- **Default Quit may bypass `ExitRequested`.** Check it first, and the fix is in §2.7.
- **A compromised webview could run commands.** This is accepted, and the guard stays a contained change (§4.4).
