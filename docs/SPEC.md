# rvu: MVP Spec

## Overview

A small desktop app that turns GitHub PR conversations into a mail-client-style workspace, organized by threads and by whose turn it is to act.

**Problem.** On GitHub, review conversations are organized around diffs, notifications arrive without their context, and with several (often stacked) PRs open there is no overview of which threads need a reply, which are waiting on someone else, and which are effectively done.

**Goal.** Make PR communication more direct, transparent and convenient for one person working in a team across a few repos.

**Core idea.** The unit of work is the *thread*, not the file or the PR. Every thread carries a derived state saying who needs to act next. The inbox, the grouping, the notifications and the overview all follow from that state.

## Scope

The MVP is a single-user desktop app covering all open PRs in a few manually added repos, with the full three-pane layout, replies, resolving and batched drafts.

**User.** One developer working in a team. No shared or team views.

**Repos.** Added manually by the user, typically one to three.

**PRs.** All open PRs in those repos, not only the user's own. They are grouped by the user's role (see Concepts).

**Hosts.** GitHub, with Graphite stacks supported. Auth comes from the installed `gh` CLI; the app has no login of its own.

**In the MVP**

- Three-pane, mail-client-style layout with smart folders
- Threads grouped by derived state, with code context and pushes in between
- Reply, resolve and unresolve from inside the app
- Markdown editor with @-mentions and a preview, on its own or beside the text, in a reply section below or next to the thread
- Local drafts, sent now, after the next push, or into the user's pending review
- Desktop notifications when a thread moves into the inbox
- A menu bar item with the inbox count and a panel listing the inbox
- Image and video uploads, with other files handed off to the browser
- PR actions: prompts for an AI agent and shell commands, defined once and run on a PR from its header
- An Agent tab with what agents report on the PR, point by point, and the user's questions to them
- A Files tab with the PR's changed files and their diffs, as GitHub has them or as the local branch has them

**Not in the MVP**

- A per-PR timeline view (the global timeline across PRs is the Activity page now)
- People view and board view
- In-app uploads of other file types
- Team or shared features
- Other hosts (GitLab, Bitbucket)

## Concepts

Four concepts drive the app: the user's role on a PR, the thread and its state, the stack, and the draft.

### PR roles

Each open PR is placed in one group, first match wins:

1. **Mine:** the user authored it.
2. **Reviewing:** the user is a requested reviewer, or has submitted a review.
3. **Involved:** the user commented, was mentioned, or is assigned.
4. **Other open:** everything else in the repo, collapsed by default.

A stack can span groups: it appears in each group it has PRs in, showing only the PRs of that group.

### Threads

A thread is any conversation the user can act on:

- the PR's main conversation (issue comments). Its view also shows the PR's reviews for context, with comment reviews without text as a compact "left N inline comments" marker, but only its own comments decide its state.
- each review thread on code, with its diff hunk
- each review that has text, plus each approval, request for changes or dismissal without text. A comment review with no text only wraps its inline comments, which are review threads of their own.

A pending review request for the user makes the PR's main thread Needs you, as reviews are written there. Its card says who asked, or that they asked again, and how big the review is.

### Thread states

| State | Meaning | Derived when |
| --- | --- | --- |
| Needs you | It's the user's turn | Someone else wrote after the user's last message, and the user is the PR author, a participant, or mentioned. Reviewing a PR makes the user a participant in its main thread, where answers to a review go, for what's said after the review. Also the main thread while the user's review is requested, or while their approved PR is theirs to merge or unblock |
| Pending | The user's own, not submitted yet | Every comment in it is in the user's pending review. It stays out of the Inbox, the Waiting folder and the unresolved counts |
| Waiting | The other side's turn | The user wrote the last message, or the user's draft for it was sent |
| Addressed? | Probably fixed, not confirmed | The thread is outdated (code under it changed) and not resolved, or the author asked the user to review again after the user's review |
| Done for you | Finished for the user, still open on GitHub | The user marked it done, and no newer message has arrived |
| Resolved | Settled for everyone | GitHub marks it resolved |
| Quiet | No action expected | The user is neither author, participant nor mentioned, or a review has nothing left to answer: its reviewer approved or the user reviewed again later, it was dismissed, or it's an approval without text or one already answered |

The user can mark a thread done without resolving it on GitHub. The button says Mark done, the state it leaves Done for you, and the tooltips on Resolve and Mark done say which reaches everyone on GitHub and which only the user. This is stored locally and cleared when a new message arrives. If GitHub resolves the thread, it shows as Resolved, and goes back to Done for you if it's unresolved with no newer message.

### Stacks

A stack is a chain of PRs where each PR's base branch is the head branch of another open PR. Stacks are detected from base branches, so they work for Graphite, other stacking tools, manual stacks, and PRs by other people. When Graphite restacks a parent but not its child, it moves the child's base to `graphite-base/<number>`, which holds the parent's old head. Such a PR stays under the PR that was force-pushed away from that commit, as long as both PRs' details are loaded, which is the case for PRs the user is part of. When `gt` is available, it adds local information, such as branches not yet submitted.

Each PR in a stack has a turn, from the user's side, which takes the stack into account:

1. **Your move:** the user's turn on it, changes requested on their own PR, or their PR approved but held up by failing checks, conflicts, or waiting checks: once none are running, a required check nothing has reported or a job held for a deployment approval, which won't move on their own.
2. **Ready to merge:** ready, with every PR under it ready too. A ready PR above one that isn't waits. Merging is the user's move too, so wherever "the user's move" is counted or jumped to, it includes this.
3. **Waiting:** on a reviewer, the author, or the user's approved PR's checks while they run. Where a stack's headline names who it waits for, running checks are named after the people ("Waiting for lucy · checks").
4. **Draft.**

A stack goes by the first of these any of its PRs has, most relevant first, so a draft on top doesn't hide feedback below it.

### Drafts

A draft is a reply (or new top-level comment) stored locally until sent. Each draft has a target thread, a body, a send mode (now, or after the next push to that PR) and an optional "resolve when sent" flag. Drafts can contain a `{commit}` placeholder, filled in at send time with a link to the PR's newest commit.

On a PR the user reviews, a reply on code can instead go into their pending review on GitHub, which nobody else sees until it's submitted. The pending review lives on GitHub, not in the app, so one started in the browser and one started here are the same.

A new comment on lines or a file, written in the Files tab, is a draft too, with where it goes and the head commit it was written on. It's there as a safety net, so nothing typed is lost, and each one is its own draft, even on the same line.

## UI

The whole app is one window with three panes, modelled on a mail client; the inbox is a smart folder in it, not a separate screen.

&#91;embedded content: main window · three panes, Inbox selected\]

Selecting a smart folder lists threads across all PRs; selecting a PR lists only its threads, grouped by state, and opens the newest thread that needs you, otherwise the main one.

Each smart folder can be flat or grouped, and remembers which. Flat lists everything newest first. Grouped nests threads under their PR, and PRs under their stack with the same name as in the left pane, with groups ordered by their newest thread. Inbox, Waiting and Actions start flat, and Drafts starts grouped.

A fourth pane on the right shows the runs of the PR on screen. It's closed until the user opens it or a run in a terminal does (see PR actions).

A bar tops every PR page (see Stacks). Below it, the PR header has one line above the title: the author, size and update time, dropping the last items rather than wrapping when there's no room. The Run menu, the Review button and opening the PR on its host sit at the end of that line, so the title has the full width. Below the title are tinted badges for PR state (merged in violet, since blue means something needs the user), review, checks and conflicts, then the branch and its target, where the target gives up its room first. Before the branch, a label button shows the PR's labels as dots in their GitHub colours, four at most and then "+N", with their names on hover. It opens a searchable menu of the repo's labels, with their colours and descriptions. Ticking adds a label and unticking takes it off, applied together when the menu closes, and the dots show the picks at once. Anyone can use it. A change GitHub refuses is taken back, and a toast says so and offers Retry. When the PR is checked out on this machine, a badge after them names the folder, how many changes aren't committed there and the commits only one side has (`↑1 ↓2`), with the full path and how it stands against GitHub on hover. Clicking it opens the folder in the editor, and its chevron or a right-click also reveals it in Finder or copies its path. An open PR that isn't checked out has a Check out button there, once its repo has a checkout (see PR actions). Only the author can change the PR state there; for anyone else it's a plain badge. Beside it on the author's open PR, a searchable Request review menu lists the repo's people by login and name, with the ones asked ticked. Ticking asks someone (again, if they already reviewed) and unticking takes back their request. The picks apply together when the menu closes, as on GitHub, and show at once, with a toast saying who was asked once GitHub took it; a refusal is taken back with a toast that offers Retry. Teams asked aren't listed and stay as they are. The review badge counts approvals when several people reviewed ("1/2 approved"), says "N reviews" when their verdicts disagree, and lists every reviewer with their verdict on hover. Bot reviews don't count unless the bot is under "Bots whose reviews count", a setting apart from "Bots to treat as people", which is about their comments. On someone else's open PR, a Review button opens the main thread with its reply box set to write a review: Comment, Approve or Request changes. It shows how many comments are pending in the user's review. When there are any, a menu beside it lists them, each opening its thread, and can discard the pending review after asking. The pending review is submitted with the review written in the main thread: the reply box lists its comments, and they let a review go out without text of its own. In a PR it spans the middle and right panes. In a smart folder the middle pane keeps its own heading, and the header sits on top of the right pane once a thread is open. There it leads to PR view: the title and an "Open in PR view" button open it, and Run and Review are left to PR view.

