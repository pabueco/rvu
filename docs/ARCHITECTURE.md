# rvu architecture

rvu is a local desktop app for GitHub PR conversations. Every thread has a derived state saying whose turn it is, and the inbox, grouping and notifications follow from that state. `docs/SPEC.md` is the product spec.

## Layers

```
 Vue UI (panes, editor)       renders view results, dispatches actions
        │
 app/composables              reactive glue: holds snapshots, runs views
   workspace/   the workspace's state, views, sync and actions, behind useWorkspace
   files/       the Files tab's loading, seen marks and comments, behind useFiles
   preferences/ the settings' definitions, behind usePreferences
        │
 core/                        pure TS, no I/O, no Vue, no GitHub types
   domain/  state, roles, stacks, thread views, timeline, notifications
   views/   ViewDefinition + runView, sidebar, keyboard navigation, command bar search
   compose/ where a reply goes, mention ranking, suggestion blocks
   agents/  agents' commands and prompts, rvu's tools for them, reports with their items, questions
   actions/ PR actions: definitions, what a run gets, checkouts, sessions, run state and its rules
   drafts/  send planning and running, placeholders, push prompts
   sync/    orchestrator, written against the two interfaces below
   llm/     provider interface and request queue
        │ HostAdapter                │ Store            │ LlmProvider
 adapters/github, graphite    adapters/store (SQLite)   adapters/llm
        │ Transport                  │
 src-tauri (Rust): token, HTTP, process spawning, PTYs, SQLite, OS integration
```

Dependencies only point downward. ESLint stops `core/` importing anything outside itself. Within it, `actions/` builds on `agents/`, never the other way round.

`useWorkspace`, `useFiles` and `usePreferences` assemble their folder's modules, which import each other one way and aren't auto-imported. Settings are read and written through `usePreferences`, apart from the LLM provider (`useLlm`), the stack naming style (`useStackNames`) and the Files tab's source (`useFiles`), which the composables that act on them own. A new one is declared with `persistedSetting` in `app/composables/preferences/`. Composables reach Tauri only through `app/platform/`. Each app-wide composable starts on its first call, and `app/app.vue` starts them all before `start()`, which runs their startup work in that order once the workspace is open. A feature that fails to start is logged and shown in a toast, and the rest of the app keeps running.

## Rust or TypeScript

Nearly everything is TypeScript. Rust is a thin capability layer: it resolves `gh`, `gt` and `apfel`, holds the token, proxies HTTP, serves SQLite, runs the fixed git commands, runs PR actions and agents, reads the state they print, serves agents rvu's tools, opens the editor, and owns the OS integration: the menu bar item and its panel, the mouse's back and forward buttons, the updater, launch at login, and the notification, opener and clipboard plugins. A new command goes in both `handlers()` lists in `lib.rs`, the debug one and the release one.

- Views and state rules change most, and they run under Vitest in Node with no compile step.
- State derivation has to feed the UI anyway, so a Rust sync engine would mean two models or a heavy bridge.
- The Tauri-free code runs in plain Node through a second `Transport`, which keeps end-to-end tests simple.
- The token never enters the webview. PR comments are untrusted HTML rendered next to IPC, so `github_request` injects the token on the Rust side and only reaches api.github.com, with GET and POST, plus DELETE on one path (see Review requests). `github_upload` does the same for GitHub's one upload endpoint, `uploads.github.com/user-attachments/assets`, which is undocumented but is what `gh --attach` uses. Comments are sanitized anyway, and the CSP blocks inline script. The webview can run SQL, but the database holds nothing that isn't already visible in the app.
- **The webview can run commands, which is an accepted trade-off.** `run_start` takes a command, a folder and variables from the webview and runs them, so script running in the webview could run anything. That would take a DOMPurify bypass and a way past the CSP together, a payload written for this app's IPC, and the content landing in a repo the user added: a targeted attack on a niche, single-user app. The realistic threat, other people's text, is covered by passing it only as environment variables (see PR actions). A guard later would be contained: keep action definitions in a file only Rust writes, confirm new or changed commands in a native dialog script can't click, and have `run_start` take an action id. Even then, script could type into a terminal run that's open at the time.
- Cost: polling runs in the webview and depends on `backgroundThrottling: "disabled"` (macOS 14+). If that proves unreliable, a Rust ticker is a contained change.

## Core data structures

```ts
PullSnapshot  = { pr: PullRequest; threads: ThreadRecord[]; events: ConvEvent[] }  // host-agnostic
ConvEvent     = { id, kind: 'description'|'comment'|'review'|'push'|'force_push', prKey, threadKey?, at, atApprox?,
                  actor: {login, kind:'user'|'bot'}, body?, bodyHtml?, url?, commit?, reviewState?, minimized? }
ThreadRecord  = { key, prKey, kind: 'main'|'code'|'review_summary'|'description', remoteId?, isResolved,
                  isOutdated, path?, lineRange?, diffHunk?, can: {reply, resolve, unresolve}, url }
ThreadView    = { thread, pr, state, reason, awaitingSince, messages, lastMessage, review, unread, overridden, reviewRequest? }  // derived, never stored
Draft         = { threadKey, prKey, body, mode: 'manual'|'after_push', resolveOnSend,
                  status: 'held'|'queued'|'sending'|'failed',
                  queuedAtHead?, queuedAtStats?, sendingAt?, postedAt?, error?, createdAt, updatedAt }
Stack         = { key, repo, rootPrKey, ordinal, members: {prKey, parentKey?, position, branchDepth}[] }  // derived from base branches; a `graphite-base/<n>` base resolves through force-pushes
ViewDefinition = { id, title, filter(t), sort(a, b), group?(threads) }   // Inbox, Waiting and PR view are plain data
```

Pushes carry no `threadKey` and are merged into a thread's view at read time, so a later timeline is only a new `ViewDefinition`.

## State derivation

A thread made only of the viewer's pending comments is **Pending**, whatever else is true. For any other, `deriveState(thread, ctx) → {state, reason}`. The first match wins, and `reason` powers the "why is this here?" affordance.

