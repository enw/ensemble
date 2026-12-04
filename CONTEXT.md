# Ensemble — glossary

The words Ensemble uses, in the window and in the code. Use them exactly; if the code and this file disagree, one of them is wrong.

| Term | Meaning |
|---|---|
| **Project** | The unit of work: one conversation with the PM, the briefs it produced, the folder it works in, and places for its documents. |
| **Sample project** | A built-in project with scripted replies and one sample brief, for exploring without a model. The only kind of project without a folder. |
| **Conversation** | The messages between you and the PM inside one project. A project has exactly one. |
| **Queued message** | A message sent while the PM was busy. Everything queued is sent together as one message when the current reply arrives. |
| **Brief** | A short statement of a change: what changes, what stays the same, and how to check it. Written by the PM, or built in for a sample project. |
| **Project document** | A standing document a project carries beside its briefs: data model, design system, architecture, glossary. Placeholders so far. |
| **Folder** | The directory a project works in: empty to begin with, or existing code. Always tracked by git with at least one commit. Chosen by the user, approved by the main process, never sent to the PM. |
| **Setting up** | Giving a chosen folder its first commit, after consent: a starter project if it is empty, the files as they are otherwise. |
| **PM** | The local model in its role of clarifying scope and writing briefs. It answers one request at a time. |
| **Engineer** | The experimental role that proposes a one-file change for a brief, checks it in containers, and can apply it. |
| **Lane** | A project shape the Engineer supports, and what differs for it: which files it reads, which it may edit, how it is checked. |
| **Run** | One Engineer attempt for one brief, folder and target file, from committed HEAD to a checked result. |
| **Apply** | Writing a run's tested bytes to the one target file, after separate consent. |
| **Receipt** | The single-use, window-bound proof that a run passed, required by Apply. |
| **Command** | One thing the user can do. Every button, shortcut and palette entry runs a command. |
| **Reversal** | How a command's effect is undone and redone. |
| **Activity** | What is working now and what is waiting, shown in the floating Activity panel. |
| **Outside control** | Letting another agent on this computer read the projects and run commands, over the Model Context Protocol. Off unless the user turns it on. |
| **Navigation** | The left panel: the list of projects and their briefs. |
| **Project panel** | The middle panel: the open project's folder bar and conversation. |
| **Workspace** | The right panel: the open project's briefs and project documents. |
| **Layout** | The order and widths of the three panels. |
| **Saved state** | Everything kept between launches: the projects, which one is open, and the theme. Stored in `workspace.json`, a file name kept from before these terms were settled. |

## Avoid

- **Canvas** for the Workspace panel, and **workspace** for the layout or for the saved state.
- **Project** for a folder.
- **Live** for a project or brief that uses the PM. Say what it is not: a sample.