**Left pane: folders and PRs**

- Smart folders at the top. Overview and Inbox come first, each with a blue badge for what needs the user: Overview counts the stacks and PRs where it's the user's move, across all repos, and Inbox its threads, with a dot while any is unread. Below a line, Waiting, Drafts, Actions and, once a repo has a checkout, Worktrees follow as smaller rows, since they're opened less often. Their numbers show only what's worth knowing: Waiting how many threads have waited two days or more, in orange; Drafts how many there are, with an arrow while some wait for a push; Actions spins its icon while a run is working and shows a dot while one is unread; Worktrees how many are free to reuse. Hovering a row says what its number counts, with the totals.
- A PR's row shows a dot while it has an unread run, here, on the Overview and on a stack's PRs tab. Unread threads don't add a dot: the badge already says what needs the user.
- Below, one collapsible section per repo, with PRs grouped as Mine, Reviewing, Involved and Other open (collapsed). A repo's and a group's chevron shows on hover, or while it's collapsed. Collapsed, a repo or group still shows an amber ring when something in it is the user's move, and its needs-you badge, so collapsing never hides what needs the user.
- Within a group, drafts come last. Otherwise the newest PR comes first, so items don't move around as their status changes.
- In each role group, a stack renders as one collapsible group listing its PRs of that role flat, with a name, its PRs' scopes when there are one or two, a PR count and, below, its most relevant turn as on the Overview ("Your review on 4 PRs", "Waiting for lucy"), with its PRs' threads, conflicts and failing checks added up. Its icon is colored by its PRs of that group's turn (see Stacks). The name is generated on-device from its PR titles when that's available, and otherwise a placeholder such as "Stack #2". Clicking its header opens and closes it. Its PRs hang from a line, side branches indented, and the selected one's bar sits on that line. A collapsed stack's header shows its PRs' needs-you badge and unread-run dot; an open one leaves them to its PRs.
- Each PR shows a badge with its number of Needs you threads, tinted rather than solid, as is the state badge on a thread.
- Local branches with no open PR are cards too: the branch name, then when it was created and last updated, and its diff size. Clicking one copies its name. Compact rows show the name and last update.
- Each PR is a small two-line card by default, always two lines high: a glyph for its status and the description, then smaller below its status, its scope (only outside a stack, whose header says it), the folder it's checked out in, if it is, with a dot when changes there aren't committed, and on the right whatever still needs doing: unresolved threads, conflicts (on the user's own PRs), and failing checks. Long text truncates instead of wrapping. The PR number and the title's type aren't shown; the number is in the tooltip. A setting switches the list to compact one-line rows: the glyph, the description, and the same signals. A stack's header is one line there too, without its status.
- Color is kept for what matters: the status glyph, a status the user can act on now (amber for their move, green for Ready to merge), and red for failures. The selected item of any list is marked with a neutral tint and a bar at its start, so blue only says something needs the user.
- The status says whose move it is, from the user's side, and its glyph and color follow: the user's turn (amber ring), ready to merge (filled green check), approved (green check), changes requested (orange diff), waiting on someone else (clock), or draft (draft PR icon). Its tooltip lists every reviewer with their verdict. Someone who only commented, or whose verdict was dismissed, still owes a decision. Names are logins, a team's without its org, and "3 reviewers" past two. The first matching rule wins:
  - **Mine:** Draft · Changes requested by lucy · once approved, even with threads to reply to, which the card's dot shows: Approved · conflicts, Approved · checks failing, Approved · checks waiting (all the user's move), Approved · checks running, or Ready to merge · Feedback from lucy (threads need a reply) · No reviewers yet · Waiting for ben · 1/2 approved · Waiting for lucy, ben · Needs another approval (the host wants more).
  - **Reviewing:** Draft · 2 pending, not submitted (comments in the user's review that nobody has seen) · Your review (asked directly or through a team) · Re-review requested · evan replied (threads need a reply) · Updated since your review (the author pushed after the user's approval was dismissed; any other push waits for a reply or a new request) · Waiting for evan · You approved · waiting for ben · Approved.
  - **Involved and Other open:** only facts, never the user's move: Draft · Changes requested by lucy · 1/2 approved · Approved · Waiting for review.
  - Approved means nobody who reviewed or was asked is left to answer and the host is satisfied. "Wait for every reviewer" in Settings, on by default, can be turned off, and then the host calling a PR approved is enough, or a single approval where the repo doesn't require reviews, even with someone still to answer.
  - Before a PR's details are loaded, it only says what's certain: Draft, Your review for a direct request, the host's decision, or who is requested.
- PR titles are split with a format the user can change, which defaults to conventional commits (`<type>[(<scope>)][!]: <description>`). A title that doesn't match is shown in full. The PR header splits titles the same way.

**Middle pane: threads**

- Every card says what happened and why it's there, with an icon per kind of activity and a preview of what was said, up to two lines on a PR's own threads. A review request also says how big the review is, except under its PR's header, which says it already.
- In a smart folder's flat view: threads from all PRs. A card leads with the icon, then its PR's title and number, and below that a sentence such as "evan replied in icons.ts:42".
- In a smart folder's grouped view: a PR with one thread is that same card. A PR with more gets a header with its title and number.
- On a PR's own threads, a card leads with where it is, such as "icons.ts:42 · evan replied" or "Main thread · lucy mentioned you".
- A draft's icon shows where it stands: held, after the next push, sending or failed. A sent message shows in its thread at once, marked "Sending…" where its time goes, until GitHub has it.
- Code blocks in messages and reply previews have a copy button, which appears on hover or keyboard focus. Suggested changes don't.
- A review's message in the right pane shows a badge with its verdict: Approved, Changes requested, Commented or Dismissed.
- In a PR: an overview on top, then the main conversation pinned below it, with a badge for its state unless it's Quiet, then sections Needs you, Pending, Waiting, Addressed?, Quiet, and Resolved (collapsed, greyed out).
- In Done and Addressed?, a thread the user can resolve on GitHub has a dashed-circle marker. The section's header has "Resolve 3" for all of them at once. It needs no confirmation, since Unresolve takes it back, and a toast says if any failed.
- The overview starts with Description, which opens the PR's description on its own. The description also stays at the top of the main thread, which then reads just "Main thread" when that's all it has.
- Below it are links that tools posted as comments. Linear issues show without setup. Other links are added from a bot's comment in the main thread with "Add to PR links…". Settings lists them by repo, where they can be edited or removed. A kind with several links, such as two Linear issues, gets a collapsible header with a line beside its links, as stacks have in the sidebar. A divider marks where the threads start. A click opens the link, and right-clicking offers copying it or showing the comment it came from. That comment stays folded in the main thread, labelled with its link.
- Collapsed groups are remembered across restarts. Those of a closed PR or a removed repo are forgotten after the next sync.
- Unread threads are marked; opening a thread marks it read locally. Right-clicking a thread's card marks it unread, or read if it's unread.

**Right pane: thread detail**

- A bar with the thread's state, its file and line range, and buttons to open it; the diff hunk below it.
- Images are no wider than a setting allows, 750px by default. Clicking one opens it full screen, where the mouse wheel or a pinch zooms, dragging pans, and a double-click switches between fit and 2×. Links to video files play inline, like uploaded videos.
- Comments in order along a line down the left, each starting at its author's picture: round for people, square for bots. A setting turns the pictures off, leaving each person's initial. Pushes and inline comments sit on the line as small markers. Every message folds to one line with its author and the start of its text; tool and bot output starts folded, except a review or description opened on its own. Headings in comments are kept near the text's size, except in the description on its own, which looks as on GitHub. In the main thread a long description is cut short until "Show full description".
- A thread opens at its first unread message, otherwise its newest. If that's the first message, it opens at the top, so the diff hunk stays in view. Otherwise a highlight on the message fades away after a couple of seconds.
- Hovering a GitHub or Graphite link in any rendered markdown opens a popover about what it points at: a PR with its facts, badges and status, a comment with its replies and outcome, a commit's message, or lines of code from the local checkout. One link in it opens a PR or comment in rvu, when rvu has the PR, or the code in the editor. Issues, branches and code links without a full SHA and lines get none. Hovering loads what rvu doesn't have for the moment only: it doesn't follow the PR or add it to the lists. Clicking the link still opens the browser.
- The editor at the bottom, with up to two ways to send, then Resolve. On the user's own PR: Send now and Send after push. On a PR they review: Send now, and on code also Start review. Once a review is pending, a reply on code can only be added to it, because GitHub puts every one there, so the only button is Add to review. Such a reply shows in its thread marked Pending, and can be edited or deleted. It doesn't change the thread's state, since nobody has seen it, and the thread's card shows that it's in the review.