1. **Override**, if no message is newer than it. Clearing is derived, so nothing is deleted. A Done override also gives way while GitHub says the thread is resolved, and applies again if it's unresolved.
2. **Resolved**, if GitHub says so.
3. **Quiet**, if the user isn't the PR author, a thread participant or mentioned.
4. **Outdated (newer message wins):** if the latest counted message is after the latest push, its author decides (others → Needs you, the user → Waiting). Otherwise → **Addressed?**.
5. **Needs you**, if someone else wrote after the user's last message.
6. **Waiting**, if the user wrote last, or a local sent-reply link exists.
7. Otherwise **Quiet**.

What counts as a message was tuned against a real repo, and all of it is checked when deriving, so changing a rule needs no migration or refetch:

- **Tool comments don't count.** Graphite posts its stack comments under each person's own account, so `StatePolicy.automatedBodies` matches them by body.
- **Bots** count on code threads, where they review code, but not in the main conversation or review summaries, unless `StatePolicy.countedBots` lists them.
- **The viewer's own approval** is Quiet, because nobody owes them a reply to it.
- **Submitting a review** counts as the viewer's turn in the main conversation and in review summaries. A main-thread comment counts as answering a review summary, since GitHub has no reply for those.
- **Submitting a review joins the main thread**, since that's the only place to answer it. What a person says there after the review is Needs you. Until then the thread stays Quiet rather than Waiting, because the review answered nobody there. A pending review doesn't count, as nobody has seen it.
- **An approved PR's main thread describes the approval**, unless what someone said after it is still unanswered. Then it shows that message, and the notification is about the message.
- **Someone else's approval with text** is Needs you on the viewer's PR, as the spec's rule says. Once answered it goes Quiet, not Waiting, because an approval is the reviewer's last word. Once the PR as a whole is approved it's Quiet too, since the main thread then carries what's next. This is the likeliest rule to tune.
- **An approval without text** is Quiet, because there's nothing to answer. It still gets a thread, so it shows up in the PR.
- **A dismissed review** is Quiet, whoever wrote it.
- **A direct review request is the main thread's turn**, since reviews are written there. While it's open, the main thread is Needs you, whoever wrote last, and the request counts as news: it marks the thread unread, notifies, and brings back one marked done. Before a PR's details arrive, the main thread stands in with the key the real one will have.
- **The viewer's approved PR is the main thread's turn**, like a review request. `core/domain/approval.ts` is the one rule for when the author's PR counts as approved and what's in its way, shared with the PR's status. Ready to merge, or held up by failing checks or conflicts, makes the main thread Needs you, whoever wrote last. A ready PR follows the Overview's stack rule: it waits while anything under it isn't ready too, which only the viewer's own PRs can be. The latest approval, from anyone, bots included, counts as news, so it marks the thread unread and brings back one marked done. Without one listed, the PR's opening stands in, so unrelated updates don't. While checks run, there's nothing to do yet, so it waits. Merging clears it, because closed PRs aren't derived. Before a PR's details arrive there's no main thread for it, so it only shows in the Overview.
- **Asking for a review again answers that reviewer's review.** After the viewer's own review, the author asking again makes it **Addressed?**, and the viewer's next review makes it Quiet, since that one takes over. On the viewer's PR, asking a reviewer again counts as the viewer's turn in that reviewer's review, so it goes to Waiting.
- **A later approval settles an earlier review from the same person**, which goes Quiet. Their standing verdict decides, so asking for changes afterwards, or the approval being dismissed, brings it back. The cost is that an unanswered question in the earlier review stops asking for attention, though it stays visible in the PR. Code threads aren't affected.

`tests/e2e/audit.e2e.ts` dumps what a copy of the database derives, for checking against GitHub by hand.

## Local persistence

SQLite through a small `rusqlite` layer, not `tauri-plugin-sql`: that plugin uses a connection pool, so a `BEGIN` from the webview isn't guaranteed to stay on one connection, and sync needs atomic writes. `db_batch` runs a list of statements in one real transaction. Two tiers with different rules:

- **Remote cache:** `pr_snapshot(repo, number, updated_at, head_oid, status, doc JSON)`, `sync_meta` (ETags). JSON documents, disposable: a shape change wipes and refetches, so no migrations.
- **Local-only state:** `repo`, `draft`, `read_marker`, `state_override`, `sent_link`, `notified`, `file_seen`, `seen_head`, `action_run`, `agent_report`, `agent_item`, `agent_used_key`, `agent_conversation`, the `document` tables and `setting`. Relational, with real migrations, because it can't be refetched.

Mentionable users are cached in `setting` per repo and refreshed daily. `notified` is the one stored piece of derived-adjacent state. Without it, every restart would notify again.

## Sync, per repo

1. **Probe:** REST `pulls?state=open&sort=updated&direction=desc&per_page=100` with `If-None-Match`. A `304` means stop.
2. **Diff:** pure `diffIndex(cached, listed)` gives new, changed and pushed PRs. A full page walk every 15 min catches old PRs that closed.
3. **Who's involved:** GraphQL `search` with `involves:` and `reviewed-by:` says which open PRs the viewer has a part in, for 2 points. In a repo with 468 open PRs that was 31. It runs when an uninvolved PR shows activity, and otherwise every 5 min, since search can lag behind a change.
4. **Fetch:** `nodes(ids:)` batches of up to 25, split in half on 502s, nested connections paginated, only for PRs the viewer is involved in or has opened. Mine and Reviewing go first. Opening any other PR loads it and keeps it fresh from then on. All open PRs stay listed, because stacks are detected from the index.
5. **Pushes:** REST `/activity` only for PRs whose head changed, because GraphQL has no timestamp for plain pushes (`Commit.pushedDate` is dead). Forks fall back to commit date, marked approximate.
6. **Sweep:** every 5 min, read only the resolved and outdated flags of PRs with code threads, and patch what differs. Resolving doesn't bump `updatedAt`, change the list's ETag or appear in the repo event feed, so nothing else would notice it. Costs about 1 point per 100 PRs.
7. **Commit:** write in one transaction, re-derive, then diff states to produce notifications and push-triggered drafts.

