# Ensemble — Product brief

**Status:** Draft for review · 2026-11-27. The intent below is unchanged; [Where the prototype is today](#where-the-prototype-is-today) records how far the code has got.

## The job

> When I have a rough idea for a software change, help me settle the scope before code gets written, so I can hand it off without having to restate what I meant halfway through implementation.

**Who we’re starting with:** developers and technical leads who already delegate work to a coding agent but still find themselves stepping in to clarify scope.

**What we know:** scope clarification is the work the user takes back over today. **What we’re testing:** whether a PM-led conversation helps them catch consequential misunderstandings earlier, without replacing rework with an intake questionnaire. If a direct chat with an Engineer does that just as well, the PM hasn’t earned its place.

## The first product

An **Electron desktop app with one chat**. You talk to the PM. The PM turns a rough request into a brief you can approve, then hands it to one full-stack Engineer. You stay in the same conversation from request to review.

- **PM:** Understands the outcome, reads relevant repo context, proposes the smallest change that meets the goal, and asks only about choices that would materially change what gets built. Owns the handoff just as much as the questions.
- **Engineer:** Owns implementation and tests across the stack. Works from the approved brief. If the repo makes that brief unworkable or exposes a consequential product choice, the Engineer stops and asks the PM to bring it back to you rather than silently expanding the work.
- **Not in v1:** Standing Design, Research, or Tester agents. The Engineer tests their work and the PM reports the evidence and gaps. Add a separate role only if a real workflow shows that the core team can’t cover it well.

## The first conversation

1. **Point Ensemble at one local repo and ask for a change.** No form to fill out or agent to pick.
2. **Clarify scope in chat.** The PM inspects the repo read-only before asking things the code can answer. For choices that need you, it explains what would change and offers a recommendation. For straightforward requests, it can propose a brief without asking a question.
3. **Review the brief in chat.** It says **what changes, what stays the same, and how we’ll know it works**. Material assumptions are visible. You can revise it in plain language. An explicit **Approve & build** action authorizes the displayed revision; no edits before approval. A material scope change needs fresh approval.
4. **Follow the work without leaving chat.** Lightweight status shows whether the PM is clarifying, the Engineer is working, or the run needs your input. You can stop active work. Stopping does not undo changes already made.
5. **Review the result.** The PM shows what changed, where to see the diff, what checks actually ran and their results, and what wasn’t verified. Nothing is pushed or deployed.

**Illustrative exchange:** You ask, “Add sorting to my bookmarks.” The PM sees that the app already lists newest first and supports search and tag filters. Rather than reopening those decisions, it proposes: “Add Title A–Z. Keep Newest first as the default, preserve search and filters when sorting, and don’t save the choice across reloads. Should the choice persist?” Your answer changes the brief before the Engineer touches code.

## First milestone: Electron walking skeleton

Build the desktop workspace before building the software-delivery workflow. The reference suggests a quiet surface with compact controls, not a dashboard that fills every inch. The three areas are distinct and positionable:

| Area | Purpose | Enough for the skeleton |
|---|---|---|
| **Navigation** | Choose what you’re working on | Switch between two sample conversations |
| **Chat** | Talk to the PM | Send a message and get a clearly labeled scripted reply |
| **Workspace** | Keep the thing you’re reviewing visible beside the conversation | Open a sample scope brief from the PM’s reply |

**One test drive:** Launch Ensemble, choose a conversation, send a message, open the brief in Workspace, then reposition the areas without losing the conversation or the brief. Suggested starting layout: Navigation left, Chat center, Workspace right. Start with dockable, resizable panels in one window; free-floating areas are an open design choice, not a requirement for the skeleton.

No model credentials, repo access, real approvals, or Engineer runs are needed for this pass. It tests whether the three areas work together, not whether the PM is good at clarifying scope.

## Where the prototype is today

The walking skeleton is built and the prototype has moved past it. [README.md](README.md) describes exactly what it does; this is how that compares with the intent above.

| Intended | Today |
|---|---|
| PM clarifies scope in chat and writes a brief | **Working.** A local model asks one targeted question or drafts a brief, and revises it as you talk. |
| Suggested next steps | **Working.** Three always sit above the message box. A new project starts from a one-line seed (a hello world or a small website). After a question they are the PM's three replies. Once there is a brief, the first is the next step for it: open, implement, apply, then the next change. The local model's suggestions are uneven. |
| Every project works in a git-tracked folder | **Working.** A project needs a folder before the PM will talk. An empty folder gets a starter project that prints and serves a page, and a first commit; untracked files get a first commit. |
| PM reads the repo before asking | **Partly.** With your consent the PM is given the folder's committed file names, the lines matching your request, and an outline of what the matching files define. It does not read whole files, and it cannot go looking for more. |
| Brief says what changes, what stays the same, and how we'll know | **Working.** Every revision is kept and listed under its project. |
| **Approve & build** tied to a revision | **Partly.** There is no approval of a brief as such; choosing a folder asks once for everything the folder will be used for, a run needs no further confirmation (it writes nothing and runs sandboxed), and Apply asks every time. |
| One full-stack Engineer | **Narrow experiment.** It proposes a one-file change for a dependency-free Node project of any size up to 200 files, or for Ensemble itself, checks it offline in the macOS sandbox (lint, build, test; Ensemble's own checkout still uses Docker), tries again up to three times when a check fails, and applies it only after a second confirmation. |
| Changes land somewhere safe to review | **Working, differently.** The Engineer works from committed HEAD and shows a diff; Apply writes one file, commits just that file as Ensemble for a Node project so the next change builds on it, and refuses if the project has moved. |
| Status, stop, and a PM-written handoff | **Not yet.** Results show what ran and whether it passed, but a run cannot be stopped and the PM does not report on it. |
| Local history survives reopening the app | **Working.** Each project's conversation, briefs and folder are saved locally. Engineer results are not. |

Two things have grown beyond the original brief. A **project** is now the unit of work: it owns a conversation, a folder and a list of briefs. And each project has places for **standing documents** (data model, design system, architecture, glossary), which are empty placeholders while we decide how they get written.

## Direction: every brief traces to a person

**Status:** Agreed direction, 2026-11-30. Nothing in this section is built yet; v1 comes first.

Ensemble today starts at a requested change and ends at a tested diff. Nothing asks who the change is for, or whether it made a difference. The direction is to stretch the same three panels over the whole loop, from understanding users to learning what worked, without making briefs heavier.

> Every brief traces to a person and an observable difference, and the project remembers what was learned.

| Stage | Today | Direction |
|---|---|---|
| **Understand** | Nothing | A project starts from who it serves and what they are trying to do, kept in a **Users and jobs** document, with an **Evidence** document for quotes, observations and numbers. |
| **Decide** | The PM asks about scope | The PM asks about impact first: who has this problem, what they do today, what would be different. It challenges solution-first requests and proposes the smallest change that would test the idea. |
| **Define** | A brief says what changes, what stays the same and how to check it | The same brief plus one line: **for whom, and what should be different.** Briefs stay a flat list with no steps or statuses. |
| **Build** | The Engineer proposes, checks and applies | Unchanged. |
| **Learn** | Nothing | After a change is applied, the project asks whether it made the difference. The answer goes in a project-level **Learnings** log, which the PM reads before writing the next brief. |

### Decided

1. **The PM needs a stated user.** It does not write a brief until it can say who the change is for. This is a requirement, not a nudge.
2. **User-facing documents sit alongside the existing ones.** Users and jobs, Evidence and Learnings join Data model, Design system, Architecture and Glossary; they do not replace them.
3. **"Did it work?" is answered in three ways, in this order of arrival:** by the user's own judgement; by synthetic testing, meaning a scripted run of the user's task against the built change to see whether the stated difference shows up; and eventually by usage data.

4. **The PM writes the user-facing documents from the conversation.** The user corrects them; they are not a form to fill in.
5. **Usage data means real usage.** It is not simulated or estimated.
6. **An existing brief with no stated user is flagged, not blocked or rewritten.**
7. **Bug fixes go through the same loop.** A fix is a brief like any other: the stated user is whoever hits the bug, the difference is the behaviour they should get instead, and the evidence is how to reproduce it.

### What should make it work

- A brief with nobody behind it cannot be written, so the question gets asked every time.
- Evidence and learnings sit beside the briefs in Workspace, so a project with nothing behind its briefs looks bare.
- A project's first line is the difference it is trying to make, not its feature list.

### First steps, after v1

1. Add "for whom, and what should be different" to the PM's prompt and to the brief, and have the PM hold back a brief until it has a user.
2. Give Users and jobs and Evidence real content.
3. Ask "did it work?" after Apply and keep the Learnings log.
4. Add a synthetic test of the user's task to the Engineer's checks.

### Still open

- What a synthetic test is concretely for each project shape, and where it runs. To be worked out when we get there.
- How real usage data reaches a local-only tool.

### Also to explore with this app

These are interests, not commitments, and none is designed yet.

- **Memory.** What a project, and the PM, should remember between conversations and between projects, and what the user can see and correct of it. Learnings and Evidence are the first pieces.
- **Focus.** How the app keeps attention on one thing: what is in front of the user, what waits, and what the PM is allowed to interrupt with.
- **Conversation.** What the exchange with the PM should feel like beyond question and answer: steering, queued messages, and when it should push back.
- **Operating Ensemble from outside, as an MCP server.** Built on 2026-12-01 as *outside control*: off by default, loopback only, token required. An agent reads the projects, runs the window's commands and reports its plan in the Activity panel. Still to explore: what an agent should be allowed to do unattended, and whether the PM and Engineer should themselves be driven this way.

## First useful workflow: from chat to approved brief

Once the workspace is usable, replace the scripted exchange with a PM that can clarify a real request. Then add the Engineer handoff. Across those two increments, the app needs:

- A local repo picker and the selected repo visible in the conversation.
- One compact, editable-through-chat brief in the timeline, with an approval action tied to that revision.
- Clear working, blocked, stopped, and finished states, with access to the diff and check results from the final handoff.
- Local conversation history so reopening the app doesn’t lose the brief or the result. Running jobs after closing the app is not a v1 requirement.

**Out of scope:** multi-repo runs, an agent dashboard or marketplace, background scheduling, shared agent memory, remote deployment, PR automation, and custom workflow builders.

## How we’ll know it’s worth building further

Try it on a few real changes, including one straightforward request and one where an unstated assumption matters. Compare with how we’d normally hand each off to a coding agent. Record:

- What the PM resolved from the repo versus what the user had to answer.
- Which assumptions or scope boundaries changed before approval, and which still caused corrections after implementation started.
- Whether the user can tell from the brief what they’re approving, and from the handoff what was actually verified.

**Success looks like less scope-related rework without more back-and-forth for simple changes.** The number of agents involved is not a success measure.

## Decisions for review

1. **First trial:** Start with one feature in an existing local repo, rather than generate a new app. Which repo and change will give us an honest test of scope clarification?
2. **Implementation lane:** Where should the Engineer’s changes land for review? Default proposal: an isolated local worktree so it can’t overwrite the user’s in-progress edits.
3. **Workspace layout:** Start with repositionable panels inside one window, or is free-floating placement central to what the skeleton should test?
4. **Project documents:** Who writes a project's standing documents: the user, the PM, or are they derived from the folder? The set is settled as the current four plus the user-facing ones in [Direction](#direction-every-brief-traces-to-a-person).