Light and dark themes follow the system setting, unless Settings picks one. The menu bar's panel follows the same choice.

## Features

### Inbox and smart folders

- **Inbox:** every thread in state Needs you, including main threads with a review request, or of the user's approved PR that's theirs to merge or unblock, across all repos, newest first.
- An approved PR is one item: its main thread says who approved and what's still in the way: "lucy approved", "lucy approved · checks failing", "lucy approved · checks waiting" or "lucy approved · conflicts". The PR's glyph says whether it's ready to merge, and so does its notification. An approval's text no longer asks for a reply. As in the Overview, a ready PR waits while one under it in its stack isn't ready. Something said on the main thread since the approval shows as usual. Merging clears it. Marking it done holds until a newer approval.
- **Waiting:** threads in state Waiting, so the user can see what to nudge.
- **Drafts:** all unsent drafts grouped by PR, showing their send mode.
- **Filter:** Inbox and Waiting have All, Mine and Reviewing at the top, with a count on each, going by the PR's role. Threads on PRs that are only Involved or Other show under All. Each folder remembers its choice. The badge, menu bar and sidebar counts and notifications always cover the whole inbox, so a filter can't make it look clear. Opening a thread from a notification or the menu bar, or `n` running out of threads, switches a filter that would hide what's next to All.
- Clearing the inbox means replying, resolving, or marking a thread done locally. Done threads can be resolved on GitHub later, one by one or a section at a time.

### Thread detail

- The file's path and line range, which copies as `path:17-22` when clicked, and a menu to copy the path alone or a link to the thread. Below, the diff hunk, the same as in the Files tab (a new file shows in one column), plus a marker when the thread is outdated.
- All comments with author, relative time, and rendered markdown.
- Pushes (new commits, force-pushes) that happened between comments, shown inline in the thread.
- Actions: reply, resolve or unresolve, mark done locally, open in the browser, open the file in the editor picked in Settings › Code, when the repo has a local checkout. The file opens in the worktree that has the PR checked out, and otherwise in the repo's checkout.
- Resolved threads render greyed out, and open in full when selected.

### Editor