A PR's signals (review decision, conflicts, checks) don't bump `updatedAt` when they change, so they're read separately. The PR on screen gets them when it comes on screen and after each sync of its repo. Every 5 min, the PRs the viewer is involved in or has opened get them too, for the sidebar. GitHub's rollup state and counts include runs that a re-run replaced, so one cancelled and re-triggered run reads as a failure with dozens cancelled. Getting it right means reading every check and keeping each job's latest run. A batch of 25 PRs costs 1 point but takes 4-6 s and 200-310 KB, so this runs beside the sync rather than in it, and isn't done for PRs the viewer has no part in. Graphite's `mergeability_check` is left out, since it stays in progress while a downstack PR is open.

`updatedAt` moves 3–15 s after a reply, while the comment itself is readable at once. So after its own mutations the app refetches that PR directly rather than waiting for the index.

Intervals: 30 s focused, 60 s unfocused, with backoff on 5xx, secondary limits or low remaining budget. The app opens from cache and stays read-only offline.

## PR links from comments

`core/domain/commentLinks.ts` reads links that tools post as conversation comments, such as Linear's linkback or a deployed preview. It works on bodies already in the snapshot, so a new rule needs no fetch.

- **A `LinkSource`** has a bot login, a marker the comment must contain, and `extract(body)`. Built-ins, which are only Linear for now, are code. A user's `LinkRule` is plain data in the `linkRules` setting, compiled into a source.
- **The author must be a bot with that login.** A marker is invisible text, so anyone who can comment could copy it and point a row anywhere.
- **Rules use literal text, never regex,** because bodies are other people's text. Only `http` and `https` links come out. A link shows only when a selector picks it, so the rest of a comment is ignored.
- **Linear** takes HTML links to `/issue/KEY/` whose text starts with the key. An issue's own text is markdown, so issues mentioned there aren't counted as linked.
- **Every matching comment counts.** Links with the same URL show once, under the newest comment.

## Collapse state

`useCollapsed` keeps groups in `localStorage`, which the menu bar's panel shares, as it has no database. Keys come from `core/views/collapseKeys.ts`, and each ends in what it belongs to: a PR key, which also names a stack, or a repo. Once a repo syncs, keys of its PRs that aren't open are dropped, and removing a repo drops all of its keys. Keys that end in neither, such as `links:linear`, are kept.

## How views get data

Snapshots live in a `shallowRef` map. One `computed` derives all `ThreadView`s, and panes call `runView(definition, threads)`. Adding a view means adding a definition, with no store or schema change.

There are two copies of each PR. The engine holds GitHub's copy, as last read, and only that one is saved. `workspace/unconfirmed.ts` builds the copy on screen: `publish()` lays the writes GitHub hasn't confirmed yet over GitHub's copy, so a write shows at once. The runner there sends those writes one at a time, reads the PR again after each, and drops the write once that read lands, or at once if GitHub turned it down. A change on a PR waits until the one before it on that PR has been read again, so it works out its call from GitHub's copy.

## The LLM layer

Features ask `core/llm/queue.ts` and never see a provider. The queue runs one request at a time in priority order and drops duplicate keys, because a local model takes the machine's attention and every sidebar change would otherwise ask again.

**Adding a provider** takes one adapter that implements `LlmProvider` and one entry in `PROVIDERS` in `app/composables/useLlm.ts`, which also adds it to Settings. No feature changes. A provider that sends text off the machine must be opt-in and say so, because PR titles can be private. The current one never does.

**apfel** (`adapters/llm/apfel.ts`, `src-tauri/src/tools.rs`):

- Rust runs it and returns the raw exit code and output. TypeScript decides what they mean, so that part is tested without the CLI.
- Prompts go over stdin, so a title that looks like a flag stays text, and no shell is involved. The webview chooses the text, never the binary or its options.
- `APFEL_*` settings that could attach tools or change the prompt are removed from its environment, because the model reads text other people wrote.
- `--permissive`, because the default guardrails block ordinary engineering words such as "kill". `--temperature 0`, so the same titles give the same answer.

**Stack names** (`core/domain/stackNames.ts`, `app/composables/useStackNames.ts`):

- **PR titles are untrusted input.** Someone could write a title that tries to steer the model. It has no tools and the UI escapes its output, so the worst case is a silly name. `cleanStackName` only accepts one short line.
- **Names follow PRs, not the stack's key.** A stack's key changes when its bottom PR merges. A saved name still applies while at least half of the stack's current PRs are ones it was made from, so merging or adding a PR doesn't rename a stack.
- **Failures don't retry** until the stack's PRs change, the naming instructions change, or the app restarts, because a refused prompt would be refused again.
- **Naming instructions** from Settings replace only the style part of the system prompt. The rules for a one-line answer and for treating titles as data stay fixed. The setting is stored empty while it matches the default, so tuning the default reaches everyone who didn't change it.
- **Cost:** 75 stacks took under 30 seconds in the background, and the main thread never stalled for more than 16 ms.
- Names live in one `stackNames:<repo>` setting. They can be regenerated, so there's no migration.

## PR actions

An action in the `actions` setting is either a shell command or a prompt for an AI agent, and runs in the background or in a terminal. A run is one execution of it on one PR, kept in the `action_run` table with what it was given (folder, agent, note, items, and for a prompt in the background the commits it reads) as JSON in `input`. `core/actions/` holds the rules, and `src-tauri/src/runs.rs` the processes. The composables are the glue: `usePrActions` says what can run on a PR and starts it, for the Run menu, the command bar and the Check out button alike. `useSessionActions` goes on with an agent's session, `useActionRuns` starts, ends and cancels runs and knows their state and news, and `useRunPanel` which of them are listed and on screen. Both read the records in `workspace/runRecords.ts`. The workspace never reads from any of them.

