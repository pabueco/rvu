# rvu guide

For a short overview, see the [README](../README.md).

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

On first launch, rvu checks that `gh` is signed in and suggests repos from your open PRs. Choose the repos to sync. While rvu syncs them, choose a local checkout for each one.

To add a repo later, choose **File > Add Repo…** (`Cmd+N`). rvu asks for its local checkout, and you can let the sync finish in the background. You can change the checkout and the provider (GitHub or Graphite) in **Settings > Repos**.

The sidebar lists the folders and your repos. Each repo shows its open PRs under **Mine**, **Reviewing**, **Involved**, and **Other open**. rvu loads threads for PRs you're involved in right away. It loads threads for **Other open** PRs when you select one. When you collapse a repo or group, you can still see whether you need to respond to any of its PRs.

Each PR row shows who needs to act, unresolved threads, conflicts, and failing checks. In **Settings > Appearance**, choose **Default** for two lines per PR or **Compact** for one. **Default** also shows the folder the PR is checked out in, with a dot for uncommitted changes.

rvu reopens the last folder, PR, and thread after a restart.

## Inbox and thread states

rvu tracks the main PR conversation, submitted reviews, and each code thread. It picks a state from your role, the latest replies, and PR activity. Hover over a state badge to see the reason.

| Thread state | Meaning |
| --- | --- |
| Needs you | Someone replied, mentioned you, or asked for your review. Also when you need to do something on your own PR. |
| Pending | All the comments in the thread are part of your review, which you haven't submitted yet. |
| Waiting | Someone else needs to respond. |
| Addressed? | The code under the comment changed, or the author asked you to review again. |
| Done for you | You marked the thread done. It shows up again when someone replies. |
| Resolved | The code thread is resolved on GitHub. |
| Quiet | No response is expected from you. |

**Inbox** (`g i`) shows **Needs you** threads from all your repos. It also shows your approved PRs when they're ready to merge or need you to deal with checks or conflicts. **Waiting** (`g w`) shows threads where you're waiting for someone else to reply.

In either folder, choose **All** (`f a`), **Mine** (`f m`), or **Reviewing** (`f r`). Under **View options**, choose **Group by stack and PR** or **Flat list**, and sort by **Longest waiting** or **Newest activity**.

Review requests appear in the PR's main thread. You can see who asked for your review and how big the change is.

Press `d` to mark a thread done in rvu. Press `Shift+D` to resolve or unresolve a code thread on GitHub. When you mark a thread done or resolve it, rvu opens the next open thread. In a PR's **Done for you** and **Addressed?** sections, you can resolve all the threads you're allowed to resolve at once. Right-click a thread to mark it read or unread.

**Drafts** (`g d`) lists every unsent draft by PR.

In **Settings > People & bots**, you can ignore accounts, count a bot's comments as a person's, or let a bot's reviews count. **Wait for every reviewer** is on by default. With it on, rvu waits for approval from everyone who reviewed or was asked. With it off, rvu uses GitHub's review decision, or a single approval when GitHub doesn't require reviews.

## Reading threads

When you open a thread, rvu takes you to the first unread message. Markers between messages show when someone pushed or left inline comments. You can fold any message to one line. Bot comments start folded.

- See the lines under review above each code thread. Click the path to copy it with the line numbers, as in `path:17-22`.
- Hover over a GitHub or Graphite link to see the PR, comment, commit, or code it points to.
- Click an image to zoom and pan.
- Watch videos in the thread.
- Hover over a code block to show its copy button. Click a folded code block to see the rest.
- Click inline code to copy it.
- A review's header lists its inline comments by file.
- Hover over a reaction to see who reacted.

Open a message's menu to quote it in a reply, copy its text, or copy its link. You can also edit or delete your own comments. In a code thread, choose **Copy thread for agent**. On a bot's comment, choose **Add to PR links…**.

rvu shows your reply right away, with **Sending…** beside it until GitHub confirms it.

## Replying and reviewing