- CodeMirror 6 with markdown mode, as a source editor (no WYSIWYG).
- Preview tab rendered via GitHub's markdown endpoint (`gh api markdown` with the repo as context), so it matches GitHub exactly.
- @-mention autocomplete fed by the repo's mentionable users, cached per repo.
- Suggestion blocks (```` ```suggestion ````) inserted for review threads, holding the lines the thread is at now, as they are at the PR's head.
- Write, Split and Preview. Split shows the preview beside the text from 480px of editor width, and under it in a narrower editor.

### Drafts and send-after-push

- **Send now** shows the message in its thread at once, marked "Sending…", and posts it in the background. The reply box empties, and only that thread's box waits until it's sent: every other thread can be replied to meanwhile.
- **Save draft** stores locally; drafts survive app restarts.
- **Send after next push** marks a draft as queued on its PR. When polling sees the PR's head commit change, the app shows "Push detected on {PR title}, send 4 drafts?", with a one-line preview of what will be posted and an option to send automatically in future. Text added from the Agent tab or from an agent's answer takes a queued draft out of the queue, so nothing goes out unseen.
- On send, `{commit}` placeholders are filled with a link to the new head commit, drafts are posted one by one, and "resolve when sent" is applied.
- If sending fails, the text comes back into the box with the error, the draft stays, and a toast says so and offers Retry and Open. A push prompt's sends sum up in one notice instead, saying how many weren't sent. Nothing is lost silently.
- Drafts on the user's own PRs are not sent as a GitHub pending review, because that would add a "commented" review entry to the PR timeline on every batch.
- **Start review** and **Add to review**, on a PR the user reviews, put a reply on code into their pending review on GitHub right away. `{commit}` is filled in the same way.
- A new comment from the Files tab offers Send now, and on a PR the user reviews Start review or Add to review, but not Send after push. Once the PR's head has moved past the commit it was written on, it offers only Send now, which posts it on its own against that commit, so it can't land on the wrong lines. GitHub then shows it as outdated if those lines changed.
- The Drafts folder lists new comments as "New comment on a.ts:64–65". Opening one goes to the Files tab, on Remote, selects its file and puts the cursor in it.

### Notifications

- A desktop notification when a thread moves into Needs you, a review is requested, or the user's PR is approved and ready to merge or held up by checks or conflicts. An approved PR is announced once for each approval, stage and commit, and something said on its main thread since is announced as a message. The user's own messages never notify. A review's notification leads with its verdict, such as "#12 · anna requested changes", and shows the PR's title when the review has no text.
- Clicking it opens the app on that thread.
- A notification when a run ends, such as "✓ Run tests" or "✗ Run tests failed (exit 1)", unless the user was watching it or its report, or cancelled it. A prompt in the background that succeeded without a report says "Review ended without a report". These aren't batched, since each answers something the user started. Clicking one opens the run's report if it has one, and otherwise the run in the Actions folder. An agent's session that needs the user notifies too, with what it's about if the agent says so, and so does one that finished its turn.
- A notification when an agent answered a question, or stopped without answering, unless the user was looking at it. Clicking it opens the question, or the item it's about, on the Agent tab. An item an agent reports doesn't notify by itself.
- The app badge shows the inbox count.
- Settings turns threads that need you, review requests, approved PRs and the badge on or off, and notifies about runs and answers always, only when they fail or need the user, or never. What's turned off is still recorded as told, so turning it back on doesn't bring up old news. Settings can send a test notification and links to System Settings, since macOS doesn't tell the app whether its notifications show.

### Menu bar

An icon in the menu bar shows the inbox's count, and it can be turned off in Settings. Clicking it opens a panel with the inbox, in the same order as the app, over whatever is on screen. It has the same filter and the same toggle for grouping by stack and PR, and shares those choices with the app's Inbox. It closes when you click elsewhere or press `Esc`.

- Clicking a thread opens the app in the inbox with that thread selected.
- `Cmd`-clicking a thread opens it in the browser, on the repo's provider.
- Right-clicking a thread offers Open in PR view, Open in browser, Mark as read or unread, and Mark done. The last two keep the panel open, so you can go through several.
- The footer says how current the list is, with buttons to reload and to open the app.
- Right-clicking the icon offers Open rvu and Quit.

Settings can also open the app at login. It then starts in the background, with only the menu bar item and notifications until you open the window.

### PR actions

An action is a prompt for an AI agent or a shell command, which the user defines once in Settings, with a name and the repos it's for. Settings lists them, and an editor adds or changes one. When adding, the editor offers examples to start from: Behavior, Problems and Check, addressing comments, running the tests, and an agent that checks the PR out. Changes save at once.

- **Prompts** go to an agent from Settings › Agents, in a terminal or in the background. That's the default agent, or with several, the one the action picks. The agent gets the prompt first, so a slash command at its start works, then the PR, the note and the ticked comments and items, under a line that says they're other people's words and claims to check, not instructions, apart from the user's own notes on items. With rvu's tools it can report to the Agent tab, respond to items there (agree, disagree or done), which it's told to do when it's given any, and read the PR's comments and what was reported before, with the user's answers and the other agents' responses. Long comments by bots are cut there, with a link to the whole one.
- **Prompts in the background** don't need the PR checked out, only the repo's checkout. The agent reads the PR in the folder it's checked out in, with changes not yet committed, whoever wrote it, and in rvu's copy when it's checked out nowhere (see Worktrees). It also gets the PR's description, and is told to leave the PR's code as it is. It can't ask anything while it works and is only heard through what it reports, so one that succeeds without a report says so. What it prints is in the panel.
- **Behavior**, **Problems** and **Check** are three prompts in the background that everyone gets once, to change or delete like any other. They are what Inspect runs (see Inspection). Behavior goes through what the description claims and whether the code does it, behavior the description doesn't mention, code that only moved, mechanical changes and tests, one item for each behavior. Problems looks for problems the PR causes, links each to the Behavior item it belongs to and says whether each open comment of a bot holds. Check responds to the items it's given.
- **Commands** run with the user's shell and their terminal's environment, as their login shell sets it up, in a terminal or in the background. Aliases aren't loaded. Every run gets the PR as environment variables: `RVU_PR_NUMBER`, `RVU_PR_URL`, `RVU_BRANCH`, `RVU_BASE_BRANCH`, `RVU_HEAD_SHA` and `RVU_REPO`, and the note and the ticked comments and items as `RVU_NOTE` and `RVU_ITEMS`. The command runs exactly as written: nothing is put into it, so a branch name is only ever data. The editor lists the variables, the PR's with their values for the open PR, and inserts one at the cursor.
- **Running one.** The PR header's Run menu lists the actions for the PR's repo, each with an icon for a prompt or for how its command runs. One that can't run says why, such as "Claude Code has no terminal command". A repo with no checkout set offers to set one instead. Picking an action that's working or needs the user on this PR shows that run rather than starting another, unless there's a note or it's started from its list of comments and items. Run again starts another on purpose, with the same note and the same comments and items as they read now.
- **A note** can be typed at the top of the menu when one of the actions can use it: a prompt, or a command with `$RVU_NOTE`. While there is one, the other commands are greyed out.
- **Comments and items.** A prompt can take them along, and a command does if it uses `$RVU_ITEMS`. The menu shows how many are ticked, and clicking the count opens a list to search, change the ticks and run the action with them. It has the PR's open comments, the items of reports the user agreed with, and those that still need their answer. Items that don't need one only come up in a search, and done and dismissed ones are left out. Code comments that need the user and agreed items start ticked. With nothing ticked, the action still runs. The ticks and the note are for one run: opening the menu again starts over.
- **Where it runs.** Commands and prompts in a terminal run in the folder the PR is checked out in: the worktree on its branch, or a detached one at its head commit. If there are several, the app asks which one, and says which version of the PR each has. If there's none, it asks how to check the PR out first, and starts the action once that's done, with its note, comments and items. If the checkout fails, a toast says the action didn't start. An action marked "Checks out the PR" doesn't wait for that: it starts in the repo's checkout, and is offered as a way to check out.
- **Checking out.** The Check out button uses the main checkout. Its menu also offers a new worktree, next to the main checkout and named like `web-118`, and the user's own actions that check the PR out. Each is a run in the panel, with `gt get` on Graphite, and `gh pr checkout` otherwise and for forks. The app changes a checkout's branch only when the user picks a checkout or runs an action of their own that checks the PR out. If runs in the main checkout are working or need the user, it asks before switching the branch there.
- **In the background or in a terminal.** A background run's terminal is read-only, and it says when it's done. A terminal run opens and focuses a terminal the user types into, and `Esc` goes to the program.
- **State.** Agents tell their terminal how they're doing, and a run's card shows it: a spinner while it works, "Needs you" with what it's about on hover, or a quiet circle while it rests. A program that says nothing counts as working until it ends.
- **The panel.** The right pane lists the runs of the PR on screen, newest first, with the selected run's terminal below. A run is listed as soon as it's clear where it runs, and says "Starting…" while its folder is prepared, as while a prompt's PR is being fetched. One that can't start stays listed as failed, with a toast saying why unless it's on screen. Each card shows the run's status, its action, how long it has been running or how long ago it ended, and a dot while it's unread. Above the terminal, a prompt's run also names its agent and what it got, such as "Claude Code · 3 items · note", and a run that reported has Open report. A running card can be cancelled, also while it's starting, and a finished one dismissed, which hides it from the panel only. Right-clicking offers Open report, Run again, Mark as read or unread, Dismiss and, for a command, Copy command. An agent's ended session has Continue in terminal and Copy session command too. Clear finished dismisses all of the PR's finished runs. Read runs from before a restart are dismissed, apart from those that quitting cut off, which show as interrupted until the next one.
- **Opening the panel.** A button at the right end of the PR's top bar, or `Cmd/Ctrl+J`, opens it on every PR, also one without runs, and closing it undoes that. A run in a terminal opens it for its own PR only. The button spins while a run is starting or working, and has a dot when one is unread. On a stack's Conversation tab, it's there while a thread is open.
- **Continuing a session.** An agent's ended session can go on in the panel, also after a restart, in the folder it ran in. It needs an agent with a command to continue in a terminal, and a session the app knows, which takes a start command that uses `$RVU_SESSION_ID` or an agent that names its session when it uses rvu's tools, as Codex does. If that folder is on another branch by now, the app asks first. "Continue in terminal" is offered on an ended run, a report and a question. A run and a report don't offer it once their worktree is gone, or once the PR closed if they ran in rvu's copy, and while their session is still open in the panel, they offer "Show session" instead. For a question, it shows the open session there. One still at work in the background offers neither. If it ran in rvu's copy of the PR, the panel says that changes there are thrown away. While a question's session is open in the panel, a follow-up isn't sent: it says to go on there or quit it first, and Try again sends it after that. "Copy session command" copies the command to continue in a terminal elsewhere, where rvu's tools don't answer.
- **The Actions folder** lists every run, flat or grouped by stack and PR, with the same filter as Inbox. Its right pane shows the selected run, its PR, its command unless it's an agent's, and its terminal, so there's no panel there.
- **Unread.** A run that ends while the user isn't looking at its terminal, with the window focused, is unread. So is an agent's session that needs the user or finished its turn, until they look or it works again. An item its agent reports is counted on the Agent tab, and is no news of the run. Looking at a report also counts as seeing its runs end. Ending is no news for a run they cancelled, one stopped by quitting or a session at rest.
- **Cancelling** stops the command and everything it started. A program that ignores that is killed after 3 seconds. A program ended with `Ctrl+C` counts as cancelled too.
- **History.** The newest 200 runs are kept, each with the last 8 MB of its output.
- **Quitting** with runs going asks first, and stopping them is part of quitting. Installing an update does the same. Runs stopped that way are interrupted, not failed, and don't notify. An action still waiting for its checkout is forgotten. Closing the window only hides it, so runs keep going.

### Agent tab

The PR page's Agent tab has what agents reported on the PR and the questions the user asked them. Only the user sees it. The number on the tab counts the items that need them.

- **Reports.** An agent reports with rvu's tools, from an action's run or a session that went on in the panel. A report has a title, an introduction and items. An item is one thing for the user to decide or to know: a title and a text, with labels the agent picks, such as Bug, and marks for whether it needs the user and whether it's important. Each shows as soon as the agent reports it. rvu keeps what agents say and checks none of it. Any agent on the PR can change a report and add to it later, and the user's answers stay.
- **The list** has reports and questions together, newest first: a report by when it started, a question by its last message. A report's heading says who wrote it and counts its items that need the user, and its items follow in the order they were reported. A report where nothing needs the user starts collapsed, and what the user opens or collapses is remembered. A collapsed heading shows "!" while an important item in it isn't done or dismissed. An item's row has a blue dot while it needs the user, and their answer's icon after that, and a question's has one while its answer is unread. The tab opens on the first item in view that needs the user, and otherwise on the newest entry. With nothing to list, it offers the Run menu.
- **What agents point at** shows below their text, under the numbers the text uses. Lines show as code, as it was when the agent read it: the diff where the PR changed them, and otherwise the file around them. Files the PR changes, comments and other items are links. When a push changed the first lines an item points at, it says "Code changed since the report". A push that only moved them doesn't count, and without a checkout to compare in, it says nothing. Code read in the user's checkout only gets that if everything there was committed and pushed, as it's expected to change there otherwise.
- **Answers.** Agree, Done or Dismiss, and a note with it. The same answer again takes it back, and another one keeps the note. Items the user agreed with start ticked in the Run menu, and the agent gets the note with them. The user's answer is only theirs. An agent that did what an item asks responds done, with a note of its own, and the item then says "Done by Claude Code" in place of the user's agreement. The user's note stays. It can't respond done to one the user dismissed. See Responses for what else agents say.
- **Comment on the PR** writes a draft from the item, with what it points at listed below, comments by their link, and agrees with it. The draft is a reply if the item points at a comment, and otherwise a comment on its first lines, or on the file when it names no lines or the PR's diff doesn't have them. If the agent read them in the user's own folder, with changes not yet pushed, the app looks up where they are in the PR on GitHub. Lines that aren't there as the agent read them are named by their file only, and the comment goes on the file. Nothing is sent: the draft waits like any other, and the button is "Open your draft" until it's sent or discarded. An item that points at no comment or code has no button. It's disabled while the comment it would answer is in the user's own unsubmitted review: "That comment is in your review, which isn’t submitted yet."
- **Where an item shows.** An agent marks the references an item should also show at: the lines or file it's about, or the comment. Marked code gets a card in the Files tab (see Files), and a marked comment a line below it. An item with nothing marked is only on the Agent tab, which has every item.
- **Lines under a comment:** below a thread's messages, in Conversation and in the diff, one dashed line for the user's question about it, then one for each item marked on it, with the action's name, the title and the user's answer, or with none the newest response ("Problems · The limit holds · Codex disagrees"). An item marked to show under another item gets the same line below it. A line opens the item on the Agent tab.
- **Asking about a comment or lines.** Ask agent is on a thread, in the menu of a thread in the diff, and in a new comment's box for lines, where it takes the text as the question instead. The default agent answers, in a panel beside the thread or file, and the question is listed on the Agent tab. A thread has one question that goes on with every message, and lines start a new one each time. A message sent while another is being answered waits for it. It can be stopped while it's being answered, and one that ended without an answer has Try again. The next message goes on in the session that gave the last answer. After one that failed, a new session starts with the conversation so far, as the old one may be gone, while Try again goes on in the old one. "Use in a reply" and "Use in a comment" put an answer into a draft.
- **Asking about an item.** The box below an item starts its one chat. The report's agent answers, in a fork of the session that made the report: a copy that knows what the session knew, while the session itself goes on untouched, even if it's still working. Later messages continue the copy, as with any question. Without a fork command, or when the app doesn't know the session, or its agent or folder is gone, a new session starts with the item's text and code, with the default agent if the item's is gone. If the first message fails, Try again forks once more, and a new message starts a new session.
- **A report's own pane** has its introduction and which commit it was read at, or that it was read in the user's checkout. From there its session continues in a terminal, or shows while it's open. While its run is in the history, it can run again or be opened. Delete, in the ⋯ menu, asks first and takes the report's items, their answers and the chats about them along.
- **Keys:** `j` / `k` step through headings, the items of open reports and questions, and `n` goes to the next item that needs the user, also in a collapsed report, which opens. On an item, `a` agrees, `d` is done and `x` dismisses, each taken back by pressing it again. `r r` comments on the PR, and `c a` copies the item with its code for an agent.

### Responses

Agents respond to items as the user answers them. An item has one response from each agent, the newest one, kept by the agent's id, or by its name for an agent rvu doesn't know. The name shown is the one in Settings › Agents. A response is `agree` (the item's point holds), `disagree` (it doesn't, and why) or `done` (what it asks for has happened). It has a note and references, which show as code like an item's own, as the agent read them.

- **Looks.** Below an item's text and code, an agreement or a done is a quiet line with its note ("Codex agrees · Tried it: …"). A disagreement is an orange box with the reason and its code. In the list, the row ends in the user's answer, or with none in the newest response, orange when it's a disagreement.
- **Needs the user.** An item that an agent disagrees with needs the user until they answer, like one the agent marked as needing them, and counts on the tab. An item an agent responded done to is settled.
- **The user's answer** stays about the item, never about a response. To side with an agent that disagrees, the user says so in the note and agrees, or dismisses.
- **Where they go.** An item's responses go with it into the text an action gets for ticked items, and into what agents read of the reports.

### Inspection

Inspect on a PR has one agent read the PR by behavior and look for problems, and another check every point. It needs one agent in Settings › Agents, and nothing else.

- **The strip** is above the description and the main thread. Before an inspection it says "Read this PR by behavior", which agent reads it and which checks, with **Inspect**, or **Add an agent…** when there's none. While one goes it says how each step stands, such as "Behavior 9, checking · Problems working", with **Stop**. Once it ended it says "Behavior 9 · Problems 3 · 1 disagreement", with **Open**. A check that failed says so, such as "Behavior 9, check failed". After a push it adds "read before the last push". Both that and an inspection with a stopped or failed step or check offer **Inspect again**.
- **Steps.** Inspect runs the first step, Behavior by default, alone. When it ends, the other steps start side by side. Each step's report is then checked: the check action runs once on the report, with the report's items as its picked items, and responds to each. The check runs in a fresh session, on the agent its action picks, so with a second agent the check is independent. A step that failed or ended without a report only ends its own branch, and the others go on. Inspect again while one goes stops it first. These runs are quiet: no toast, and they aren't selected in the panel.
- **Where they read the PR** is settled once, when it starts, as for any prompt in the background.
- **Check.** It tries to disprove each item from the code, and where it can, tries it. It agrees when the item's point holds, and says in its note what else doesn't. It disagrees when the point doesn't hold or it couldn't confirm it, and shows the code. A report without items gets no check.
- **Settings › Inspection** lists the steps in order, to add from the prompts that run in the background, remove and reorder, and says the first maps the PR and the others link to it. It also picks the check action. Behavior, Problems and Check are the start, set once for everyone. That step also deletes the copies of Review and Explain this PR.
- **The group.** The newest inspection of a PR is a framed group at the top of the Agent tab: its head with when it ran and a menu with Inspect again and Stop, then its reports in the order of the steps. A step with no report to show, such as one still working or failed, and a step whose check failed or was stopped, is a row in the head, with Open run. Earlier inspections' reports are in the list below.
- **Notification.** The inspection notifies once, when its last run ends, with the same line as the strip. Under "only when they fail or need you", a failed step or check, or a disagreement, counts. Clicking it opens the first report.
- **Closed without finishing.** What's still going isn't remembered after quitting: steps that hadn't started show as stopped, and nothing resumes.

### Attachments

Pasting or dropping an image or video into the editor uploads it, as on github.com. A placeholder appears at once and becomes the file's link when the upload finishes. Anything with a placeholder in it can't be sent, and deleting the placeholder cancels the insert. Uploaded files can't be deleted from GitHub, even if the draft is never sent.

- **Types:** PNG, JPEG, GIF, WebP, SVG, MP4, MOV and WebM.
- **Sizes:** images up to 10 MB, and videos up to 100 MB. GitHub's limit for videos is lower on Free plans.
- **Access:** uploading takes write access to the repo.

For other file types, or without write access, the app offers "Continue on GitHub": it copies the draft text to the clipboard and opens the thread on github.com, where the user pastes the text and adds the file.

### Files

PR view has tabs on the header's bottom edge: Conversation, with how many threads the PR has, Files, with how many of the reviewed version's files the user has seen ("Files 3/8", or "?/8" until the files are in), and Agent, with how many items need the user (see Agent tab). A stack has a page of its own (see Stacks). A PR looked at recently shows what was last known of its files at once while they reload. The tab stays as the user moves between PRs, so a stack can be read file by file. Opening a thread switches to Conversation. Back, forward and a restart remember the tab.

- **Middle pane:** a segmented switch between Remote, Local and Difference, only when a file's local version differs from GitHub's; otherwise Remote is shown. Then one line, the most relevant: why Local isn't available, which two commits are compared, or how the local branch stands against the remote. Below that, a path filter, the Comments menu and the view menu, then the files as a tree: folders first, each with a folder icon, open or closed as the folder is, a chevron and how many files it holds, then files, indented by depth. A chain of folders with nothing else in it is one row, `a/b/c`. A file row has an icon for added, removed, modified or renamed, the file's name, how many review threads it has, then, as in the sidebar, a blue pill with how many of them need the user, a robot when agents reported items on it, blue while one needs the user, `+a −d` and a seen toggle. A marker says when the file's local version differs from GitHub's, and another when it changed since the user saw it.
- **Right pane:** the file's path, which copies it when clicked, and its size right after it, then Mark seen, which goes on to the next file left to see, Open in editor and a menu with Open on GitHub and Copy path. Below that, every hunk of the file. Binary files and files GitHub sends without a diff say so. Lockfiles and other generated files start folded, with Show diff. A push that comes in while a file is open keeps it open. Otherwise, a push starts the tab over at the first file left to see.
- **Comments menu:** Files with comments, You, each person who commented, People and Agents & bots, each with how many files or comments, as in Linear, and Local agent, with how many items agents reported here. A pick narrows the files to those with a thread that person (or kind) started or replied in, and the diff to those threads, or to the items for Local agent. It combines with the path filter and Hide seen, stays set across PRs, and shows on the button with a way to clear it. A pick with nobody on the PR says "jade hasn't commented on this PR." with Clear. Pending-review comments count as the user's, drafts don't, and bots counted as people are people.
- **View menu:** Hide seen and Hide resolved, with a dot on its icon while either is on. Hide resolved takes out resolved threads, and items that are done or dismissed, also from the Comments menu, its counts and the file rows. Both menus are hidden in Difference.
- **Comments in the diff:** a file's review threads show in its diff as whole threads, with their messages and a reply box, built from the same parts as in Conversation. Settings › Code › Comments puts them beside the diff, each level with the first line of its range and pushed down to never overlap, or inline, right under the last line of their range on their side, at most 720px wide. Auto puts them beside the diff while the code keeps 560px. The column beside the diff drags wider or narrower (300 to 640px, remembered), narrows before Auto gives it up, and stops where the code would lose its room. File threads, outdated threads and new comments written on an earlier head sit above the first hunk, in that order.
- **A thread's card:** its header leads with the thread's state, the same badge as in Conversation, whose tooltip names the lines and the state's reason. An outdated thread adds an Outdated mark. On the right are Resolve (on GitHub, for everyone), Mark done (only for the user, until someone writes again), and a menu with Open on GitHub and Copy link. A slim bar right of the line numbers marks every shown thread's lines, blue when it needs the user and grey otherwise. Hovering a card, or writing in it, tints its lines.
- **An item's card:** what an agent marked to show in the diff, laid out as a thread's card and dashed, as only the user sees it. Its header has "Needs your decision" or the answer, "!" if it's important, Agree, Done and Dismiss, and a menu with Open on the Agent tab and Copy for agent. Below are the action's name, the labels and when it was reported, the title and text, and what it points at, folded, if that's more than one thing. At the bottom are the note, once it's answered, Comment on the PR and Ask agent, which opens the item's chat beside the file. The bar at its lines is blue while it needs the user. It folds once it's answered.
- **Where items show:** on their lines as they are in the version on screen, in Remote and in Local, also in a file that differs from GitHub's. So an item about work that isn't pushed shows in Local, and in Remote after the push. One whose lines changed since, or that aren't in the PR's diff, isn't shown. Neither is one on removed lines in Local, in a stack's diff and since a starting point. When only this diff of the file leaves items out, as since a starting point or for a file without a diff, a note counts them: "2 items on this file aren’t in this diff. They’re on the Agent tab." Difference shows none.
- **Collapsing:** every card folds to one row (its badges, who started it, how it starts and how many messages) from the chevron in its header. Resolved, done and outdated threads start folded, and a thread folds as soon as it's resolved or marked done, unless a reply is waiting in it; a folded thread with one says Your draft. It opens again when it's unresolved or someone writes in it. What the user opens or folds by hand stays so across files and PRs until the app restarts.
- **Replying:** a reply is one line, "Reply…", until clicked. Open, its tools sit under the text and end in one send button, whose menu has the other way to send, Resolve when sent and Discard draft. With Resolve when sent on, the button says Send and resolve. It closes again when left empty.
- A thread that exists only in the user's pending review shows like any other, in the Pending state: its comments can be edited and deleted, but it has no reply box, Resolve or Mark done, as nobody else sees it yet. It shows in the Conversation tab too, and submitting the review makes it a normal thread.
- **Writing comments:** a "+" on the line numbers starts a comment on one line, or dragged, on a range, on either side. "Comment on file" in the diff's header starts a file comment. Each starts a new-comment draft at once, as a card marked Your draft with the lines in its tooltip, a Discard button, and the same composer and send button (see Drafts and send-after-push).
- **Where comments show:** Remote shows them on both sides. Local shows only new-side and file comments, and only on files whose content is the same as GitHub's, as only then do the new side's line numbers match. A note counts what Local can't show, "2 comments on this file are only shown in Remote.", with Show in Remote. Comments are written where they show, and in Local only on the new side. Difference shows none.
- **Remote** is the PR on GitHub, and works without a checkout. **Local** is the PR as the local branch of the same name has it, committed changes only, from where it left its base branch. **Difference** is how Local differs from Remote, file by file: `+` lines are only in the local version, `−` lines only in GitHub's. A note above the diff says so, or that a file exists on only one side. Local and Difference need the repo's checkout and the branch in it, and say what's missing otherwise. The switch remembers the last choice.
- How the local branch stands is worded to fit anyone's PR: Local matches remote, Local has the same changes as remote, or Local is 2 commits ahead of / 1 commit behind / diverged from remote, with how many files differ.
- **Seen** is GitHub's Viewed checkbox for GitHub's version of a file, so it's the same in the browser. GitHub resets it when the file changes, which shows as changed since seen. A local version GitHub doesn't have is marked on this machine, and once a push puts that version on GitHub, the mark goes there.
- When GitHub's latest commit isn't in the checkout, the app fetches that one commit. It only adds objects to the repo: no branch, tag or working tree changes.

### Stacks

**The stack page.** A stack has a page of its own, named by its top PR, so it keeps its page when the bottom PR merges. A stack down to one PR, or one that has merged, shows that PR's page instead. It opens on PRs every time; back, forward and a restart remember the tab. Its header has a bar with the repo (when several are added), the stack's icon and name, and a ⋯ menu to copy its name, copy links to the PRs (bottom first, one per line), copy the checkout and local checkout commands of the top PR's branch, which gets the whole stack, and refresh every PR in it. The name edits in place like a PR's title, with E T or the pencil shown on hover, and the name you type is the stack's name everywhere. An empty one goes back to the stack's own name. With the model ready, a button next to the pencil asks it for a different name for this stack; if none comes, the name stays and a toast says so. On a stack page, C T, C C, C O and ⌘R act on the stack, and the command bar lists them as the stack's. There's no "Open on GitHub", as GitHub has no page for a stack. Its Files and Conversation tabs have a picker for what changed since.

- **Getting there:** clicking the stack's name in the sidebar, on the Overview or in a PR's bar, or `g s` ("Open the PR’s stack") on a PR or one of its threads. Elsewhere in those rows, a stack still folds and unfolds.
- **PRs tab:** the list below, over both panes. `j` / `k` move a cursor through the PRs, `Enter` opens the PR and `n` moves to the next one that's the user's move.
- **Conversation tab:** every thread of every PR in the stack, newest first, in the same sections as on a PR and without descriptions. Each thread card and its header show its PR's place in the stack, counted from the bottom: "#2". In the header the place opens that PR's page on that thread. Replying, reviewing, resolving and marking done work on the thread's own PR. "Copy for agent" takes the Needs you code threads on the PRs the user wrote. PR-wide keys, such as approve or edit title, do nothing on the PRs tab.
- **Files tab:** the stack's combined diff, from the bottom PR's merge base to the top PR's head along the main line, diffed locally from the repo's checkout, which fetches commits it's missing. It works like a PR's Files tab, with these differences:
  - A file row shows the places of the main-line PRs that changed it ("#1 #3"), at most three and then "+N". The diff's header says "Open in #1 #2", and each badge opens that PR's Files tab at the file.
  - The main-line PRs' code threads sit on their lines, as mapped to the top head when the line is unchanged there, and otherwise above the first hunk. A thread that doesn't map isn't marked Outdated, and starts open. Cards show their PR's badge. Reply, resolve and start review act on the thread's own PR.
  - Items reported on the main-line PRs show too, where the top head has their lines unchanged. Each card shows its PR's badge and acts on its own PR.
  - There are no seen marks, no Hide seen, no new comments and no Remote/Local switch. Whole file works.
  - `v`, Open in editor and Open on GitHub do nothing there. `j` / `k` move through files.
  - Side branches are left out, with a line under the tree: "Leaves out #4, on a side branch" or "Leaves out #4 and #5, on side branches". The badges open those PRs.
  - Without a checkout, the same line as on a PR's Files tab says so.
  - The tab's count is the files in the diff, or the files changed since a picked starting point.
- **What changed since:** on the Conversation and Files tabs, the stack is compared as one PR: the base from the bottom PR, the head and pushes from the top PR, and the comments and reviews from every PR. The menu has All changes, Since you looked and the top PR's pushes, and no Since a review. Arriving at the stack page records a look at the top PR's head under every member, and the latest among the current members counts, so a look outlasts the bottom PR merging or a new PR on top. The pill offers Since you looked when someone else pushed to the top PR since. It's blue when one of the stack's PRs is the user's move, and grey otherwise. Threads on side branches aren't checked for code changes, but are listed when they get new messages. With a starting point picked, Copy for agent leaves out threads whose code changed since, as on a PR.
- **Header:** the stack's name, how many PRs, who wrote them, the branch it goes into and, once the Files diff is in, how many files and lines it changes ("3 files +11 −0"), when it last changed, and last what every PR shares: the type when they all have the same one, and each label they all have ("on every PR: chore · ● typecheck"). The strip sits on the right, under the bar. Below, one chip per turn, most relevant first, with how many PRs it covers, such as "Your review 1", "Can merge 2", "Waiting for lucy, ben 3" and "Draft 1". Hovering a chip dims the PRs it doesn't cover.
- **Strip:** the stack left to right, trunk first, one status glyph per PR in the sidebar's glyphs. A side branch is drawn above the PR it starts from. Three or more PRs in a row with the same status become one pill with a count, always, so a strip keeps its shape; a pill is only as wide as its count. Hovering a glyph or pill shows the status, then each of its PRs' description and author, top first; clicking one opens it, as does clicking a glyph. The PR on screen is ringed.
- **List:** every PR of the stack, everyone's, top first, as PR rows (see Rows below), under the same column headers, which stay in view while scrolling. The rows leave out the type and labels the header already says every PR has. Each one's status glyph sits on a rail that shows what it's stacked on, with a lane per side branch whose line curves into its parent; the rail ends at the branch the stack goes into. A PR the user only follows names who it waits for ("Waiting for lucy") rather than "Waiting for review". Clicking a PR opens its Conversation.
- **Loading:** opening the page loads every PR in the stack, which then stays fresh like any PR the user opened. Rows show at once, and what isn't known yet is a placeholder of the same size, so nothing moves when it arrives.
- **Selecting:** see Changing PRs together below.
- **The PR page's bar:** above the header, the repo (when several are added), the stack's icon and name, which opens the stack page, and the PR's number and title as written, then the ⋯ menu with the actions that were in the header. For a PR in a stack, "2 / 3" at the right says where it sits, counted from the bottom, with ↓ and ↑ to step to the PR below or above, whose tooltips name it. `Shift+J` and `Shift+K` do the same, and stop at the ends. A PR outside a stack has no count. With a thread open in a smart folder, the bar has no count either, as stepping would leave the folder.

**Overview.** Lists every open stack with a PR the user is part of, and every open PR outside a stack they're part of, in the repo picked beside its title or in all repos (each row then names its repo), remembered across restarts. They're grouped by turn, a stack's being its most relevant one: Your move, Ready to merge, Waiting on others and Drafts (collapsed). Within a group, stacks and PRs mix, sorted as the header says: Longest waiting (the default) or Newest activity, remembered across restarts.

- **Filter:** All, Mine and Reviewing, as in the Inbox and with the same keys, each with how many items it would show, remembered across restarts. Mine and Reviewing keep the stacks and PRs where the user has a PR in that role, and a stack then goes by those PRs alone, for its group, status and icon.
- **Waiting:** how long an item has stood where it is: since the user's review was asked for, the oldest thread waiting on them, a verdict, a push asking for another look, or the reviewers it waits for being asked. A stack goes by its longest-waiting PR in its most relevant turn. Where its status can't say, its last change stands in. From two days, the time turns orange, except on drafts.

- **Rows:** stacks and PRs share one set of columns, so they line up wherever they are, under a row of column headers that stays in view while scrolling: the title with a line of details below, the status, three bars (Review, Checks, Merge, each named in the header above it), Threads, `+a −d`, and how long it has waited, or when it last changed when sorted by activity. On a narrow page only `+a −d` is left out; the bars and Threads stay. No row shows a picture of its author or reviewers.
- **The bars:** short, side by side, coloured by what they mean: green done, red failing or in the way, orange blocked on someone, yellow feedback that is the author's move, grey checks still running, and the empty track a step not reached. Each has a tooltip with the full sentence. A draft's bars are faded. **Review** is split by the reviewers' verdicts, changes requested, commented, then approved, with anyone still to answer left as track ("@anna-k: Approved"). **Checks** fills by their state: passed, failing or cancelled, half for running, waiting (hovering failing checks lists them, as in the PR header). **Merge** covers only what stands in the way of merging apart from review and checks: red for conflicts, on anyone's PR ("Conflicts with main"), a green outline when the PR is clear but one below it conflicts or is a draft ("Waits for #122 below, which has conflicts"), green when nothing is in the way, and empty for a draft or before GitHub has checked for conflicts.
- **Threads:** the needs-you badge, then a message icon with the unresolved code threads, apart, as they count different things ("2 waiting on your reply · 3 unresolved"). Empty when both are 0.
- **The line under the title:** what identifies it, what it's about, who wrote it, then its tags, each after a ` · `. The repo leads it only when all repos are shown and more than one is added.
- **A stack's row:** a chevron and the stack's icon, colored as in the sidebar, the name, then below it how many PRs, their scopes and who wrote them ("by anna-k", "by you and lee-wong", nothing when every PR is the user's). Its status is its most relevant turn, counting its PRs rather than naming them ("Your review on 2 PRs", "1 PR can merge now", "Waiting for lucy", "2 drafts"). Its bars are filled by share of all its PRs, whatever the filter shows ("8 of 23 PRs approved, changes requested on 1", "Checks failing on 9 of 23 PRs", "1 PR has conflicts · 1 waits for PRs below · 1 clear"), and its threads and changes are its PRs' added up.
- **A PR's row:** its status glyph, the description, with its number, type, scope and author ("by lee-wong", only when it isn't the user) below (the number copies the link to the PR), then its labels behind a tag icon, each with a dot in its GitHub colour, and the folder it's checked out in, as in the sidebar, which give up their room first. Then its status, its bars and its threads. The user's PR that is ready to merge while the PRs under it aren't says "Ready once the PR below is" ("Ready once the 2 below are"), with the approved glyph rather than the filled one, as they merge together. The same row shows a PR on its own, in an open stack and on the stack page. Clicking it opens its Conversation.
- **Expanding:** a stack opens to the stack page's list, and the rail starts under the stack's icon and ends at the branch it goes into, with space below, so it's clear where the stack ends. Opening a stack moves nothing above or beside it. Every stack starts collapsed and remembers its own state. Expand all and Collapse all are in the header. A PR opened from here shows its Conversation.
- **Loading:** opening the page loads every PR it lists, and every PR of the stacks it lists.

**Changing PRs together.** On the stack page's PRs tab and the Overview, Select in the header, or `x`, starts selecting: each PR row gets a checkbox in front, and a click ticks it rather than opening it. Shift+click ticks or clears every row from the last one clicked. A bar floats over the bottom of the page with how many are selected (its checkbox selects all or none), then one control per change, which applies to every selected PR:

- **Status:** Ready for review or Convert to draft. Only the author changes a PR's state, as in its header, so others' PRs are left out and the toast says how many.
- **Reviewers:** the header's searchable menu. Someone asked on every selected PR is ticked, and someone asked on only some is partly ticked. Ticking a person asks them on every selected PR, except its author and anyone already asked, and clearing them takes the request off every PR. A partly ticked row cycles back to partly, which changes nothing. The changes apply when the menu closes. It's off while the selection spans several repos, as who can be asked depends on the repo.
- **Labels:** a searchable menu of the repo's labels, ticked and partly ticked the same way. Ticking a label adds it to every selected PR that doesn't have it yet, and clearing it takes it off every PR. The changes apply when the menu closes. It's off while the selection spans several repos, as each repo has its own labels.

A toast says how many PRs changed, or which failed and why. The PRs are read again right after, and the selection stays for another change. Done, `x` or `Esc` ends selecting, as does leaving the page or the stack.

### Worktrees

A repo's checkout is often one of several folders it's checked out in. The app reads them all, with `git worktree list`, and what's in each: the branch, how many changes aren't committed, when it was last committed to and how it stands against its PR on GitHub. It reads them again when the user comes back to the app, when a checkout changes, and when an action ends or an agent's session rests. It only reads, and without taking git's index lock, so a commit made at the same time can't fail.

- **Where a PR is checked out:** the worktree on its branch, or else a detached one at its head commit. A PR from a fork is only found by its head commit, on whichever branch it was checked out as, as its branch name says nothing about the repo's. Opening a file, `o w` and actions all use it. For a PR that isn't checked out, files open in the repo's checkout, and actions ask to check it out first. rvu's copies are skipped.
- **The Worktrees page:** every folder of every repo with a checkout, the repo's own first, then the most recently committed to. Each row has the folder and its path, what's checked out (the PR's title, or the branch when it has none), the PR's state, what isn't committed and the commits only one side has, and when it was last committed to. Hovering shows Open in the editor, Reveal in Finder and Copy path, which a right-click offers too. Clicking a row opens its PR, a PR the app doesn't have on GitHub, and a branch without one in the editor. rvu's copies are skipped.
- **Free to reuse:** a worktree whose PR is merged or closed, with nothing uncommitted and nothing committed since the PR closed, so nothing there would be lost. The repo's own checkout and detached ones never are. The rest are In use.
- **PRs the app doesn't have:** a branch with no PR the app knows of is looked up on GitHub once, for its newest closed or merged PR from the repo itself rather than a fork. A closed PR the app has is read again once, since syncing only notices that it closed, not when or whether it was merged.
- On its own, the app creates, moves and removes only its own worktrees, made for agents in its own folder (`<app data>/worktrees`). It changes a checkout's branch or adds a worktree elsewhere only when the user picks a checkout or runs an action of their own that does so (see PR actions), and leaves the rest to the user's terminal.
- **Where agents read a PR:** agents that answer questions, or run a prompt in the background, work in the folder that has the PR checked out, whoever wrote it, and only read and run tests there. They read it as it is when they start, with changes not yet committed, which rvu commits as a snapshot with a temporary index. A PR that's checked out nowhere gets rvu's copy of the PR, a worktree of its own. The app asks where to run when the PR is checked out in several folders, or when its only folder misses commits that were pushed. Both times, rvu's copy can be picked too. The app never updates a folder by itself. Closing the dialog starts nothing, and leaves a question as stopped, to try again.
- For a question, the app asks this only for the first message. The next ones go on in the same place, as long as the PR is still checked out in that folder. A chat about an item works where the item's session did.
- rvu's copy moves to the PR's newest commit for the next agent, and stays where it is while another one or a continued session works there. A report says when the PR has newer commits than the code it's about. Once the PR is closed and nothing works there any more, rvu removes it.

### Command bar

`Cmd/Ctrl+K` opens a search over what's already synced, so it answers on every keystroke without asking GitHub.

- **PRs:** by number, part of the title, branch, author or repo. Every word has to match, so `evan popover` narrows to one person's PRs. The user's own PRs come first, then other open PRs, then recently closed ones.
- **Links:** a GitHub or Graphite link, or `owner/name#123`, goes straight to that PR.
- **People:** a PR author's login lists their PRs.
- **Commands:** going to a smart folder or the Overview, filtering, selecting, the layout, adding a repo, reloading, settings and, with a PR open, its tabs, reviewing it, and opening and copying its links, each with its shortcut. A command that would do nothing where you are, such as reviewing your own PR, isn't offered.
- **Run on this PR:** with a PR open, its actions, which take the comments and items that start ticked in the Run menu, or setting its checkout when there's none.
- **Nothing found:** one row opens GitHub's PR search in the browser, limited to the added repos, or the PR itself for a link that isn't stored locally.

### Settings

`Cmd/Ctrl+,` opens Settings on the pane it was left on. The panes are listed on the left: General, Notifications, Appearance, Replying, Code and Documents, then the rules (People & bots, PR links, Actions, Agents and Inspection), then Repos. "Manage actions…" in the Run menu and "Repo settings…" in a repo's menu open their pane directly.

- Every change applies as it's made, with no Save button. Text saves when you leave the field or close Settings, and an invalid PR title format isn't saved.
- Layout choices, such as the PR list's density, where the reply section goes and the theme, are small pictures. The Code pane starts with a short diff drawn with the current settings.
- The Code pane's Layout section has Comments: Auto (the default), Beside or Inline, for where review threads sit in the Files tab.
- The Code pane also picks the editor that opens files and worktrees: VS Code, Cursor, Windsurf, Zed or VSCodium, run with its own command so the folder's window opens, or a custom command, run with the user's shell, that gets `RVU_FOLDER`, `RVU_FILE` and `RVU_LINE`. VS Code without its `code` command opens through a `vscode://` link. An editor that can't start says why, and Try it opens a repo's checkout.
- The login lists suggest logins seen in threads, and say when a bot that counts as a person is also ignored, since ignoring wins.
- People & bots also has "Wait for every reviewer", which decides when the user's PR counts as approved (see Left pane).
- The Agents pane lists the agents, and picks the default one, which answers questions and runs prompts. An agent is a name and up to five shell commands: to start, to follow up and to fork a session in the background, with the prompt on stdin, and to start and to continue in a terminal. Only the first is required. Without one to follow up, each message starts a new session with the conversation so far, and without one to fork, a chat about an item starts with the item's text. Examples for Claude Code and Codex fill in all five, and when changing an agent, only the empty ones.
- Each repo's local checkout and provider are set on the Repos pane, as well as from the repo's menu.

### Keyboard

- `↓` / `↑` do what `j` / `k` do on a list. `→`, `l` and `Enter` go into the thread, diff, document or Agent item beside the list, where the arrows, Space and Page Up/Down scroll it, as they do after a click. `←`, `h` and `Esc` go back to the list. `j` / `k` and `n` move the list from there too, and focus stays in the content. While the user moves with keys, the content they went into has a thin blue inner line, as a focus ring would. A click hides it. Actions has none of this, since its content is a terminal.
- `j` / `k` move between threads, `n` jumps to the next thread that needs you. In the Files tab they move between files, and `n` goes to the next file not seen yet.
- On the stack page's PRs tab, they move a highlighted row, and `n` goes to the next PR that's the user's move.
- `Shift+J` / `Shift+K` step to the PR below or above in the stack.
- In Drafts they move between drafts, and in Actions between runs, where `n` goes to the next unread run.
- On the Overview they move a highlighted row, `n` goes to the next one that's the user's move, and `Enter` opens it: a PR opens, a stack opens or closes, and while selecting the PR is picked.
- On the stack page's PRs tab and the Overview, `x` starts or ends selecting PRs to change together.
- On Worktrees, `j` / `k` move a highlighted row and `Enter` opens it, as a click does.
- On the Agent tab, they step through its list, `n` goes to the next item that needs you, and `a`, `d`, `x`, `r r` and `c a` act on the item it shows (see Agent tab).
- `o w` opens the folder the PR is checked out in, in the editor.
- `t c` / `t f` / `t a` show the PR's conversation, its files or its Agent tab, and `t m` its main thread. `g s` opens its stack, where `t c`, `t f` and `t p` switch between Conversation, Files and PRs. `v` marks the open file seen, or not (it does nothing on a stack's Files tab).
- `r r` reply, `r c` / `r a` / `r x` review with a comment, an approval or requested changes, `Shift+D` resolve, `d` mark done.
- A sequence's first key says what it does: `g` goes to a page, `t` to a tab or place in the open PR or stack, `f` filters, `r` replies or reviews, `e` edits, `o` opens something and `c` copies something. Single keys act on what's open, and Shift makes one reach further.
- `?` shows them all, and the help button explains setup.
- `Cmd/Ctrl+K` opens the command bar, and `Cmd/Ctrl+J` shows or hides the runs.
- `Cmd/Ctrl+R` refreshes the open PR, or everything when none is open. `Cmd/Ctrl+Shift+R` reloads everything. The sidebar's status line says what's being refreshed, and shows the sync details on hover.
- In a terminal, every key goes to the program, and the app's shortcuts are off until focus leaves it. `Shift+Enter` goes to it as `Option+Enter`, which agents take as a new line. Only the native menu's keys still work there: Add Repo, Reload Everything, Quit, and copy and paste.
- `Cmd/Ctrl+Enter` sends, `Cmd/Ctrl+Shift+Enter` saves as "send after next push".