**The PR as variables, never as text.** A command can't be sure which PR it runs on, as a checkout can be detached or on another branch. Every run gets `RVU_*` variables from `core/actions/env.ts`, and the command text runs exactly as written. A branch name is other people's text and may contain `$(…)`, but a shell never runs an expanded variable as code, so there's no injection by construction, and `"$NAME"` reads the same in every shell. The same goes for the note and the ticked comments and items (`RVU_NOTE`, `RVU_ITEMS`), and for an agent's prompt, which `core/actions/agentText.ts` puts together: in a terminal it's `RVU_PROMPT`, and in the background it comes on stdin. An agent's command also gets its session and the address of rvu's tools, from `core/agents/variables.ts`. `core/actions/items.ts` says which comments and items are listed and which start ticked. A run stores only their keys, so Run again reads them as they are by then. The one place that fills variables in as text is Copy session command, as nothing sets them outside rvu: they're rvu's own ids and paths, never other people's text.

**One way to start a run.** `workspace/runProcess.ts` starts every process, in a PTY for commands and for prompts in a terminal, or with the prompt on stdin for prompts in the background and questions. It writes the run's folder, opens the run's own address for rvu's tools and closes it when the run ends. An action's address offers the tools to report with, also to a command, which can pass it on to an agent it starts. A question's offers `answer` and the tools that only read. Sessions outside rvu, from Copy session command, share one folder with an address that's never opened. The start keeps it when it deletes old run folders, so a copied command goes on working. It knows every process that's going, actions' and questions' alike, and tells whoever started one about its agent's calls and its end. What a run means, and its news, stays in `useActionRuns` and `useAgentQuestions`.

**Where a run happens.** Where the PR is checked out, which `choosePlace` in `useRunPlace` finds, for questions too. It reads the list of worktrees anew and asks in `ChoiceDialog` when it isn't clear. For a command or a prompt in a terminal, that's when there are several. Those get no fallback to the main checkout, as an agent would then change code on whatever branch that has. Only an action that checks the PR out itself starts there. Opening a file keeps the fallback, through `folderOf`, as it only reads. A prompt in the background and a question only read too, so rvu's own copy of the PR will do (see Agents and their reports). That's where they go when the PR is checked out nowhere, and what the dialog also offers them, which it opens for a single folder that misses pushed commits as well. Nothing is fetched to ask: a folder that doesn't have the PR's head yet just isn't at the newest commit.

**Checkouts are runs too.** `builtInCheckouts` makes the main checkout and the new worktree as ordinary actions in code, around the same `checkoutCommand` that Copy checkout command uses. An action on a PR that isn't checked out has it checked out and waits for that run, as one step of its own start. It goes on once the run succeeded, in the folder rvu knows for its own two, or where git finds the PR after one of the user's. An agent that rests counts as done if the PR is checked out by then, so its session doesn't have to be quit first. Asked for again meanwhile, only the newest start goes on. Waiting starts are only in memory.

**The login environment.** An app opened from Finder gets launchd's minimal environment, which lacks what mise, nvm or `AWS_PROFILE` set up. `shell_env.rs` asks the login shell once, the way VS Code does: `$SHELL -l -i -c` prints a marker and then `env -0`, so rc-file noise before the marker is skipped and NUL separators keep values with newlines whole. It has a 10 s timeout and falls back to the app's own environment with the usual tool folders on `PATH`. Commands then run in a plain `$SHELL -c`, which skips the rc files' time on every run. That's also why aliases aren't loaded.

**A PTY for every command.** Colours, progress bars and line buffering behave as in a terminal, and both modes share one pipeline. A background run differs only in the webview: it never sends input, and it sets `GIT_TERMINAL_PROMPT=0` so a credential prompt fails at once rather than waiting where nobody sees it, and sets `GIT_PAGER`, `GH_PAGER` and `PAGER` to `cat` so output never waits in a pager for a key nobody presses. The PTY's child leads its own session, so cancelling signals the whole process group, which also stops what the command started, such as test workers. `SIGTERM` comes first and `SIGKILL` 3 s later. A prompt in the background gets pipes instead, as its agent reads stdin to the end to know the prompt is complete. Its output is kept, shown and cancelled the same way, but it has no state codes, so it counts as working until it ends.

**Rust keeps the output, and terminals attach.** Each run keeps its last 8 MiB of raw output in memory, and writes it to `<app data>/runs/<id>.log` when it ends. `run_attach` sends that backlog and then live chunks under one lock, so nothing between them is lost or sent twice, and a finished run from before a restart is read from its log. Terminals are made the first time they're shown, history survives restarts, and reloading the page loses nothing. Chunks stay raw bytes over a `Channel`, because one can end partway through a UTF-8 character. A run's ending is a global event, so it's recorded even if no terminal ever showed it. At startup, `reconcile` asks Rust what it knows: a run still marked running that Rust doesn't know was cut off, and one Rust saw end gets its real outcome. Runs read earlier leave their panels then, but not the ones just found cut off. The cap's cost: a run past 8 MiB loses its start, so an interactive program replayed from it can start in the wrong modes.

**State comes from the terminal.** Agents print how they're doing as a terminal code, `ESC ] 7501 ; state=… ESC \`, so one small reader covers every agent that does, with no adapters. `state_codes.rs` finds the codes in the output, across chunks, and `core/actions/runState.ts` says what they mean. Rust reads them rather than xterm, because a terminal exists only once its run was shown, and replaying its output would answer the program again. It keeps the last code for a reload of the page. The state isn't stored.