The Markdown editor has **Write**, **Split**, and **Preview** modes. GitHub renders the preview. Type `@` to see people you can mention in the repo. In a code thread, choose **Suggest change** to edit the lines under review. Press `Tab` to indent code and `Shift+Tab` to remove an indent. Press `Cmd+\` to move the reply box below or beside the thread, and `Cmd+Shift+P` to show or hide the preview beside the text.

You can quote a comment in a reply, react with emoji, and edit or delete your own comments. Edits are kept as drafts until you save them.

Paste or drop an image or video to upload it. Uploading requires write access to the repo. For other file types, or if you don't have write access, choose **Copy text and open GitHub**. Paste your draft there and attach the file.

rvu saves your drafts as you type and keeps them after a restart. On your own PR, press `Cmd+Enter` to send a reply now, or `Cmd+Shift+Enter` to send it after the next push. When the PR's head commit changes, rvu asks before sending the queued replies. To send them without asking, turn on **Send queued drafts after a push** in **Settings > Replying**. rvu still asks first if the push looks like a restack. When rvu sends the reply, it replaces `{commit}` with a link to the PR's latest commit. If sending fails, the reply stays in **Drafts**.

On someone else's PR, choose **Start review** to save a code comment for a review, or **Add to review** if you already have one. New threads appear in a pink **Pending** section, where you can edit or delete your comments. GitHub stores the pending review, so you can start it in the browser and continue in rvu.

Hover over **Review** to see your pending comments. Click it to write your review, and choose **Comment** (`r c`), **Approve** (`r a`), or **Request changes** (`r x`).

## Managing pull requests

The PR header shows who has reviewed, which checks fail, and whether the branch has conflicts. Hover over the checks to see which GitHub Actions steps failed, when GitHub provides them.

- Edit the title in place with `e t`, or the description with `e d`.
- Add or remove labels.
- On your own PR, request reviews. Choose someone under **Reviewed** to ask them to review again.
- Switch your PR between **Draft** and **Open**, or close and reopen it.
- See where the PR is checked out, or check it out from the header. See [Worktrees](#worktrees).
- Step through a stack's PRs with `Shift+J` and `Shift+K`.

The PR has **Conversation**, **Files**, **Agent**, and **Search** tabs. Merged and closed PRs open in rvu too, with their threads.

rvu can show the type and scope of a conventional commit title separately, as in `fix(sync): retry failed requests`. Change the format in **Settings > Appearance**. Titles that don't match appear in full.

rvu shows links to Linear issues above the PR conversation. To show other links there, choose **Add to PR links…** on a bot's comment in the main conversation, and pick which links to show when the bot posts a similar comment. Manage those rules in **Settings > PR links**.

| Copy | Keys | Open | Keys |
| --- | --- | --- | --- |
| Branch name | `c b` | PR in the browser | `o p` |
| Checkout command | `c c` | File in your editor | `o e` |
| PR link | `c l` | Checkout folder in your editor | `o w` |
| PR title | `c t` | Terminal | `o s` |

Press `?` for the full list.

## What changed since

Choose a starting point in the menu beside the tabs: **All changes**, **Since you looked**, a review under **Since a review**, or a push under **From a push**. **Conversation** then shows threads with new messages or changes to their code, and **Files** shows what changed. If someone else has pushed since your review or last visit, click the button beside the tabs to see what changed since then.

In **Files**, rvu lists the files that changed since the starting point first, and shows what changed in each. In a thread, you can see whether each push changed the lines under the comment. If someone rebases or restacks the PR without changing its code, rvu shows no new code.

## Files

The **Files** tab shows a tree of changed files and their diffs, with the number of threads and agent items on each file. If you have a local checkout and the PR branch differs from GitHub, you can switch views.

- **Remote** shows the PR diff on GitHub.
- **Local** shows the diff for the committed changes on your local PR branch, including commits you haven't pushed.
- **Difference** shows how your local version of each file differs from GitHub's.

In **Remote** or **Local**, press `v` to mark a file seen and `n` to go to the next unseen file. If the file matches GitHub's version, rvu also checks **Viewed** on GitHub. If your local copy differs, rvu keeps the mark on your Mac. rvu highlights files that changed since you marked them seen. Generated files such as lockfiles start folded.

Click **+** beside a line number to comment on that line. Drag across several lines to comment on a range, or choose **Comment on file**. You can reply to a thread, resolve it, or mark it done in the diff. Threads appear inline or beside the diff.

Press `w` to show the whole file. You can also expand 20 hidden lines at a time without moving the code below them. Choose **Open in editor** to open the file at the line in the middle of the view.

Filter by file path, or use the **Comments** menu to filter by commenter or show only files with comments. Under **View options**, choose **Hide seen** or **Hide resolved**. In **Settings > Code**, change the diff layout, line numbers, wrapping, syntax themes, and code font.

The **Local** view shows threads only where the file content matches GitHub's. To compare versions, rvu may fetch the PR's latest commit into the local repo. rvu doesn't change your branches, tags, or working files when it fetches.

## Search

The **Search** tab (`Cmd+Shift+F` or `t s`) searches the files, comments, and agent items of the open PR or stack. Choose **Whole files** or **Changed lines**, and turn on whole word or match case if you need them. Select a result to see its file, thread, or item beside the list.

Press `Cmd+F` to find text in the window, including code in diffs. rvu highlights every match.

Press `Cmd+K` to open the command bar. Find PRs by number, title, branch, author, or repo, or paste a PR link. You can also look up people and commands, or run an action on the current PR.

## Stacks and the Overview

rvu detects a stack when one open PR uses another PR's branch as its base. It finds stacks you or other people made by hand or with a stacking tool.

Click a stack's name or press `g s` to open its page. It has four tabs:

- **PRs** shows the order of the PRs, including side branches, and who needs to act on each one. If a PR is ready but one below it isn't, it shows **Ready once the PR below is**.
- **Conversation** shows all the threads in the stack. Each thread shows which PR it belongs to.
- **Files** shows one diff for the PRs on the stack's main line, with their threads and agent items beside the lines they're on. Side branches are left out.
- **Search** searches the files, comments, and agent items of the whole stack.

On a stack, choose **All changes**, **Since you looked**, or a push to the top PR as the starting point.

The **Overview** (`g o`) shows the stacks and PRs you're involved in, across one repo or all of them. It groups them into **Your move**, **Ready to merge**, **Waiting on others**, and **Drafts**. Each row has bars for **Review**, **Checks**, and **Merge**. Sort by **Longest waiting** or **Newest activity**. Open a stack's row to see its PRs.

Press `x` in the Overview or on a stack's **PRs** tab to select PRs. Then change their draft status, request or remove reviewers, or add and remove labels. A partly ticked box means only some of the selected PRs have that label or reviewer. To change labels or reviewers, select PRs from the same repo.

Rename a stack with `e t`. Open the stack's menu to copy its name, links to all its PRs, or a checkout command.

With `gt` set up in a local checkout, rvu also shows your stacked branches that don't have PRs yet. rvu can detect Graphite, or you can choose it in **Settings > Repos**. With Graphite selected, PRs open in Graphite by default, and the checkout command you copy uses `gt get`. If Graphite restacks a parent PR without its child, the child's base may change to `graphite-base/<number>`. rvu keeps the two PRs in one stack when it has loaded both. [Graphite CLI](https://graphite.com/docs/command-line)

You can install `apfel` with `brew install apfel` to name stacks from their PR titles. This requires macOS 26 or later, Apple Silicon, and Apple Intelligence. The model runs on your Mac. The only PR data it gets is the titles. Choose the provider, change the naming instructions, rename all stacks, or turn naming off in **Settings > General**. [apfel](https://apfel.franzai.com)

## Activity

**Activity** (`g h`) shows what happened on the PRs rvu has loaded, by day, newest first. Read comments and reviews, and see review requests, pushes, and PRs opened, merged, or closed.

rvu groups updates to the same PR or stack that follow each other into one entry. The page shows today and the last earlier day with activity. Click the button at the bottom, such as **Show Thursday**, to add the previous day with activity. You can go back two weeks.

Filter by repo, by person with **People**, or by type with **What**. To filter by your role, choose **All** (`f a`), **Mine** (`f m`), or **Reviewing** (`f r`).

Click a line to open its thread at that message. Press `j` or `k` to move between entries and `Enter` to open the entry's PR or stack. Merged and closed PRs open in rvu.

A blue **You were here** line shows where you left off. rvu moves it when you leave the page or switch to another app, not while you're reading.

To see the full history of a PR or stack, hover over its entry and choose **Show only this PR** or **Show only this stack**. For a PR, the page goes back to the day it was opened. For a stack, it goes back to when its oldest open PR was opened. Press `Esc` or go back to see everything again.

## Documents

**Documents** (`g r`) lets you read and comment on Markdown files on your Mac, such as the plans and specs an agent writes.

Choose **Open > File…** or **Open > Path…**. You can also open a file from Finder, drop it on the window or the Dock icon, follow a link in another document, or `Cmd`-click its path in a terminal. Choose **Add to Documents** to keep a file under **Added**. Files you opened recently are under **History**.

Select text to comment on it, or add the selection to an existing comment. You can attach images to comments. Comments appear beside the text or between paragraphs.

Choose **Copy for agent** (`c a`) to copy your unsent comments, then paste them into your agent. Each time you copy comments, rvu starts a new round. Comments are marked **Unsent**, **Sent in round N**, or **Resolved**. If the text you commented on changes, rvu shows **Text changed**.

rvu updates the document as the file changes. Choose **Since round N** to see the changes highlighted in yellow. Press `m` to hide comments and changes. In the list, **Changed since you sent** shows the files that changed after you copied your comments.

Open the reading settings to change the font, text size, line spacing, and width. In **Settings > Documents**, choose the fonts and where comments appear. Open a document's menu to open it in your editor, show it in Finder, or copy its path.

## Agents

In **Settings > Agents**, enter the shell commands rvu uses to run your agent. You can start from the Claude Code or Codex example. Only the command that starts it in the background is required.

| Command | What it's for |
| --- | --- |
| Start, in the background | Questions and prompts in the background |
| Follow up | The next message to the same session |
| Fork | Questions about an item, in a copy of the session that made the report |
| Start, in a terminal | Prompts in a terminal |
| Continue, in a terminal | Resuming a session in rvu or in your own terminal |

Open the **Agent** tab (`t a`) to read agents' reports on a PR. Only you see them. Each report lists items, such as a problem along with the code that shows it.

Choose **Agree** (`a`), **Done** (`d`), or **Dismiss** (`x`) for each item, and add a note if you like. In the **Run** menu, rvu selects the items you agreed with by default. On the **Files** tab, you can read and answer items beside the lines they're about. Choose **Comment on the PR** to draft a comment or reply from an item.

Choose **Ask agent** on a thread or on lines in a diff. To ask about an item, type your question below it. Answers stay in rvu. Choose **Use in a reply** or **Use in a comment** to put an answer into a draft. To use another agent, choose **Copy for agent** (`c a`) and paste the thread or item, with its code, into it.

For questions and background prompts, agents use the folder the PR is checked out in. If it isn't checked out, rvu makes a separate worktree for them. rvu asks which folder to use if there are several, or if the checkout is missing commits from GitHub. Choose **Continue in terminal** to resume an agent's session after it ended. [Agent tab reference](SPEC.md#agent-tab)

## Inspect

Choose **Inspect** above a PR's description to have an agent describe what the PR does and look for problems. It runs these steps:

- **Behavior.** The agent describes what the PR does.
- **Problems.** The agent looks for problems and links each one to the behavior it affects.
- **Check.** For each report, rvu starts a new agent session that checks each item against the code and tries to prove it wrong. If the agent disagrees, it explains why.

If the agents disagree, the second explanation shows in an orange box.

The results are at the top of the **Agent** tab, and rvu sends one notification when the inspection finishes. In **Settings > Inspection**, choose which steps run and which action checks the reports. You can use the same agent for every step. [Inspection reference](SPEC.md#inspection)

## PR actions

An action is a prompt for an AI agent or a shell command. Define it in **Settings > Actions** and run it from **Run** in the PR header or from the command bar. There are examples to start from, such as **Address comments** and **Test**, and **Behavior**, **Problems**, and **Check** for [Inspect](#inspect).

rvu runs commands and terminal prompts in the folder the PR is checked out in. If there are several, rvu asks which one. If there's none, rvu asks how to check the PR out, then runs the action. Turn on **Checks out the PR** for an action that checks it out itself. Background prompts need a local checkout of the repo, but not of the PR.

Prompts go to an agent you set up in **Settings > Agents** (see [Agents](#agents)), in rvu's terminal or in the background. In the **Run** menu, add a note and choose which comments and reported items to include. rvu shows when an agent needs your input. You can resume a session after it ends.

rvu runs commands with your login shell's environment, and sets these variables about the PR.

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

When you run a command in the background, you can see its output in a read-only terminal. Run it in a terminal if you need to type. Press `Cmd+J` for the current PR's runs, or open **Actions** (`g a`) for runs across repos. Runs continue when you close the window, and rvu asks before quitting with active runs.

Press `o s` to open a shell in the PR's checkout, in the runs panel. You can also click the terminal button in the runs panel, or choose **Open terminal here** from the menu of the checkout badge in the PR header. If a shell is already open for the PR, rvu takes you to it.

`Cmd`-click a link or file path in a terminal to open it. Web links open in your browser, Markdown files in [Documents](#documents), and other files in your editor, at the line if the path has one. [PR action reference](SPEC.md#pr-actions)

## Worktrees

**Worktrees** (`g t`) lists every checkout folder of your repos. See which PR or branch is checked out, how many files have uncommitted changes, and how many commits the branch is ahead of or behind GitHub.

The PR header shows the folder the PR is checked out in. If there's none, click **Check out** to use your main checkout, or open its menu to make a worktree next to it. rvu only switches branches when you check out a PR or run an action that does.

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

Press `j` or `k` to move through a list. Press `n` to go to the next thread or agent item you need to act on. In **Files**, it goes to the next unseen file. In **Actions**, it goes to the next unread run. In a list of PRs, it goes to the next PR you need to act on.

Press `→` or `l` to move from a list into the content beside it. Scroll it with the arrow keys, Space, and the Page keys. Press `←` or `h` to go back to the list. A thin blue line shows which pane the keys act on. Press `Cmd+←` or `Cmd+→`, or use the mouse's side buttons, to go back or forward.

## Menu bar and notifications

Click the menu bar icon to read your inbox from any app. Click a thread to open it in rvu, `Cmd`-click to open it in the browser, or right-click to mark it read, unread, or done in the panel.

rvu notifies you about new **Needs you** threads, review requests, and approved PRs that are ready to merge or need attention. You also get a notification when an action finishes or needs your input, and when an agent answers. If more than three thread notifications come at once, rvu groups them into one.

In **Settings > Notifications**, choose which notifications you get and whether the Dock shows the inbox count. In **Settings > General**, you can hide the menu bar icon or start rvu in the background at login. rvu keeps running when you close the window.

rvu checks for updates at launch and every six hours. To check now, choose **rvu > Check for Updates…**.

## Appearance

In **Settings > Appearance**, change the theme, zoom, thread text size, and maximum content width, and choose the PR list density and whether to show profile pictures. `Cmd+=` and `Cmd+-` zoom the window. `Cmd+Shift+=` and `Cmd+Shift+-` change the text size of threads and documents. `Cmd+B` shows or hides the sidebar.

## Data storage

rvu is a single-user app. It calls GitHub directly using your `gh` login. The token stays in memory in the Rust backend. Cached GitHub data, drafts, agents' reports, read markers, and settings are stored in `~/Library/Application Support/dev.pabueco.rvu/rvu.db`. You can read cached conversations offline. Removing a repo clears its cached data.