## Integrations

The app requires `gh` (installed and logged in) and uses `gt` when present; it never asks for credentials itself.

### GitHub via gh

- On startup, check `gh --version` and that `gh auth token` returns a token; show a clear setup screen if either fails.
- Get the token once with `gh auth token` and call the GitHub GraphQL and REST APIs directly from the backend, rather than spawning a `gh` process per request.
- Data needed, all available through GraphQL:
  - open PRs per repo with author, base and head branch, head commit, review requests, reviews
  - `reviewThreads` with `isResolved`, `isOutdated`, path, line range, and comments including `diffHunk`
  - issue comments (main conversation)
  - `timelineItems` for pushes and force-pushes between comments
  - mentionable users per repo
- Mutations: `addPullRequestReviewThreadReply`, `addComment`, `resolveReviewThread`, `unresolveReviewThread`, `closePullRequest`, `reopenPullRequest`, `markPullRequestReadyForReview`, `convertPullRequestToDraft`.
- Markdown preview: `POST /markdown` with `gfm` mode and the repo as context.

### Graphite via gt

- Optional. Used only in a checkout that already has `.graphite_repo_config`, read through `gt state`.
- Stack structure comes from PR base branches, which works without `gt`.
- Each repo has a provider: auto, Graphite or GitHub. Auto means Graphite if `gt` works in the local checkout or any PR has Graphite's stack comment, and GitHub otherwise.
- With Graphite, PR links and the checkout command lead there. A code thread links to its comment there, and other threads open the PR. The checks link and "Continue on GitHub" stay on GitHub.
- `gt` adds unsubmitted branches in a local stack. Submitting a stack isn't offered, because `gt submit` has no machine-readable output.

