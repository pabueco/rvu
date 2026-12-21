# rvu guide

How each part of rvu works. For a short overview, see the [README](../README.md).

- [Setup](#setup)
- [Inbox and thread states](#inbox-and-thread-states)
- [Reading threads](#reading-threads)
- [Replying and reviewing](#replying-and-reviewing)
- [Managing pull requests](#managing-pull-requests)
- [What changed since](#what-changed-since)
- [Files](#files)
- [Search](#search)
- [Stacks and the Overview](#stacks-and-the-overview)
- [Activity](#activity)
- [Documents](#documents)
- [Agents](#agents)
- [Inspect](#inspect)
- [PR actions](#pr-actions)
- [Worktrees](#worktrees)
- [Keyboard](#keyboard)
- [Menu bar and notifications](#menu-bar-and-notifications)
- [Appearance](#appearance)
- [Data storage](#data-storage)

## Setup

On first launch, rvu checks that `gh` is signed in. It suggests repos from your open PRs, asks for each repo's local checkout, and shows the sync as it goes. You can let the sync finish in the background.

To add a repo later, choose **File > Add Repo…** (`Cmd+N`). rvu asks for its local checkout. You can change the checkout and the provider (GitHub or Graphite) in **Settings > Repos**.

The sidebar lists the folders and your repos. Each repo shows its open PRs under **Mine**, **Reviewing**, **Involved**, and **Other open**. rvu loads threads for PRs you're involved in right away. It loads threads for **Other open** PRs when you select one. A collapsed repo or group still shows a badge when something inside needs you.

PR rows show whose move it is, unresolved threads, conflicts, and failing checks. They also show the folder the PR is checked out in, with a dot for uncommitted changes. **Settings > Appearance** switches between two-line cards and compact rows.

rvu reopens the last folder, PR, and thread after a restart.

## Inbox and thread states

rvu tracks the main PR conversation, submitted reviews, and each code thread. It picks a state from your role, the latest replies, and PR activity. Hover over a state badge to see the reason.

| Thread state | Meaning |
| --- | --- |
| Needs you | Someone replied or mentioned you, your review was requested, or your PR needs you to act. |
| Waiting | Someone else needs to respond. |
| Addressed? | The code under the comment changed, or the author asked you to review again. |
| Done for you | You marked the thread done. It shows up again when someone replies. |
| Resolved | The code thread is resolved on GitHub. |
| Quiet | No response is expected from you. |

**Inbox** (`g i`) shows **Needs you** threads from all your repos. It also shows your approved PRs when they're ready to merge or need you to deal with checks or conflicts. **Waiting** (`g w`) shows threads where someone else has the next step. Both can show all threads, only your PRs, or only the PRs you're reviewing (`f a`, `f m`, `f r`). The view menu groups threads by stack and PR or shows a flat list, and can sort by **Longest waiting**.

Review requests fold into the PR's main thread, which says who asked and how big the review is.

Press `d` to mark a thread done in rvu. Press `Shift+D` to resolve or unresolve a code thread on GitHub. Then the next open thread opens. In a PR's **Done** and **Addressed?** sections, you can resolve all eligible threads at once. Right-click a thread to mark it read or unread.

**Drafts** (`g d`) lists every unsent draft by PR.

In **Settings > People & bots**, you can ignore accounts, count a bot's comments as a person's, or let a bot's reviews count. **Wait for every reviewer** is on by default. With it on, rvu waits for approval from everyone who reviewed or was asked. With it off, rvu uses GitHub's review decision, or a single approval when GitHub doesn't require reviews.

## Reading threads

A thread opens at the first unread message and highlights it. Pushes and inline review comments show as markers between the messages. Long messages fold to one line, and bot output starts folded.

- The code above a code thread shows all its lines. Click the path to copy it as `path:17-22`.
- Hover over a GitHub or Graphite link to see the PR, comment, commit, or code it points to.
- Click an image to zoom and pan. Video links play in place.
- Code blocks have a copy button, and long ones stay folded until you click them. Click inline code to copy it.
- A review's header lists its inline comments by file.
- Hover over a reaction to see who reacted.

The message menu has **Quote reply**, **Copy text**, **Copy link**, **Edit**, **Delete**, **Copy thread for agent**, and **Add to PR links…**.

Changes you make, such as replies, resolves, and labels, show right away, marked as sending until GitHub confirms them.

## Replying and reviewing

The Markdown editor has **Write**, **Split**, and **Preview** modes. GitHub renders the preview, and mention suggestions come from the repo. In a code thread, you can insert a suggestion block with the lines under review. Tab and Shift+Tab indent code blocks. Press `Cmd+\` to move the reply box below or beside the thread, and `Cmd+Shift+P` to show the preview beside the text.

You can quote a comment in a reply, react with emoji, and edit or delete your own comments. Edits are kept as drafts until you save them.

Paste or drop an image or video to upload it. Uploading requires write access to the repo. For other file types, or without write access, **Continue on GitHub** copies your draft and opens the thread in the browser.

Drafts save as you type and survive a restart. On your own PR, press `Cmd+Enter` to send a reply now, or `Cmd+Shift+Enter` to send it after the next push. When the PR's head commit changes, rvu asks whether to send the queued drafts. You can turn on automatic sending in **Settings > Replying**. rvu still asks first after a restack. At send time, `{commit}` becomes a link to the latest commit on the PR. If sending fails, the reply stays in **Drafts**.

On someone else's PR, a code comment can start a pending review or go into an existing one. Pending comments show in a pink **Pending** section, where you can edit or delete them. GitHub stores the pending review, so you can start it in the browser and continue in rvu. The **Review** button lists the pending comments and submits the review as a comment, an approval, or a request for changes (`r c`, `r a`, `r x`).

## Managing pull requests

The PR header shows who has reviewed, which checks fail, and whether the branch has conflicts. Hover over the checks to see which GitHub Actions steps failed, when GitHub provides them.

- Edit the title in place with `e t`, or the description with `e d`.
- Add or remove labels.
- On your own PR, request reviews, change draft status, close it, or reopen it. The reviewer picker has a **Reviewed** group to ask a past reviewer again.
- See where the PR is checked out, or check it out from the header. See [Worktrees](#worktrees).
- Step through a stack's PRs with `Shift+J` and `Shift+K`.

The PR has **Conversation**, **Files**, **Agent**, and **Search** tabs. Merged and closed PRs open in rvu too, with their threads.

rvu can show the type and scope of a conventional commit title separately, as in `fix(sync): retry failed requests`. Change the format in **Settings > Appearance**. Titles that don't match appear in full.

Linear issue links appear above the PR conversation on their own. To collect other links there, choose **Add to PR links…** on a bot comment. Manage those rules in **Settings > PR links**.

Keys with `c` copy (branch `c b`, checkout command `c c`, link `c l`, title `c t`), and keys with `o` open (PR in the browser `o p`, file in the editor `o e`, checkout folder `o w`, terminal `o s`). Press `?` for the full list.

## What changed since

When you come back to a PR, the menu in the tab row picks a starting point: **All changes**, **Since you looked**, a review (yours or someone else's), or a single push. **Conversation** and **Files** then show only what changed since that point. When someone pushed since your last visit, a pill offers **Since you looked**.

The **Files** tab lists the files changed since the starting point first, and shows each file's diff since then. In a thread, push markers say whether a push changed the code under the comment. rvu recognizes restacks, so a rebase doesn't count as new code.

## Files

The **Files** tab shows a tree of changed files and their diffs, with the number of threads and agent items on each file. If you have a local checkout and the PR branch differs from GitHub, you can switch views.

- **Remote** shows the PR diff on GitHub.
- **Local** shows the diff for the committed changes on your local PR branch, including commits you haven't pushed.
- **Difference** shows how your local version of each file differs from GitHub's.

Press `v` to mark a file seen and `n` to go to the next unseen file. The seen mark for GitHub's version of the file syncs with GitHub's **Viewed** checkbox. A local version GitHub doesn't have is marked in rvu only. rvu highlights files that changed since you saw them, and folds generated files such as lockfiles.

Use **+** on a line number, drag across a range, or choose **Comment on file** to start a comment. You can reply to, resolve, and mark threads done in the diff. Threads appear inline or beside the diff. Press `w` to show the whole file. Expanding hidden lines shows 20 at a time without moving the code below. **Open in editor** opens the file at the line in the middle of the view.

Filter by file path, or use the **Comments** menu to filter by commenter or show only files with comments. The view menu hides seen files or resolved threads. **Settings > Code** controls the diff layout, line numbers, wrapping, syntax themes, and the code font.

The **Local** view shows threads only where the file content matches GitHub's. To compare versions, rvu may fetch the PR's latest commit into the local repo. The fetch leaves branches, tags, and working files as they are.

## Search

The **Search** tab (`Cmd+Shift+F`, or `t s`) searches the open PR or stack: its files, its conversation, and agents' items. Search whole files or only changed lines, and match whole words or case. Each result opens beside the list, in its file or thread.

`Cmd+F` finds text in the window, code in diffs included, and highlights every match.

`Cmd+K` opens the command bar. Find PRs by number, title, branch, author, or repo, or paste a PR link. It also finds people and commands, and runs actions on the current PR.

## Stacks and the Overview

rvu detects a stack when one open PR uses another PR's branch as its base. This works for stacks made by hand or with a stacking tool, including other people's.

The stack page (`g s`, or click a stack's name) has three tabs:

- **PRs** shows the order of the PRs, including branches off the main chain, and who needs to act on each one. A PR is ready to merge once it and the PRs below it are ready.
- **Conversation** shows every thread of every PR in the stack, with each thread's place in it.
- **Files** shows one combined diff for the whole stack, with every PR's threads and items on their lines.

The **What changed since** menu works on a stack too, as if it were one PR.

The **Overview** (`g o`) shows the stacks and PRs you're involved in, across one repo or all of them. It groups them into **Your move**, **Ready to merge**, **Waiting on others**, and **Drafts**. Each row has bars for **Review**, **Checks**, and **Merge**. Sort by **Longest waiting** or **Newest activity**. Open a stack's row to see its PRs.

Press `x` in the Overview or on a stack's **PRs** tab to select PRs. Then change their draft status, request or remove reviewers, or add and remove labels. Labels and reviewers that only some of the selected PRs have show as partly set. Review requests and labels apply to selections within one repo.

Rename a stack with `e t`. The stack's menu copies its name, links to all its PRs, and checkout commands.

With `gt` set up in a local checkout, rvu also shows your stacked branches that don't have PRs yet. rvu can detect Graphite, or you can choose it in **Settings > Repos**. With Graphite selected, PRs open in Graphite by default and the copied checkout command uses `gt get`. When both PRs are loaded, rvu keeps a child PR in its stack if a partial restack moves its base to `graphite-base/<number>`. [Graphite CLI](https://graphite.com/docs/command-line)

You can install `apfel` with `brew install apfel` to name stacks from their PR titles. This requires macOS 26 or later, Apple Silicon, and Apple Intelligence. The model runs on your Mac and receives only PR titles. Choose the provider, change the naming instructions, rename all stacks, or turn naming off in **Settings > General**. [apfel](https://apfel.franzai.com)

## Activity

**Activity** (`g h`) shows what happened on your PRs by day, newest first: comments with their text, reviews, review requests, pushes, and PRs opened, merged, or closed. Activity on one PR or stack with nothing else in between reads as one entry. The page opens on today and the last day before it with activity. A button below the last day, such as **Show Thursday**, adds the day before it, up to two weeks back.

Filter by repo, by your role on the PR with `f a`, `f m`, and `f r`, by person with **People**, and by kind with **What**. Click a line to open its thread at that message, or press `j`, `k`, and `Enter` to open an entry's PR or stack. Merged and closed PRs open in rvu.

A blue **You were here** line marks where you last read the page. It moves to now when you leave the page or switch to another app, not while you're reading.

To see how one PR or stack got where it is, hover over its entry and choose **Show only this PR** or **Show only this stack**. The page then goes back to the day it was opened. Press `Esc` or go back to see everything again.

## Documents

**Documents** (`g r`) is a reader for local Markdown files, such as the plans and specs an agent writes. Open a file with **Open > File…** or **Open > Path…**, from Finder, by dropping it on the Dock icon, from a link in another document, or with `Cmd`-click in a terminal. The list shows the files you added and the ones you opened recently. **Add to Documents** keeps a file in the list.

Select words to comment on them, or add to an existing comment. Comments can have images, and they sit beside the text or between paragraphs.

**Copy for agent** (`c a`) copies your comments in a form an agent can act on and starts a round. Each comment shows whether it's unsent, sent, or resolved, and **Text changed** when the agent changed the words under it. rvu follows the file as the agent revises it, and marks in yellow what changed **Since round N**. Press `m` to hide comments and changes. The list shows **Changed since you sent** for a document that changed after a round.

The reading settings change the font, size, line spacing, and width. **Settings > Documents** has the fonts and where comments go. A document's menu opens it in your editor, shows it in Finder, or copies its path.

## Agents

An agent is a set of shell commands in **Settings > Agents**, with examples for Claude Code and Codex. Only the command that starts it in the background is required.

| Command | What it's for |
| --- | --- |
| Start, in the background | Questions and prompts in the background |
| Follow up | The next message to the same session |
| Fork | Questions about a reported item, in a copy of the session that made its report |
| Start, in a terminal | Prompts in a terminal |
| Continue, in a terminal | Going on with a session in rvu or in your own terminal |

Agents report on a PR's **Agent** tab (`t a`), which only you see. A report has items, such as a problem along with the code that shows it. Answer an item with **Agree** (`a`), **Done** (`d`), or **Dismiss** (`x`), and add a note. Items you agreed with start ticked in the **Run** menu, for an action that fixes them. Items about specific lines also show in the diff on the **Files** tab, where you can answer them too. **Comment on the PR** turns an item into a draft comment or reply, which you send yourself.

Use **Ask agent** on a thread or on lines in a diff to ask about them, or write below an item to ask about it. The answers stay in rvu until you put one into a reply or comment. **Copy for agent** (`c a`) copies a code thread or an item, with its code, to paste into an agent of your own.

For questions and prompts in the background, agents read the PR in the folder it's checked out in. When it isn't checked out, they use rvu's own copy of the PR, a worktree just for that. rvu asks which folder to use when there are several, or when the folder is missing commits that were pushed. **Continue in terminal** goes on with an agent's session after it ended. [Agent tab reference](SPEC.md#agent-tab)

## Inspect

**Inspect**, in the strip above a PR's description, has one agent read the PR by behavior and look for problems, then has another agent check every point. **Behavior** goes first and maps what the PR does. **Problems** follows and links what it finds to that map. Then **Check** tries to disprove each item and responds to it: it agrees, or it disagrees and says why. A disagreement shows in an orange box and needs your answer.

The inspection is a group at the top of the **Agent** tab, and rvu notifies you once when it ends. Pick the steps and the check in **Settings > Inspection**. Inspect needs only one agent in **Settings > Agents**. rvu doesn't check what the agents say, so it shows both sides. [Inspection reference](SPEC.md#inspection)

## PR actions

An action is a prompt for an AI agent or a shell command. Define it in **Settings > Actions** and run it from **Run** in the PR header or from the command bar. There are examples to start from, such as **Address comments** and **Test**, and **Behavior**, **Problems**, and **Check** for [Inspect](#inspect).

An action runs in the folder the PR is checked out in. When there are several, rvu asks which one. When there's none, it asks how to check the PR out and starts the action after that. Turn on **Checks out the PR** for an action that does this itself. Prompts in the background don't need the PR checked out.

Prompts go to an agent you set up in **Settings > Agents** (see [Agents](#agents)), in a terminal in rvu or in the background. In the **Run** menu you can add a note and pick which comments and reported items the agent gets. rvu shows when an agent needs you, and can continue its session after it ended.

Commands use your login shell's environment and receive the PR through environment variables.

| Variable | Value |
| --- | --- |
| `RVU_REPO` | Repository as `owner/name` |
| `RVU_PR_NUMBER` | PR number |
| `RVU_PR_URL` | GitHub PR URL |
| `RVU_BRANCH` | Head branch |
| `RVU_BASE_BRANCH` | Base branch |
| `RVU_HEAD_SHA` | Head commit |
| `RVU_NOTE` | Note from the **Run** menu |
| `RVU_ITEMS` | Comments and items ticked in the **Run** menu |

For example, an action can list the PR's commits.

```sh
git log --oneline "origin/$RVU_BASE_BRANCH..HEAD"
```

A command in the background shows its output in a read-only terminal. One in a terminal lets you type. Press `Cmd+J` for the current PR's runs, or open **Actions** (`g a`) for runs across repos. Runs continue when you close the window, and rvu asks before quitting with active runs.

To run a quick command yourself, open **Terminal**: a shell in the folder the PR is checked out in, in the runs panel. Open it with the terminal button in the runs panel, with `o s`, or with **Open terminal here** in the menu of the header's checkout badge. If a shell is already open on the PR, rvu takes you to it.

`Cmd`-click a link or file path in a terminal to open it. Web links open in the browser, Markdown files in [Documents](#documents), and other files in your editor at the line. [PR action reference](SPEC.md#pr-actions)

## Worktrees

**Worktrees** (`g t`) lists every checkout folder of your repos. It shows which PR or branch is checked out, how many files have uncommitted changes, and whether there are commits ahead of or behind GitHub. The PR header shows the matching checkout, or a **Check out** button when there's none. It uses your main checkout, and its menu offers a new worktree next to it. rvu switches a checkout's branch only when you pick a checkout or run an action of yours that does.

A worktree with a branch is **Free to reuse** when its PR is closed or merged and its working tree is clean. The branch must be at the PR's head commit or have had no commits since the PR closed. The main checkout stays **In use**.

Open a worktree in your editor, reveal it in Finder, or copy its path. **Settings > Code** supports VS Code, Cursor, Windsurf, Zed, VSCodium, and custom editor commands. Custom commands receive `RVU_FOLDER`, `RVU_FILE`, and `RVU_LINE`.

## Keyboard

Press `?` to see every shortcut. Tooltips show the keys for each control. Two-key shortcuts start with a letter for what they do:

| Prefix | Does |
| --- | --- |
| `g` | Go to a folder or page |
| `t` | Switch tabs |
| `f` | Filter by your role |
| `r` | Reply and review |
| `e` | Edit |
| `o` | Open |
| `c` | Copy |

`j` and `k` move through threads, files, drafts, runs, Overview rows, stack PRs, and agent items. `n` goes to the next one that needs you. The arrow keys and `l` move from a list into the content beside it, where the arrows, Space, and the Page keys scroll it. `h` goes back to the list. A thin blue line shows where the keys act. `Cmd+←` and `Cmd+→`, or the mouse's side buttons, go back and forward, as in a browser.

## Menu bar and notifications

Click the menu bar icon to read your inbox from any app. Click a thread to open it in rvu, `Cmd`-click to open it in the browser, or right-click to mark it read, unread, or done in the panel.

Desktop notifications cover new threads that need you, review requests, approved PRs that need action, actions that finished or need you, and answers from agents. More than three thread notifications at once become one summary. Change which notifications you get, and whether the Dock shows the inbox count, in **Settings > Notifications**. Use **Settings > General** to hide the menu bar icon or to start rvu in the background at login. Closing the window keeps rvu running.

rvu checks for updates at launch and every six hours. To check now, choose **rvu > Check for Updates…**.

## Appearance

**Settings > Appearance** has the theme, zoom, thread text size, the content's maximum width, profile pictures, and the PR list density. `Cmd+=` and `Cmd+-` zoom the window. `Cmd+Shift+=` and `Cmd+Shift+-` change the text size of threads and documents. `Cmd+B` hides the sidebar.

## Data storage

rvu is a single-user app. It calls GitHub directly using your `gh` login. The token stays in memory in the Rust backend. Cached GitHub data, drafts, agents' reports, read markers, and settings are stored in `~/Library/Application Support/dev.pabueco.rvu/rvu.db`. You can read cached conversations offline. Removing a repo clears its cached data.