**Rust answers before it passes the output on.** Some agents first ask whether the terminal reads these codes (`ESC ] 7501 ; ? ESC \`), and only report if it sends the same back. In the same breath they ask what kind of terminal it is, which xterm answers by itself. If that answer came first, the agent would take the terminal for one that doesn't read its state and never send any. So `read_output` hands each chunk to the reader, which writes the answer, before the chunk goes to the terminal.

**A continued session** is a new run with the same session id, started with the agent's command to continue in a terminal. `useSessionActions` says what a run or a report offers for its session: to continue it, to show it while it's open, or nothing once its folder is gone. It may run in rvu's own copy of the PR, which stays where it is meanwhile (see Agents and their reports). `useAgentQuestions` fails a follow-up whose session is open, as two processes on one session break it. It looks for a run that's going in that session.

**Saved before it runs**, as drafts are: a run is stored and listed as running as soon as it's clear where it goes, before rvu's copy is prepared for it and its items are read, which can take long. Pressing the action again then finds it. What it was prepared with is saved before its process is spawned. If any of that fails, it ends as failed with the error. Cancelled before it has a process, it ends at once, and nothing is started for a run that has ended. A run's terminal only appears once its process exists, because attaching earlier would find nothing to attach to.

**xterm.js, one terminal per run.** It's VS Code's terminal: a stable API, a WebGL renderer, Unicode and screen-reader support, and no WASM. Each run keeps its own terminal in `terminals.ts`, so a hidden one keeps its exact state and switching costs nothing. Replaying output into one shared terminal would send a program's terminal queries' answers again and garble full-screen programs at another size. The run panel and the Actions folder's detail pane are never on screen together, so one host holds a terminal at a time, and moves its element when another takes over. Only a shown terminal holds a WebGL context, since WebKit allows about 16. WebKit's canvases can't see fonts installed only for the user, so the terminal falls back to Menlo when a canvas measures the code font differently from the page. `ghostty-web` would emulate more, but redraws every frame and is pre-1.0. It copies xterm's API, so switching later stays inside `terminals.ts` and `RunTerminal.vue`.

**Unread** follows threads: a run that ends while nobody watches its terminal, with the window focused, is news. So is a session that needs the user or finished its turn, which is only in memory, like its state. An item an agent reports is no news of its run: the Agent tab's number counts those that need the user. Looking at a report also marks the ends of its runs as read, but never a session that needs the user. `core/views/unread.ts` works out every unread dot outside the lists, threads and runs together.

## Agents and their reports

An agent in the `agents` setting is a set of shell commands, and which program is behind them makes no difference to the app, apart from the session Codex names in its calls (`reportedSession` in `mcp.ts`). `core/agents/` holds the rules, with the tools' descriptions and how a call is read in `reportTools.ts`. `useReports` keeps reports, items and the user's answers, and knows nothing of runs or questions. `reportCalls.ts` does what a tool call asks, `useAgentQuestions` keeps the questions, and `useAgentTab` puts both into the tab's list, which `core/views/agentList.ts` works out. What the tab has selected is in `agentSelection.ts`, on its own, as runs, questions and notifications all open the tab.

**What agents say is kept, not checked.** Only a call's shape is: a line that doesn't exist is stored, and its snippet says "Code not available". Everything an agent points at is a `Reference`: lines, a file, a comment or another item. Lines have no commit of their own, as the report, item or answer that holds them says which merge base and head were read.

**Items in the diff.** An item's reference can carry a mark, `showHere`, which the agent sets. It's the agent's choice, as rvu can't tell the lines an item is about from those that only explain it. `core/views/diffItems.ts` places the marked ones in the files on screen, and `files/items.ts` decides which version that is: the PR at GitHub's head, the local branch or a stack's combined diff, each a pair of commits. `followLines` takes the lines from the commits the agent read to those, the same way a comment drafted from an item finds its lines, so a report on unpushed work needs no special case. It answers where they are, that they changed, or that git can't say, and "Code changed since the report" goes by the same answer (`useCodeChanged`). Only a change git shows gets that mark, never a failed comparison. What has no place isn't shown, rather than put above the first hunk as a thread is: a thread has nowhere else in the Files tab, while an item is always on the Agent tab, and beside the wrong code it would mislead. A diff since a starting point has fewer of the file's lines, so `itemsSince` clips the items to those, and a note counts the ones left out. From there `core/views/diffComments.ts` treats a thread, a new comment and an item alike, as content with or without lines.

**The tables.** `agent_report` and `agent_item` hold one JSON document per row, under the PR's key and their own, such as `r1` and `i3`, which count up on each PR. `agent_used_key` keeps the keys of deleted ones, so an agent that remembers `i3` never reaches another item. `agent_conversation` has the questions and the chats about items. All of them go with their PR or repo. Runs are trimmed after 200 and reports aren't, so a report has its agent, session and folder itself. A run doesn't say whether it reported, as `reportOfRun` finds its report. Its exit code alone says how it ended, and a prompt in the background that succeeded without a report says that too.

**Who answers a tool call.** `mcp.rs` serves the tools on 127.0.0.1, under an address with a random token for each run. Rust only knows which run an address belongs to and which tools that run offers. It passes a call to the page and waits for the reply. `runProcess.ts` finds whoever started the run by its id, and for an action's run `useActionRuns` reads the stored run on each call. The process outlives a reload of the page, and whatever the page had in memory about it doesn't. So at startup the stored runs that were still going are known again before the first call or end is heard, and Rust closes an address by the run's id, which the page still knows then. It also means a call sees the run as it is at that moment. Codex names its session only in its first call, which may be the one that starts a report: the session is stored first, so the report has it to go on with. Any agent on the PR may change any report and item, and the user's answers stay. Questions don't outlive the page, so theirs are answered from memory, and what was left running is stopped.

**The code a call is about** is read while the agent waits: the commits the run was given for a prompt in the background, and otherwise a snapshot of the folder as it is at the call, taken when a report starts or the call points at lines. A snapshot or a fetch can be slow, and Rust gives up on a call after 30 s (`CALL_TIMEOUT`) and tells the agent to send it again, which would report the same thing twice. So the code is waited for 20 s at most, and after that the report is kept without it. The user may answer an item or delete a report in that time, so a call reads the code first, and then looks up what it changes, takes a key and saves with nothing awaited between.

**Where agents read.** In a folder of the user's, the code is what `snapshot.rs` gives: the folder's own commit if nothing is uncommitted there, or else one it makes through a temporary index, which leaves the folder, its index, stash and refs as they were. `CodeVersion.snapshot` says whether GitHub has that commit, so a push after a report from a clean folder still shows as a code change. rvu's copy of a PR is a detached worktree in the app's folder that `agent_worktrees.rs` makes. `inCopy` tells the prompt which of the two it is, as an agent may do more in rvu's copy.

**Who holds rvu's copy.** There's one per PR, so agents share it, and it only moves to the PR's head while no process works there. Nothing keeps track of that on its own: `agentFolders.ts` asks `runProcess.ts`, which knows every running process and its folder, also after a reload of the page. Runs and questions that read in it take turns, and a turn lasts until the process is known, so a push between two starts can't move it under the first. A session continued there takes none, as it leaves the copy where it is. A later run reads it at the commit it's at, and remembers that commit. Moving it throws away changes to tracked files and keeps untracked ones, such as installed dependencies. It's removed when the PR is no longer open and nothing works there, which is looked at on startup, when a PR closes and when a run there ends. A folder of the user's that can't be read is an error, and never swapped for the copy. Only a chat about an item goes on there when its session's folder is gone.

**Asking about an item** forks the session that made its report, so the answer has what the agent knew, and the session can go on working meanwhile. `planRun` in `core/agents/conversation.ts` decides between continuing, forking and starting anew. A session is only continued or forked in the folder it worked in, as it would keep that folder's rules: rvu's copy allows what the user's own folder doesn't. Only a first message forks, since after a failed one the agent may not have that session any more. A later message continues the session if the last one that ran was answered, and otherwise starts a new one, which is told the conversation so far. Messages that were stopped or never started don't count.

## Worktrees

`core/domain/worktrees.ts` holds the rules: which worktree holds a PR, and how it stands against it. `core/views/worktrees.ts` groups the Worktrees page, `adapters/git/worktrees.ts` reads `git`, and two composables are the glue. `useWorktrees` keeps every repo's worktrees, and `useWorktreesPage` the page's look-ups and cursor. Both read the workspace, which never reads them.

- **Reading them:** `git worktree list --porcelain -z`, then `git status --porcelain=v2 -z` and the last commit's date in each, in parallel. That's about 80 ms a worktree in a repo of 15,000 files. `status` runs with `--no-optional-locks`: otherwise it refreshes the index, which takes `index.lock`, and a commit the user makes at that moment would fail.
- **Counting commits:** against the head of the worktree's PR on GitHub, with the same `rev-list` as the Files tab, not against the branch's upstream. An upstream can be another branch, as `main` for a new branch, or stale until the next fetch, and the two places would then disagree.
- **When:** at start, when a checkout changes, when the window gains focus (at most every 10 s), when an action ends or an agent's session rests (they often add worktrees or commit in them), and when the page opens. A refresh asked for while one runs gets that one. Opening a file, `o w` and starting an action read `git worktree list` anew first, so a worktree made a moment ago counts, and leave the rest of the refresh to the background.
- **Matching a PR:** by branch, then a detached worktree at its head, as `gh pr checkout --detach` leaves one. A fork's PR is only matched by its head commit, on any branch, as its branch name says nothing about this repo's and `gh pr checkout` often renames it.
- **PRs the app doesn't have:** one GraphQL query per repo asks for each unknown branch's newest closed or merged PRs, an alias per branch with the names as variables. It reads `PULL_SUMMARY`, a PR without its conversation, which `PULL_FIELDS` builds on and `mapPullRequest` maps for both. Open PRs never need this, as a sync has them all. The answers aren't stored: they only label the page's rows.
- **Free to reuse** goes by when the PR closed, `closedAt`, which only the detail fetch reads. Its last update would move with a later comment. A closed PR the app has without it is read again when the page opens.

**The editor.** `core/domain/editor.ts` turns the setting and what to open into a program and its arguments, or the custom command and its `RVU_*` variables, and `editor.rs` starts it. It runs with the login environment, so the editor's command is found as in a terminal, in its own process group, so it outlives the app. Presets run the editor's own command rather than opening a `vscode://` link, because the command opens the folder's window, while a link opens the file in whichever window was used last, often another worktree's. The custom command gets paths as variables, never as text, as actions do. A command that fails within 2 s says why; one still running then is left to run.

## Files tab

`core/domain/prFiles.ts` and `fileSeen.ts` hold the rules, `core/views/fileTree.ts` the grouping, `adapters/git/localPr.ts` reads `git`, and `useFiles` is the reactive glue. Like `useActionRuns`, it reads the workspace, which only knows the tab.

- **Remote** comes from REST `pulls/{n}/files`, which has each file's patch and blob id. GraphQL's `files` only adds the viewer's Viewed state. A head's files never change, so they're kept in memory by head SHA, while Viewed is read on every load. Loading starts when the tab is shown, never in a sync.
- **Local** is `git diff --raw -p` from the merge base to the local branch's tip. The raw lines give each file's status and blob, which a patch leaves out for a pure rename. The base is the local base branch and every remote's copy of it, all passed to one `git merge-base`, which picks the newest. That's right for a stale local `main` and for a parent restacked locally.
- **Which files differ** is a blob id comparison, so it needs no fetch. **The difference itself** is `git diff <remote head> <tip>`, limited to the PR's files on either side, so a rebase onto a newer base doesn't bring in the base's changes. It and the ahead/behind count need the remote head locally. When it's missing, `git_fetch_commit` fetches that one commit from the remote that points at the repo. `--no-write-fetch-head` and fetching by id mean only objects are added. It runs in the login shell's environment, which has the SSH agent and credential helpers a terminal would.
- **The git commands** are fixed in `tools.rs`: refs are prefixed, ids checked as hex, paths come after `--` with `--literal-pathspecs`, and external diff tools and textconv are off. Output is read while the command writes it, since a large diff would otherwise fill the pipe and stall until the timeout.
- **Diffs** are drawn by `@pierre/diffs` in `CodeDiff.vue`, the only component that knows it. Patches arrive as hunks only, so `filePatch` puts a git header on them, which tells the renderer the file's name and whether it's new, removed or renamed. The settings in `codeDisplay.ts` map onto its options. Code is highlighted by `@pierre/highlights`, which is WebAssembly and needs no grammar downloads, so the CSP allows `'wasm-unsafe-eval'`. That allows compiling WebAssembly only, not `eval`. Without it, the renderer falls back to Shiki. The code font is `--font-mono` and its feature settings, set on the root, which the diffs' shadow DOM, Tailwind's `font-mono`, the markdown and the editor all read. Run terminals take the font too, but not its features, as ligatures would break their grid of cells.
- **Showing hidden lines** needs both versions in full, loaded only when asked. Remote reads them from GitHub's contents API, at the merge base and the head: the merge base, from `compare`, because GitHub's patches are against it rather than the base branch's tip. Local and the difference read them with `git cat-file` at the commits their diff compares. Each source gets its own diff instance, since the same patch can sit in different files.
- **Seen** lives where the content does. For GitHub's version of a file, it's GitHub's Viewed state, which GitHub dismisses when the file changes. A version only on this machine gets a row in `file_seen`, one per path, keyed by blob id. `pushedSeenMarks` hands those over once a push puts that blob on GitHub. Marking on GitHub is optimistic and reverts with a toast if it fails.

## Testing

- `pnpm test`: domain, sync, adapter and app logic tests. No rendered UI, no network.
- Scenarios (`tests/scenarios/`) run the real composables against a fake world: GitHub, the database and the platform, through `tests/scenarios/harness/driver.ts`. When composables are reshaped, only the driver changes.
- `pnpm test:e2e`: real GitHub. Writes go only to `pabueco/codecomms-sandbox` (`pnpm sandbox:seed`), guarded by `tests/e2e/guard.ts`. `RVU_E2E_REPO=owner/name` adds read-only checks on a real repo.
- `scripts/drive.sh`: runs JS in a debug build, in the main window or the menu bar's panel, because Tauri has no WebDriver on macOS. The driver is behind `cfg(debug_assertions)` and isn't in release builds.

## Drafts

There's one draft per thread, autosaved as you type. `planSend` is pure, and `sendDraft` saves progress before and after each step that can't be undone: `sending` before the post, `postedAt` right after it. A retry skips what's done, so a failed resolve can't post twice. A draft found in `sending` at startup means the app died partway. `reconcileInterrupted` looks for the comment on GitHub and never resends: if it isn't there, the draft becomes `failed` for the person to check.

Prompts are derived. `pendingAfterPush` compares each queued draft's saved head with the PR's head, so a push made while the app was closed still prompts. Force-pushes vastly outnumber real changes in a Graphite repo, so a new head with the same diff size counts as a restack: the prompt says so and auto-send holds.

## Key trade-offs

| Choice | Benefit | Cost |
|---|---|---|
| JSON snapshots over normalized tables | Rules and views change with no migration | Everything loads into memory at startup |
| Store `bodyHtml` | Offline rendering that matches GitHub exactly | Roughly doubles cache size; private image URLs can expire |
| Plain composables, no Pinia | One derived model, less code | Revisit if the action surface grows |
| REST probe + GraphQL detail | Idle polling costs no quota | Two API styles inside the adapter |

## Decisions

- **Stacks** are one collapsible group per role they have PRs in, listing that role's PRs flat, top of the stack first. Side branches get one small indent. Names and positions still come from the whole stack, and each role's part collapses on its own. `stackTitle(stack)` gives the placeholder "Stack #2", which shows until a generated name exists and whenever the provider is off.
- **A stack's turn** (`core/domain/stackTurn.ts`) builds on each PR's `prProgress`, which already words its status for the viewer's role. `memberTurns` adds what only the stack knows: a ready PR waits while anything under it isn't ready. A stack goes by its most relevant turn, not its least advanced PR, as a draft on top would otherwise hide feedback below. The sidebar's stack icon, the Stack tab's chips and the Overview's groups all come from it.
- **Stack views** (`core/views/stacks.ts`) take the sidebar's input, so names and order match it, and build each PR with the same `toSidebarPr`. Only `namesWaiting` differs: with everyone's PRs together, "Waiting for review" wouldn't say whose move it is.
- **Showing a stack loads it.** `SyncEngine.openMany` follows its PRs as `open` does, fetches the stale ones in the same batches as a sync, and reads signals only where none are known, since sweeps keep the rest current.
- **The Overview is a selection**, `{ kind: 'overview' }`, beside folders and PRs, so back, forward and a restart treat it like any other place. The repo it shows is a remembered setting (`overviewRepo`), as a folder's role filter is, not part of the place. Its items (`core/views/overview.ts`) are a repo's stack views the viewer is part of, plus their PRs outside a stack, built the same way, so a PR on its own reads like one in a stack.
- **Changing PRs together** (`core/domain/bulkEdit.ts`, `usePrSelection`): pure planners decide what each selected PR needs, and the composable hands each PR's change to the runner in `workspace/unconfirmed.ts` without a toast of its own: all show at once, calls still go out one at a time, each PR is read again after its own call, and one toast sums up once all have settled. A state change leaves out others' PRs, because the header only lets the author change state, and doing more in bulk than one at a time would surprise. Asking someone leaves out each PR's author, whom GitHub refuses, and anyone already asked. Each action is a control in the bar and a function in the composable; there's no registry until there are more of them.
- **Review requests** go through REST, which takes logins, as the mentionable users cached for the editor are. GraphQL's `requestReviews` wants node ids. Taking a request back is a REST `DELETE`, and Rust allows that method only on `/repos/{owner}/{name}/pulls/{n}/requested_reviewers`, so script in the webview still can't delete anything else. Picks in the reviewer menu apply when it closes, so ticking several people makes one request and the list doesn't jump while a refresh lands.
- **Labels** go through GraphQL instead, `addLabelsToLabelable` and `removeLabelsFromLabelable` with the PR's and the labels' node ids. Over REST, taking a label off would be a `DELETE` on a second path, and Rust keeps that method to one. A PR carries its labels' ids from both the open-PR list and the detail query, so taking one off never waits for the repo's list. That list is cached in settings like the mentionable users, shown at once and read again when a label menu opens, at most once a minute.
- **Reload Everything** (`Cmd+Shift+R`, File > Reload Everything) fetches now, past every interval, plus the open PR outright, since reactions and edits move nothing a poll would notice. It leaves the page alone, so an open editor keeps its state.
- **Marking a thread unread** stores `MARKED_UNREAD` in `read_marker` rather than removing the row. Without a row, threads older than adding the repo count as read, and threads with only the viewer's messages are never unread, so marking them would do nothing. It stays until the thread is opened or marked read, including when the thread is open at the time.
- **Markdown** is rendered by GitHub, so mentions, suggestions, permalinks and alerts match it, and only styled here. `github-markdown-css` stays, with its color variables pointed at the app's theme, because its own palette is tinted blue. Syntax highlighting and alerts keep GitHub's colors.
- **Non-resolvable threads:** a reply to a review summary posts to the main conversation, and a local `sent_link` moves it to Waiting. `e` on a thread that can't be resolved offers "mark done".
- **Bots:** bot review threads count as messages. Bot main-thread comments and bot review summaries don't. One setting lists extra ignored logins, and another lists bots to treat as people, such as review bots.
- **Drafts** autosave as you type, which covers "Save draft".
- **Restacks:** any head change prompts. If additions, deletions and changed-file counts are all unchanged, the prompt says "looks like a restack" and auto-send holds.
- **Team review requests** place a PR in Reviewing but don't create an inbox item. Direct requests put the main thread there. Mentions match `@login` only.
- **Pushes, resolving and large PRs:** polling only, no checkout watching. Resolve is offered when `viewerCanResolve` is true. No virtualization unless measured to be needed.
- **Yes-or-no questions** go through `confirm` in `useAppDialogs`, which returns the answer, and `ConfirmDialog` asks them all. It's mounted last in the shell, so it stacks on top of a dialog that asks. `QuitDialog` stays apart, as it also has to work on the setup and error screens.
- **Window close** hides the window and the app keeps running, runs included. Clicking the dock icon brings it back, and `Cmd+Q` quits.
- **Quitting** goes through `request_quit`, which quits at once with no runs going, and otherwise shows the window and asks. Its Quit calls `app_quit`, which stops every run first. Rust doesn't report those ends, as being stopped by quitting is no outcome: the page would record a failure and notify about it. So action runs and questions stay unfinished in the store, and the next start marks them interrupted. One the user cancelled just before is still reported. `QuitDialog` lives in `app.vue` rather than the shell, so it also answers on the setup and error screens. The standard app-menu Quit terminates the app directly, and tao gives no way to stop that, so the app menu has its own Quit instead. The menu bar's Quit goes the same way.
- **Updates** come from `latest.json` on the newest GitHub release, through Tauri's updater, which checks the signature against the public key in `tauri.conf.json`. `useUpdates` runs from `app.vue`, so a broken release can still be replaced from the setup and error screens. It looks at startup and every 6 hours, except in dev, and offers a new version in a toast to install now or later. Later holds until the next launch, or until **Check for Updates…** in the app menu asks. With runs going, Install asks first in `QuitDialog`, as quitting does. Installing replaces the app's bundle in place, then `app_restart` stops every run and starts the new version, without `--background`, which launch at login passed and the restart would otherwise pass on. Only macOS release builds have the updater: a dev build has no bundle, and installing would replace `target/debug` instead. Its permissions are in `capabilities/macos.json`, and the signature also covers the version (`requireSignedVersion`), so an older build can't be offered as a newer one.
- **Menu bar panel:** a second webview that only displays. The main webview keeps running while hidden and owns all state, so it sends the panel plain items by event, and the panel sends actions back. The panel draws them with the app's own components (`ThreadCardButton`, `GroupTree`, `GroupToggle`), which take plain props for this reason. A second engine would mean duplicate polling and two copies of state, and the panel never sees message bodies. It's an `NSPanel` through `tauri-nspanel`, because activating the app would bring the main window forward each time, and a normal window can't appear over a full-screen app. The icon only appears once the main webview asks for it, so the setup and sign-in screens have none.
- **First sync:** older messages start as read and don't notify.
- **List order:** the Inbox, Waiting, Drafts and a PR's sections are newest first, by the time shown on the card. A review request's time is when it was asked, or when the PR opened until the details arrive.
- **`gt`:** adds a "Local, no open PR" list, read from `gt state`. Its JSON isn't documented, so it's read behind a validator and fails soft. **`gt` initializes any repo it runs in, writing into `.git`, even with `--no-interactive`**, so the app only runs it where `.graphite_repo_config` already exists. It runs at most every 5 minutes, and not at all without a checkout path. No "submit stack" in the MVP, because `gt submit` has no machine-readable output.
- **Local branch details** come from `git`, counted from the commit `gt state` says a branch sits on. That commit stays put when the parent is amended, unlike the parent's branch, so a stacked branch only counts its own changes. Git doesn't record when a branch was created, so "created" is the author date of its first commit, which restacks keep. Reflogs are exact but expire, and then they're silently wrong. "Updated" is the newest commit's committer date, because amending keeps the author date, so a restack counts as an update.
- **Notifications** are a diff of derived state against a `notified` table of what was last announced. A repo's first sync records without notifying, and more than three at once become one summary. A fingerprint goes by the newest message from someone else, so the viewer's own messages never notify. An approved PR's also includes its latest approval, stage and head commit, so it announces each change once, again when approved again, and again if checks fail after a new push. A message said since the approval is described as a message and counts as a thread that needs you. The kinds turned off in Settings are filtered out after recording, so turning one back on doesn't announce old news.
- **Theme:** Settings sets the app's native appearance with Tauri's `setTheme`, and both webviews follow it through `prefers-color-scheme`. Nuxt color mode stays on `system`, so the menu bar panel needs no message of its own.
- **Settings** lives in `app/components/settings/`, one pane per topic. The panes read and save settings through `usePreferences`, and go to the composables that own a setting where changing it does more than save it. Nothing waits for a Save button: text fields go through `useEditedText`, which saves when the field is left and when the pane unmounts, because closing with `Esc` doesn't blur the field.
- **Closed PRs** stay cached for 30 days, longer if they hold a draft, so an unsent reply stays visible.
- **Platform:** built and tested on macOS only.