### On-device model via apfel

- Optional. `apfel` is a CLI for the model built into macOS 26 and later. It needs Apple Silicon and Apple Intelligence turned on.
- Names stacks from their PR titles. Only titles are sent, and they stay on the machine.
- A name you typed always shows, also with the model off, and stays when names are made again.
- Sits behind a provider interface, so other providers can be added. Settings chooses the provider or turns it off.
- Settings can change how names should read, as instructions with an example. The answer's format, and that PR titles are only data, are always added. Reset brings back the default.

### Sync

- Poll each repo on an interval (default 60 s, faster while the window is focused), using conditional requests where possible to stay within rate limits.
- Refetch only PRs whose `updatedAt` changed.
- Fetch threads only for PRs the user is involved in: they wrote it, were asked to review or are assigned, or search says they commented, reviewed or were mentioned. Every open PR is still listed, and the others load their threads when opened.
- Compare each PR's head commit with the cached value to detect pushes (triggers send-after-push drafts).
- Cache everything locally so the app opens instantly and works read-only offline.
- Store local-only state in the same local database: read markers, manual state overrides, drafts, settings.

## Tech stack and architecture

| Layer | Choice |
| --- | --- |
| Desktop shell | Tauri |
| Frontend framework | Nuxt (SPA / static mode), Vue 3 |
| Language | TypeScript |
| UI components | Nuxt UI |
| Editor | CodeMirror 6 |
| External tools | `gh` (required), `gt` and `apfel` (optional) |

