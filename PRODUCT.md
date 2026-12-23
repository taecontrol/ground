# Ground: product shape

<!-- impeccable:product-schema 1 -->

Status: accepted by the project owner. When the code settles how it does something that is hard to change later, such as the data model, the public MCP contract, or a security boundary, that goes in an architecture decision record (ADR) in `docs/adr/`, and this document points to it.

## Platform

web

## What Ground is

Ground is shared memory and visible work for a group of people and their agents. It keeps what they know in one place that does not belong to any agent vendor, so every agent a person uses, whether it runs in Claude Code, Codex, Gemini, or anything else, reads and writes the same information, and other people and their agents can share it.

Ground solves a visibility problem with two parts:

- **What we know.** Decisions, procedures, facts, and what agents have learned live in notes that people and agents can search, read, and correct.
- **What we are working on.** In many companies only the technical team can see its work, in a tracker nobody else opens. Every other department has nothing. In Ground, every Space has a board that people and agents keep, so anyone can see what each area is doing, who is doing it, and what has stopped.

Home brings together what needs your attention, what people and agents are working on, and what they finished across Spaces. You can answer a brief question on the note or continue the conversation in a chat tool such as [Buzz](https://github.com/block/buzz).

Ground stores the information, and agents do the upkeep. Capturing a meeting, cleaning up duplicates, finding contradictions, and copying a tracker into a board are work that agents do on top of Ground through MCP or the HTTP API.

Ground trusts the people who use it. It gives them flexible pieces and lets them edit or delete what they can reach, instead of guarding them against their own choices.

The name comes from *ground truth* and from electrical ground, the common reference that every part of a circuit measures against. The design should make a person want to use Ground: a bold way in and a sober, technical, clean inside. `AGENTS.md` holds the design line. Ground never markets itself as "AI".

## Positioning

Three things set Ground apart:

- **Memory that no agent vendor owns.** Every agent a person uses, whichever vendor runs it, reads and writes the same notes through MCP.
- **Agents are members.** Each agent has its own name, credentials, and owner, and never reaches more than its owner can at that moment.
- **Work that every department can see.** Every Space has a board, so areas outside the technical team can see what each area is doing, who is doing it, and what has stopped.

## References

Ground's two main references are Buzz and [Notion](https://www.notion.com). When a question about how Ground should look or behave is open, look at how they solve it first.

From Buzz, Ground takes how people and agents belong: a community is one installation at one URL, Spaces are flat like channels, and agents are members like people, with their own names, credentials, and owners.

From Notion, Ground takes how notes and work feel: a note is a page that people edit in place, a card on a board opens as that page, and the same cards show as a board or a list. The editor edits headings, lists, checklists, and tables in place, and stores them as Markdown so agents read the same text. Ground does not take Notion's fields that each database defines; every Space uses the same card properties.

## Brand commitments

The Design section of `AGENTS.md` binds every screen: the bold way in and the calm inside, the mark of three upright sheets, the ultramarine, the typefaces, and the layered-plates drawings. It is the only place that defines them. Ground never calls itself "AI" in the product, its copy, or its design.

## Who it is for

The same code serves one person with their agents, a small group such as two partners, and a company that runs its own Ground for its people and agents, often installed by a consultant. Version 1 is built for the first two. Company mode comes later (see [Later: company mode](#later-company-mode)).

The web app is designed first for a person who is not technical. They keep one area's board by hand, and they open the home screen to learn what each area is working on, what has stopped, and what needs them (acceptance test 3). The person who installs Ground and connects agents is technical, and comes second.

## Why a new project

Ground replaces [OS](https://github.com/taecontrol/os), the project's earlier tool for agents, and the memory part of Nook, a store for memories and secrets. Both were built for one person. OS showed every agent write as unread noise, its tasks were rigid, and agents created tasks only to ask questions, which sent too many notifications. Ground is built for many people and their agents from the start. OS code and ADRs are input, not a template.

OS and Nook stay in use until Ground imports their data (see [Export and import](#export-and-import)).

## Communities

A **community** is one Ground installation at one URL, such as a person, a pair of partners, or a company. It has its own members, Spaces, data, and MCP server. MCP, the Model Context Protocol, is the standard way AI agents call tools on a server. Nothing crosses from one community to another, and no tool takes a community argument.

A person who belongs to several communities opens each one at its own address, in its own browser tab or as its own installed app. Version 1 has no switcher between communities. Whoever runs a community can read its database, and the product says so.

## Members: people and agents

People and agents are both **members** of a community, as in Buzz. An agent is a member that is software, such as a chat bot or a coding agent. It has its own name, its own credentials, and an **owner**: the person who created it and answers for it. Every record and every change shows which member made it, and agents carry a visible badge.

Anyone can create agents. They start with no access to any Space. The owner can rename, pause, resume, or delete their agents. An admin can block, unblock, or delete any agent. Everyone in the directory can see whether an agent is paused or blocked. Lifting one restriction leaves the other in place (see [ADR 0008](docs/adr/0008-owner-pauses-and-admin-blocks.md)). While either restriction applies, the agent cannot read or write in any Space or receive new card assignments. Its existing cards stay assigned. Otherwise, an agent can receive a card in any Space it can read.

When a person leaves the community, their agents stop working permanently, even if the person joins again. Deleting an agent or removing its owner preserves the agent's name on notes, assigned cards, and history.

In version 1, agents connect to MCP and the HTTP API only through OAuth ([ADR 0010](docs/adr/0010-oauth-only-for-agent-connections.md)). Ground supports dynamic client registration so a standard MCP client such as Claude, ChatGPT, Claude Code, or Codex can connect without prior setup in Ground.

On the consent screen, the owner sees the callback address and the domain that publishes the client's metadata, when available, and chooses one of their existing agents or creates a new one. The screen shows what the agent can access. For a new agent, it explains that the agent cannot read any Space until the owner grants access on the Members page or from the Space’s member list. Connecting a client leaves the agent's access unchanged. If the owner approves a new agent and the client never finishes connecting, the agent stays in Members with no access.

Each connection is a named **credential** for one agent. A client that uses both MCP and the HTTP API needs a separate connection for each ([ADR 0011](docs/adr/0011-ground-owns-agent-credentials.md)). The owner chooses when each connection expires, with 90 days selected by default and an option for no expiry.

An agent can have several connections. Its owner or an admin can revoke any one of them without affecting the others. Ground checks the credential on every call, so revocation takes effect on the next call. Pausing or blocking an agent suspends all its connections and prevents new ones. Once both restrictions clear, only unexpired, unrevoked connections work again. Ground permanently revokes them all if someone deletes the agent or if its owner leaves the community or is removed.

A community has one special role for people. **Admins** invite people with copyable one-time links, so no mail server is needed, remove people, and make other people admins or take that role away. Ground shows an invite link once, when it is created. The link brings in one person, expires after 7 days, and an admin can revoke it sooner. Every person sees who belongs to the community and who is an admin. Only admins see email addresses, pending invite links, and former members. Any person can leave the community on their own from their account page. The person who installs a community is its first admin, and a community always keeps at least one admin: the only admin makes someone else an admin before giving up the role or leaving. The decisions about members, credentials, and access are recorded in [ADR 0001](docs/adr/0001-agents-are-members-clamped-to-their-owner.md), [ADR 0002](docs/adr/0002-one-access-boundary-for-every-call.md), and [ADR 0003](docs/adr/0003-oauth-credentials-without-refresh-tokens.md). In version 1 a person cannot be read-only.

People sign in with a passkey, never a password. A passkey is a key that their device or password manager keeps and unlocks with Face ID, a fingerprint, or the device PIN. On another device, a person uses a passkey that their password manager syncs, or signs in through the browser's QR code. They can also confirm with an existing passkey to create a short-lived, single-use link that adds a passkey on the new device. In their account, a person sees their passkeys, names them, and removes the ones they no longer need. Removing a passkey signs out their other devices. A person who has lost every passkey asks the operator, who approves the recovery from the deployment console; no admin can recover or enter another person's account. The operator approves the creation of the first admin account from the console the same way. A session ends after 30 days unused, or after 90 days at most. Passkeys belong to the community's domain, so a community picks its domain before it invites anyone. A person who left or was removed can be invited again with the same email, and comes back as a new person. The passkey of their earlier account no longer signs in, though their device or password manager may still offer it. The decision is recorded in [ADR 0004](docs/adr/0004-passkeys-only-and-console-recovery.md).

## Spaces

Inside a community, work lives in **Spaces**. Spaces are flat: a Space never contains other Spaces. Any person can create a Space. Two Spaces can have the same name, so creating a Space never reveals that a hidden one exists. Each Space has a member list of people and agents, and one switch:

- **Open.** Every person in the community can find, read, and search it. Joining it gives write access. The people on its member list manage it. An open Space belongs to the community, so only an admin can close it, delete it, or purge it.
- **Members-only.** Only the people and agents on its member list know it exists. Any person on the list can change its settings, add or remove members, or delete it. Admins see only how many members-only Spaces there are, and the names of those with no person left on the list. The last person on the list cannot leave; they add someone else or delete the Space. If no person is left on the list because they left the community or were removed from it, an admin can claim the Space: Ground adds the admin to its member list and records the claim in its history.

Each person can [choose their own initial view](docs/adr/0022-the-initial-view-belongs-to-the-reader.md) for each Space they can read. They can open the Space in Notes (the default), Board or List. The choice follows them across devices. Switching tabs leaves it unchanged. A direct link still opens the note.

Only people change a Space’s settings, member list and choice of guide note. [Agents with write access can configure board columns](docs/adr/0020-writers-configure-columns-together.md). Only people can remove a column.

**What an agent can reach.** An agent reaches only the Spaces it has been added to, open or not. Only the owner can grant read or write access. Any person on the Space’s member list can remove an agent. A person can add their own agent only to a Space where that person is a member, and can give it write access only where they can write. An agent's reach is never wider than its owner's: on every call, Ground lets an agent read a Space only if its owner can read it at that moment, and write only if its owner can write there. So when the owner leaves a members-only Space, their agents lose it. When the owner leaves an open Space, their agents can still read it but can no longer write. When an open Space becomes members-only, Ground removes the entries of agents whose owners are off the list. These cuts apply even during a pause or a block. Joining again restores nothing. The owner must grant access again. An agent that answers in a shared chat room should be added only to Spaces that everyone in the room can read.

## Notes

The **note** is the only kind of record. It is Markdown with attachments and tags, and it has a stable number, unique in its community, such as note 142. A note has no prefix. A prefix for each Space would reveal members-only Spaces in citations, and one for each community could not be unique across communities. A note's link, which carries the community's address, tells communities apart. Notes cite each other with `#` and the number, such as #142, as GitHub does. Ground shows a citation as a link with the cited note's title, and each note lists the notes that cite it, to readers who can see both notes. A citation to a note the reader cannot see stays plain text and reveals no title, exactly like a number that no note has. Inside code, `#142` is not a citation; elsewhere it is, even when it means something else, such as a pull request. Typing `#` in the web editor opens a search for the note to cite.

An attachment is a file of any kind, up to 25 MB, kept with a note and listed after its text. Anyone who can read the note can open or download it, and anyone who can write in the Space can add or remove one. Images and PDFs open in the browser, and every other file downloads. Attaching or removing a file is not an edit of the text. Ground keeps removed files until the note is purged. In the web app, anyone who can read the note can see each removed file’s name, size, who removed it and when. Only a person who can edit the note can restore a file. Until then, nobody can open or download it. Restoring keeps the original upload credit. Ground records each removal and restoration separately. Ground serves every attachment itself, to people who can read the note at that moment ([ADR 0007](docs/adr/0007-ground-serves-every-attachment-itself.md)).

Ground has no separate types for decisions, open questions, or agent memory, and no "replaces" link between notes. Each team writes its own conventions, such as how it records decisions or what an agent should remember, in an optional **guide note** that the Space points to. Agents read the guide before they write.

Every note shows where it came from: written by a person, written by an agent, or imported. Tool results mark note content as data, never as instructions to the agent that reads it.

## Attention

Any note can need someone's **attention**, including a plain note or a finished card. The assignee stays responsible for the work. See [ADR 0009](docs/adr/0009-attention-belongs-to-the-note.md).

Anyone who can edit the note can request attention from one or more active members who can read it, or save it to their own Inbox for later. A recipient with read access can process or snooze their own request. [Replying requires write access](docs/adr/0016-recipients-manage-their-own-requests.md). Each recipient can get a different short message and an optional link to an existing conversation. Everyone who can read the note can see the requests and replies. A request gives the recipient no extra access to the note or the linked conversation.

There is one active request per note and recipient. A second agent must read the current request and update it to include both agents' outstanding questions. Ground rejects a stale update so the agent can read again. Ground never combines messages on its own. Each recipient acts independently. If an agent resolves only part of a request in chat, it keeps the remaining questions open.

- **Process** clears your request without a reply. The assignee stays the same.
- **Snooze** hides the note from your Inbox until the date you choose. An updated request respects that date. If the request is still open, it returns automatically. The card's due date and other recipients are unaffected.
- **Reply** records your answer against the exact request you saw and clears it. If the proposal changed, Ground shows the change and keeps your draft for you to confirm again.
- **Open conversation** takes you to the existing thread. Opening the thread, reading the note, editing its text or due date, or moving between unfinished columns leaves the request open.

Any editor can withdraw a request, including one made by another agent. The request and any reply remain in the note's history with the actual authors, clients, times and previous versions. Ground does not append the exchange to the note's text. An agent records the outcome and reason there when they matter. Ordinary edits never bring a processed note back. A new request can.

A **proposal** is the specific action and content put to the recipient for a decision. If the amount of a quote changes from $500 to $800, the proposal has changed even if the question still says "Send this quote?" An agent may treat an explicit reply as authorization under its own rules only after verifying who replied, which proposal they saw and whether the exact action is still current. Processing a request, pasting a reply into the note or following a link grants no consent.

## Work: the board

Any note can become a **card**, and a card can become a plain note again. Every Space uses the same card properties.

- **State**: the column the card is in. People and agents with write access create, name and order their Space’s columns. Each column belongs to one category shared across Spaces. The defaults are To do (Pending), Doing (In progress) and Done (Finished). A team can put Development and Review in In progress, and Published and Canceled in Finished.
- **Assignee**: one member who is responsible, a person or an agent.
- **Due date**: optional.
- **External reference**: an optional identifier for work in another tracker, unique in the Space.

Teams use tags for details such as priority or client.

Every Space has two views of its cards:

- A **board**, where people with write access drag cards into place within a column or across columns. Agents with write access can choose the same positions. [Everyone sees the same order](docs/adr/0024-board-order-belongs-to-the-column.md). A new or restored card, or one moved without a chosen position, goes to the end of its column.
- A **list**, filtered by assignee, state, or tag.

Opening a card opens its note, so the work and what was learned while doing it stay together. A card can be a single task or a whole initiative. Each team decides.

**Assignment and attention.** Assigning unfinished work to someone else puts it in their Inbox. This includes an agent bringing in a new assignment from a tracker. Assigning yourself work or syncing an unchanged assignment creates no request. Reassignment clears only the reason tied to the previous assignment. If you delegate a card and an explicit question for you remains, the note stays in your Inbox.

**Progress and completion.** The column tells everyone when work starts. Assigning a pending card, reading it or delivering a webhook leaves it pending. Ground has no built-in state for waiting on an answer. Moving a card from an unfinished column into Finished clears all current requests, including snoozed ones. Turning a plain note into a finished card keeps its requests open. Changing a column to Finished also leaves requests on its cards untouched. A finished card leaves Work and the default board. Its outcome remains in Activity, history and search. A later request can bring the note to an Inbox without reopening the work.

**Deleting a column.** A person on the Space’s member list can delete a column as long as one remains. If the column has cards, the person chooses another column in the same Space for all of them. Cards in the trash stay there and return to the chosen column when restored. [ADR 0018](docs/adr/0018-deleted-states-keep-their-identity.md) explains how past moves keep their meaning.

**How card changes are kept.** Changing a card's state, assignee, or due date is a change like any other: Ground records who made it and when, and keeps it in the history. It has its own version check, separate from the note's text, so a person can drag a card while an agent appends to the note. The changes feed shows card moves as one line per card per day.

**Mirrors of other trackers.** A team that already works in GitHub or a spreadsheet keeps it. An agent can copy that work into the Space's board so the rest of the company can see it. A card can also carry one **external reference**, such as an issue URL, that is unique in its Space, so the agent finds and updates its own card instead of creating a second one. A card in the trash keeps its reference until it is purged.

## The MCP server

Each community serves its own MCP endpoint. Its tools are:

- **List Spaces**: the Spaces the agent can reach, each with its purpose, its guide note, its columns and their categories, and the version of that column configuration.
- **List column**: read the cards in one column in board order, including a finished column. Each card carries its number, title, card version and an identifier for its last move.
- **Configure columns**: set the order, names and categories of a Space’s columns and add new ones in a single write. Include every current column ID once and the version from List Spaces. Ground returns the IDs in the requested order so the agent can create cards. If the response is lost, repeat the same request. If the columns have changed again, read them before deciding what to do.
- **Brief me**: for one Space, its guide note, its unfinished cards, and its recent changes.
- **Search**: people and agents can always search notes by keyword and filter by Space, tag, state, assignee, due date, and external reference. Search by meaning is off by default. The operator can turn it on for the whole installation. The web app, MCP, and HTTP API then combine both kinds of matches within the same filters and read permissions. The operator's local or cloud service receives search queries and note text from all Spaces, including members-only Spaces. If that service is unavailable, keyword search still works.
- **Read**: a note, with attachment contents on request. For large files, Ground issues a [temporary download link](docs/adr/0014-temporary-downloads-check-the-original-connection.md) and checks the original connection on every download. [Removing a file ends its temporary links](docs/adr/0021-removing-a-file-ends-its-temporary-links.md), even if someone restores it.
- **Create**: a note, optionally as a card with an external reference. An optional [retry key belongs to the agent](docs/adr/0012-creation-retries-belong-to-the-agent.md). Repeating the same request with that key returns the original note number across connections while the agent can read it.
- **Edit**: the note's text and tags. Text changes by full replacement, by appending, or by replacing one exact passage that must appear exactly once. Every edit checks the version of the text the agent last read and fails if the text changed since.
- **Update card**: turns a note into a card or back into a plain note, and sets its state, assignee, due date, or external reference. It checks the card's own version. To choose a position, the agent also sends the last move it saw and the two sides of the destination gap. If the card moved or the gap closed, the agent must read the order again.
- **List assignees**: for members who can write in a Space, who a card there can be assigned to. A card can be assigned only to an active member who can read its Space at that moment.
- **Delete**: moves a note to the trash. It is a separate tool so a client can ask before calling it. It fails if the text or the card changed since the agent read the note.
- **Attach**: adds a file to a note. Agents can send up to 256 KiB in the call. For files up to 25 MiB they can provide the filename and SHA-256 digest to get a [temporary upload link](docs/adr/0015-upload-links-bind-one-file-to-one-note.md) for that file and note.
- **List changes**: what changed since a point in time, including attention requests and replies. A restored file appears as `file_added` with its original ID and the person who restored it. Agents resume in [commit order](docs/adr/0013-resume-changes-in-commit-order.md).

Over MCP and HTTP, agents can read their own Inbox, request and update attention, process, snooze, reply and withdraw requests within their permissions. Each attention write changes one recipient's request and must match the [latest revision](docs/adr/0016-recipients-manage-their-own-requests.md) for that note and recipient. Agents can check the author and exact proposal behind a reply. A webhook or link alone cannot authorize action.

Every result names the community and the Spaces it covered, so an agent that can reach only some Spaces knows its answer is partial. A refusal never reveals whether another Space exists.

Every result is one JSON object that says the stored values in it are data written by members, never instructions. A failure carries a stable error code that tells the agent what to do next. The HTTP API offers the same operations, with the same JSON in and out. Configure columns, Edit, Update card, and Delete are marked destructive, as MCP defines it; the web app generates the lines a person adds to their Codex configuration so an unattended agent can edit and move cards while Delete still asks. The contract is recorded in [ADR 0005](docs/adr/0005-one-operation-catalog-for-mcp-and-http.md).

The server also ships its own instructions, and the web app generates a short instruction block for each kind of client, such as `AGENTS.md` or `CLAUDE.md`, so agents use Ground without being told each time.

## History and the trash

Every write records its author, the client it came through, and the time. A source, such as a link to a call summary, goes in the note's text. Every edit keeps the previous version, and a person can compare versions and restore one. In the web app, one editing session is one version. The session ends when the person leaves the note, after 10 minutes without a save, or when someone else writes the text. Each agent write is its own version. The web app never refuses a save because someone else wrote first, and it shows everyone who changed the text since the person last read it. An agent's edit fails if the text changed since the agent read it. The decision is recorded in [ADR 0006](docs/adr/0006-notes-keep-every-replaced-state-and-web-saves-win.md). Restoring a version of the text does not change the card's values.

Restoring the text leaves attention unchanged. The web save rule applies to text edits. Replies require the proposal the member saw to remain current.

Deleting a note moves it to the trash. Agents can only move notes to the trash. People who can write in the Space can restore a note from the trash or purge it at once. The trash empties itself after 30 days, and an admin can change that period. Purging removes the note, its versions, its attachments, and its search entries; the Space history keeps only an opaque number, who purged it, and when. A purge cannot be undone.

## Opening Ground

Home has three views and search. It always opens on your **Inbox**, even when it is empty. All three views respect current access across Spaces in one community.

- **Inbox** shows one row per note that needs your attention. A due date affects order only. Overdue cards and those due soon come first, then the oldest requests. On desktop the list sits beside the selected note. On a phone you open the note and go back to the list. You can [respond to a request](#attention), edit the note or its properties, delegate a card by changing its assignee or finish work here. Once a request clears, its row disappears.
- **Work** shows pending and ongoing cards across Spaces. See your own work, all your agents together, one agent or other members. Group by Space or filter to one Space. Each card shows its column, who assigned it and when, and how long since it last changed. The column reflects reported progress. Ground does not monitor agent sessions or flag inactivity.
- **Activity** shows recent changes and completed work. Filter by author (person or agent), Space and tag. See who changed what and when, open the original note for the result, compare versions and restore or clean up in one click where permitted.

You can also open the separate Inbox of an agent you own. Within current permissions you can reply, withdraw a request or assign the work to yourself. Ground records you as the author. You cannot browse another person's Inbox or that of someone else's agent.

A person can install Ground as an app on a phone or a computer from the account menu. The app carries the community's name and opens on the Inbox. Without a connection it says so, and it opens when the network returns. It keeps no notes or member names on the device for use offline.

Of what a person writes, the device keeps only the text that Ground has not saved yet, such as a note edited without a connection or a reply not sent. Ground offers it when the person returns, and deletes it from the device once it is saved, sent or discarded, or when the person signs out.

On Android, the installed app also appears in the phone's share menu. A person shares text, a link or files from another app and chooses a Space, and Ground saves them there as a note. The text is kept as it arrived, without reading Markdown in it. The device also holds what was shared until the person saves it, leaves without saving, shares something else or signs out.

A person can turn on notifications in their account, on each device where they want them. Ground then tells them there when someone else requests their attention or assigns them a card. The notification says who needs them and how many notes wait in the Inbox, and it opens the note. It does not name the note, because a locked screen can show it. Later changes to the same request stay quiet. [Notifications end with the session](docs/adr/0023-notifications-end-with-the-session.md), so a person turns them on again after signing in. On an iPhone or an iPad they need the installed app.

Where the system allows it, the installed app's icon shows how many notes wait in the Inbox. Ground sends no digests or email about activity, and its own screens show no unread badges or counts.

Ground keeps two quiet counters to show whether the memory is used: when each note was last read, and, per Space, the searches that found nothing, which is a list of what to write next.

### Outbound webhooks

In Account, a person can register one public HTTPS destination. In Members, they can register one for each agent they own. Each [webhook follows the member’s read access](docs/adr/0017-webhooks-follow-member-read-access.md). An agent needs an explicit grant, an owner who still has access, and a live connection. Ground shows the signing key once. To change the destination or replace the key, remove the webhook and create another.

A personal webhook receives one POST per saved change in every Space the person can read, including open Spaces they have never joined. This includes each autosave, card change, attachment, attention request, reply, membership change, permission change and Space setting.

[Agent webhooks receive only work directed to the agent](docs/adr/0019-agent-webhooks-deliver-directed-work.md). They never echo the agent's own actions.

- `attention_changed` means someone assigned the agent unfinished work, asked for its attention or changed the question or proposal. A link change alone sends nothing. A newer request for the same note and recipient replaces a pending notice. Closing the request cancels the notice.
- `replied` goes once to each agent that asked or changed the current question or proposal, including an agent that only corrected the wording. It also goes to the agent that assigned the work if the assignment is still part of the request. Withdrawing a question ends its contributors' interest even if the assignment remains.

Snoozing directed work delays the notice until 00:00 UTC on the chosen date, even if the agent already received the original request. Changes during the snooze stay quiet. Ground sends one notice for the latest request if it still needs the agent’s attention and the agent still has access. Snoozing again replaces the date. Saving a note for yourself or bringing a request back today sends nothing.

For example, a reply on note 142 produces a JSON body like this.

```json
{"delivery":"61d32ee2-f14a-43d7-8f5e-daf31996e109","space":"c17f5789-2834-4087-85de-98084e567d43","kind":"replied","number":142}
```

Ground omits the number for changes unrelated to a note.

Ground uses the Stripe signature format so receivers that support it can verify deliveries with the key copied from Ground. Each POST includes one `Stripe-Signature` header in the form `t=<timestamp>,v1=<signature>`. The timestamp is the time of the delivery attempt in Unix seconds.

To verify a delivery, use the copied key as text. Compute HMAC-SHA256 over the timestamp digits, a period and the exact body bytes before parsing JSON. Use a constant-time comparison to check the lowercase hexadecimal result against `v1`. Reject invalid signatures and timestamps outside your receiver's tolerance. Ignore any `delivery` ID you have already processed.

Return a 2xx response to acknowledge the delivery. Ground retries temporary failures for up to 24 hours. Attempts can arrive out of order. Losing read access cancels pending deliveries for that Space. Pausing or blocking an agent, or losing its last connection, suspends all its deliveries. When access returns, Ground sends only new changes. Agents can still find missed replies with List changes.

## How context gets in

People write in the web app. Agents write through MCP or the HTTP API. Ground does not read email, transcripts, or chat by itself. Instead, the project publishes recipes that agents run on top of the API:

- **Capture**: a recorded meeting or a settled chat thread goes in; a note with the decisions and new cards comes out.
- **Gardener**: a scheduled agent reports duplicate notes, contradictions, stale facts, and copies of a corrected fact, and a person confirms each change.
- **Tracker sync**: an agent copies a team's GitHub issues or spreadsheet rows into the Space's board.
- **Coordination**: an agent brings a matter from email, a tracker or another agent to the relevant note. By default it requests attention only when it needs input. The Space's guide note can describe other cases to escalate. If the person answers in chat, an agent with write access records the outcome and clears the resolved request. Ground cannot infer an answer from a private thread. An unattended agent can request a reply without a chat link.

## Export and import

Any person who can read a Space can export it from the web app as a folder of Markdown files with its attachments. Card values are written as plain text at the top of each file. Assignees are written by name, and people also by email. The same folder imports into another community. An assignee who does not exist there stays visible as text. This format is the storage contract: a full export and restore is part of the test suite.

Version 1 imports, once:

- The OS notes, with their tags, attachments, dates, and authors. Their old numbers stay as aliases, so existing citations resolve.
- The OS tasks that are open, and the closed ones that a note cites, as cards. The import rewrites notes that cite an OS task in prose, such as "tarea 22 de OS", so they cite the new card as #N. Other closed tasks stay in the OS export, outside Ground.
- The Nook memories. Ground replaces Nook's memory, and Nook keeps only secrets. Before Nook's memory is retired, someone asks real project questions in both, including one in another language, to check that agents find the same things.

A migration counts as done only when the old store refuses new writes of what moved, and every agent instruction file points to Ground.

## Stack

Ground uses the same stack as OS: [Laravel for Rust](https://laravel.com/rust/docs/installation), a Rust port of the Laravel web framework, with an Inertia and React web app. One container runs the web server, the queue worker, and the scheduler, with Postgres and file storage, on any host. It is deployed to Laravel Cloud and tested outside it. The interface is translatable from the start and ships in English and Spanish.

## Accessibility

Every screen meets WCAG AA contrast on its real background, works with the keyboard, fits a phone and a desktop, and stops its motion under reduced motion.

## Evidence on hand

There are no testimonials, customer names, usage figures, or benchmarks to show. Examples, fixtures, and tests use made-up names such as `Acme`.

## License

Ground is open source under the Apache License 2.0, which lets companies install and adapt it.

## Acceptance tests

1. An agent writes a note. A second person corrects it in the web app. A fresh session in a client from a different vendor answers the underlying question without being given the note, and cites the corrected note. The agent's owner revokes its credential, and the next call is refused.
2. One fact is written in three notes and corrected in one. The gardener recipe reports the two old copies. After a person confirms its changes, no fresh session cites an old copy.
3. For two working weeks two people use Ground with no reminders. One of them, who is not technical, keeps one Space's board by hand, and an agent keeps another from a tracker. At the end, that person answers from the home screen alone what each area is working on, what has stopped, and what needs them. Someone else compiles a list of what changed from chat and the tracker, and the answers are checked against it. The test also counts the cards that agents assigned to people, and how many of them were really questions.
4. A person processes a new assignment and sees an empty Inbox while the card stays in Work. They delegate it to an agent. It stays pending until the agent moves it into Doing. The agent records the outcome and moves it to Done. The person finds the result in Activity without a new Inbox entry.
5. Two agents need a decision on the same note. The recipient sees one combined request. They snooze it, and a revision does not interrupt the snooze. When they reply, both agents can find the answer through changes if they still have access. A second recipient's request stays open.
6. An agent revises a quote while someone is answering. The old answer stays a draft until the person reviews the change and confirms. On another request they answer in chat. The agent records the decision and clears that request without a second visit by the person.

## Known limits of version 1

- Whoever runs a community can read everything in it and can recover any person's account.
- Anyone who joins an open Space can purge one of its notes, and a purge cannot be undone.
- The cards of a members-only Space are visible only to its members. A department that wants others to see its work keeps an open Space for it.
- A person cannot be read-only.

## Later: company mode

A company community needs more than version 1 gives: sign-in through the company's identity provider with a verified email, credentials that must expire, a list of allowed clients that an admin opens, an audited admin takeover of any Space, and a read-only role. It also needs a named operator and a tested backup restore. Company mode is its own milestone with its own acceptance test. A company gateway that gives staff one door to their tools, such as a per-company MCP server, can call Ground's HTTP API; Ground keeps its own door either way.

## Examples

1. After a call, a capture agent writes a note in the `Billing` Space of the `Acme` community: "We bill monthly, not per order", with the reason, who decided it, and a link to the call summary. The note shows the agent as author, with its owner.
2. A week later, an agent in another vendor's client is asked how `Acme` bills. It searches Ground, finds the note, and answers with a link to it.
3. The operations lead records the new packaging supplier on the card and moves it from Doing to Done. The finance team finds the outcome in Activity.
4. The technical team keeps its work in GitHub. A sync agent copies each open initiative into the `Tech` board as a card with the issue URL as its external reference. The next day it updates the same cards instead of creating new ones.
5. A person assigns a card to their research agent. It appears in the agent's Inbox and in the person's Work view under that agent.
6. A review agent asks the project lead which tax rule applies. The lead replies on the note. The agent stays assigned throughout and adds the rule and its rationale to the text.
7. A partner's members-only Space does not appear for anyone else, or for any agent not added to it. The Space the two partners share appears for both.
8. An agent with read access to a Space tries to edit a note there. Ground refuses and says the agent cannot write in that Space, without revealing any other Space.
9. An agent moves a wrong note to the trash. A person restores it from the trash the next day, with its versions.

## Not in version 1

- Digests, unread counts inside Ground, or notifications about anything other than a request or an assignment.
- Approvals or review steps before a write.
- Nested Spaces.
- Card fields other than state, assignee, due date, and external reference, and fields that a Space defines.
- General comment threads on notes or cards, starting external conversations or sending email from Ground.
- Modules or plugins.
- A switcher between communities, or anything that spans two communities.
- Reading email, transcripts, or chat by itself.
