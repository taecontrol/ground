# Ground: product shape

Status: accepted by the owner. Nothing here is built yet. This document says what Ground does. When the code settles how it does something that is hard to change later, such as the data model, the public MCP contract, or a security boundary, that goes in an architecture decision record (ADR) in `docs/adr/`, and this document points to it.

## What Ground is

Ground is where a group of people and their agents keep what stays true. It holds what they decided and why, the facts and documents they work from, the questions that still need a person to answer them, and what each agent has learned.

Chat tools such as [Buzz](https://github.com/block/buzz), a self-hostable workspace where people and agents share channels, carry the live conversation, which is fast and mostly disposable. Ground keeps the conclusions. An agent that joins a project should be able to read Ground and answer four questions: what was decided and why, what is still unknown, where the evidence is, and what it can do without asking again.

Ground trusts the people who use it. It gives them flexible pieces and lets them edit or delete anything they own, instead of guarding them against their own choices.

The name comes from *ground truth* and from electrical ground, the common reference that every part of a circuit measures against. The design is sober, technical, and clean, and Ground never markets itself as "AI".

## Who it is for

The same code serves three cases:

- One person and their fleet of agents, in a personal instance.
- A small group, such as two partners who share some Spaces and keep others private.
- A company that runs its own Ground for its people and agents, often installed and adapted by a consultant.

## Why a new project

Ground replaces [OS](https://github.com/taecontrol/os), the owner's earlier tool for agents. OS was built around one user who owns every record. Its Inbox showed the full audit log, so every agent write arrived as unread noise. Its phone push module was rarely used. Its tasks were rigid, and agents ended up creating tasks only to ask questions. OS code and ADRs are input, not a template.

OS stays in production until Ground can import its notes and attachments.

## Communities

A **community** is one Ground instance at one URL. It has its own members, Spaces, data, and MCP server. MCP, the Model Context Protocol, is the standard way AI agents call tools on a server. Nothing crosses from one community to another. In v1 each community is its own deployment, which keeps client companies fully apart and the data model simple.

Anyone can run their own community, or join one that someone else runs, including a large shared one that many people join. A person uses one app and adds each community they belong to, then switches between them, as in Buzz. For example, one person might belong to `Personal`, to `Studio` shared with a partner, and to `Acme` for a client company. Each community has its own address, its own MCP endpoint, and its own account for each person, and the app keeps one session per community. A single identity that works in every community, as in Buzz, can come later. Every instance serves the same web app, including the community switcher, so a self-hosted community works on its own and nobody depends on a central app. The app never shows records from two communities in the same view.

## Spaces

Inside a community, work lives in **Spaces**. Spaces are flat, like Buzz channels, and a Space never contains other Spaces. A Space is one of three kinds:

| Kind | Who belongs |
|---|---|
| Private | One person, plus the agents they add |
| Shared | A named group of members |
| Common | Every member of the community |

A member sees a Space only when they belong to it. Nobody else can see that it exists.

A community has two roles. Admins invite and remove members and manage permissions. Any member can create a Space and add others to the Spaces they belong to, as in Buzz channels. A person can add an agent only to a Space that person belongs to.

## Members and agents

People and agents are both **members** of a community. Each agent has its own name and credential, and a person who is responsible for it. Agents belong to Spaces the same way people do. Every record shows who wrote it, and whether that author is a person or an agent.

## One MCP server per community

Each community serves its own MCP endpoint at its own URL, with its own sign-in. A bot connected to two communities holds two separate connections, with different servers, credentials, and tool calls. No tool takes a community argument, so a call to one community cannot read another. Inside a community, a connection reaches only the Spaces its agent belongs to, with read or write permission per Space.

## The four parts of every Space

### Decisions

A decision records what was decided, why, who decided it, when, which sources support it, and which earlier decision it replaces. A correction is an edit, and every edit keeps the previous version. A change of mind is a new decision that replaces the old one. The old one stays, marked as replaced, and the two link to each other. Ground cannot tell a correction from a change of mind, so whoever writes chooses.

### Notes

Notes are the living context of the Space: facts, documents, processes, and their attachments. They are Markdown, people can always edit them, and both people and agents can search them by keyword and by meaning. Search by meaning is the OS feature agents use most today.

### Open questions

An open question waits for a person to answer it. It records who asked, who it is for (one member or anyone in the Space), what it blocks, and its source. A question is open, answered, or dropped, and it stays on the home screen until it is answered or dropped. A person can turn an answer into a decision in one step, and the two stay linked. Open questions are not tasks.

### Agent memory

Agent memory is what an agent has learned in a Space: preferences, rules, and corrections. Each entry belongs to one agent. Every person in the Space can read and edit it, so a person can fix what an agent understood wrong. A rule that every agent should follow is a note or a decision. The agent reads its memory through MCP when it starts work, and every edit keeps the previous version.

## How writes work in v1

Version 1 has no approvals and no review queues. Agents write directly. Every write records its author, the client it came through (the app that made the call, such as Claude Code or the Ground web app), the time, and its source: a link or a short reference to a chat thread, an email, a call, or a commit. People can edit or correct anything, and every record keeps its versions.

People in a Space can delete any record in it: a decision, a note, an open question, a memory entry, or an attachment. An admin can delete a whole Space. A deletion removes the record and all its versions, because a company may need data truly gone. Review steps or curation rules come later, and only where real use shows they are needed.

## Opening Ground

A community's home screen shows what waits on you: the open questions addressed to you or to the Spaces you belong to, grouped by Space. Nothing else counts as unread. Activity, meaning who changed what and when, is a history you can browse on each record and each Space. It never shows a badge or an unread count.

Ground has no notification or push module. Interruptions reach people where they already talk to their agents, such as Buzz or a chat bot. The agent that opens a question in Ground is the one that tells the person about it there.

## How context gets in

In v1, agents bring context in only through MCP, and people write in the Ground app. Bots that already read chats, email, or calls write into Ground and cite the source. Automatic ingestion, such as importing email or transcripts or listening to Buzz channels, is a separate optional module for later.

## Core and modules

The **core** stays small and stable. It holds communities, members and agents, sign-in, Spaces and permissions, the MCP server, authorship and version history, search, file storage, and the four parts of every Space.

**Modules** are optional, and each community turns on the ones it wants. Tasks comes first. Ingestion can follow, and so can a Buzz bridge that turns a Buzz thread someone marks as settled into a decision or a note. A company can build its own module outside the core repository, against a stable module interface, so it keeps receiving core updates without a fork. An update to an instance should be a change an agent can apply on its own: move to the new core version, run its migrations, and confirm that the instance's modules still work. How modules are packaged belongs in an ADR.

## Stack

Ground uses the same stack as OS: [Laravel for Rust](https://laravel.com/rust/docs/installation), a Rust port of the Laravel web framework, with an Inertia and React web app, deployed to Laravel Cloud. OS already solved MCP, OAuth, Space permissions, and semantic search on it, so Ground can learn from that code. The first ADR records this choice.

## License

Ground is open source under the Apache License 2.0, which lets companies install and adapt it.

## The Tasks module

Tasks is optional and flexible, in the style of Notion. Each community or Space defines the fields it needs, such as text, choice, person, or date, and the views it needs, such as table, board, or list. A community that leaves Tasks off sees nothing of it. An agent that needs an answer opens a question, never a task.

## Examples

1. After a call with a client, a bot records the decision "We bill monthly, not per order", with the reason, who decided it, and a link to the call summary. It appears in the `Billing` Space of the `Acme` community, with the bot as author and the source link.
2. A month later the client changes its mind. A new decision replaces the first one. Both stay visible, and the first one is marked as replaced, with a link to the new one.
3. A coding agent cannot continue without knowing which tax rule applies. It opens a question for the project lead in that Space. The lead opens Ground, sees the question on the home screen, answers it, and turns the answer into a decision with one action.
4. A person finds the agent memory entry "Never use library X" and changes it to "Prefer library Y in new code". The agent reads the corrected entry the next time it starts, and the old wording stays in the history.
5. One bot is connected to `Personal` and to `Acme`. When it searches `Acme` for "invoice", results come only from `Acme` Spaces it belongs to. Its `Personal` connection never sees `Acme` data, and the other way around.
6. A partner's private Space does not appear for any other person, or for any agent the partner did not add. The Space the two partners share appears for both of them.
7. One company turns on Tasks with the fields Owner, Due, and Stage and a board view. Another company leaves Tasks off and sees no trace of it.
8. A person deletes a decision that was recorded in the wrong Space. It disappears with its versions, and the decision it had replaced stays as it was.
9. An agent with only read permission in a Space tries to record a decision there. Ground refuses the write and says the agent cannot write in that Space, without revealing any other Space.

## Not in v1

- Notifications or phone push.
- Approvals or review queues before a write.
- Nested Spaces.
- Automatic ingestion of email, transcripts, or chat.
- Search or views that span more than one community.
- Importing the data from OS. That happens once Ground is ready.