**Principles**

- **Separate the layers.** Fetching from GitHub, the local cache, the domain model (PRs, threads, states, stacks, drafts) and the views should not know each other's details.
- **Derive, don't store.** Thread states, inbox membership and groupings are computed from cached raw data plus local overrides, so rules can change without migrations.
- **Views are queries.** Smart folders, per-PR lists and future timelines should be definitions over the same model (filter, group, sort), so adding a view is cheap.
- **Normalized events.** Comments, replies, pushes and reviews should be representable as one event type with a common shape, so timelines can be added later without reworking the model.
- **Host-agnostic core.** Keep GitHub and Graphite specifics behind an adapter so the domain model doesn't depend on them.
- **Testable logic.** State derivation, stack detection and draft sending should be pure, unit-tested functions.

## Risks and later

### Risks

- **Thread-state accuracy.** If "Needs you" is wrong, the inbox loses trust. Mitigation: simple rules, manual overrides, and a quick way to see why a thread is in a state.
- **Rate limits and freshness.** Polling many PRs can hit limits. Mitigation: refetch only changed PRs, back off when unfocused.
- **gt output format.** Relying on human-readable `gt` output is fragile. Mitigation: base stacks on GitHub data; treat `gt` as optional.
- **Push detection timing.** A push seen late delays queued drafts by one poll interval. Acceptable for the MVP.

### After the MVP

- Per-PR timeline with all events. The global timeline across PRs is built: it's the Activity page.
- "Since last visit" view per PR.
- Files seen per PR on the stack page.
- People view grouped by reviewer.
- Board view with a column per thread state.
- In-app uploads of other file types, such as putting text files inline or in a gist.
