# ADR-0006: Notes keep every replaced state, web saves win, and agent writes check versions

Date: 2026-12-17
Status: Accepted

## Context

Ground stores its first notes with issue #6. Every write must record its author, its client, and its time, and must keep the previous version. Once notes exist, how they are stored and how writes are checked are hard to change, because history (#9), agent writes (#17), the changes feed (#18), webhooks (#21), and the OS import (#25) all build on them.

Two kinds of writer change the same note. People edit in the web app, which saves while they type. The project owner chose last write wins there: a web save never fails because its text version is stale, and the web tells the person who else changed the note in the meantime. One web editing session is one version in history. It ends when the person leaves the note, after 10 minutes without a save, or when another person or an agent writes the text in between. Agents edit through MCP and HTTP, where [ADR 0005](0005-one-operation-catalog-for-mcp-and-http.md) requires the versions the agent last read and fails if they are stale, without revealing the current version. Each successful agent write is its own version.

Saves get lost and retried. A browser can resend a save whose first attempt committed, after someone else has already written. An agent can retry a create after its note was purged. Neither may overwrite someone else's text or create a second note.

## Decision

A note's current state lives in one row. Every accepted change copies the state it replaces into a table of earlier states, in the same transaction, and the replaced state keeps the author, client, and time of whoever wrote it. One writer in the notes module is the only code that changes a note. It runs under the note's row lock, which the access module takes before it issues the permit, and the time of each stamp is taken after that lock.

The text version and the card version are separate counters, and each rises on every accepted write of its kind, every autosave included. If an autosave did not raise it, an agent that read the note halfway through a session would pass its version check and overwrite text it never read. A history version is a group of text saves, not a single save. The server decides the group. A web save joins the current group only when the text before it came from the same member and client, through the same opening of the note, less than 10 minutes earlier. Any other text write, or leaving the note, starts a new group. History shows the last state of each group.

A web save never fails for being stale. It says which version it last saw, and the answer names every member who wrote the text since then. An agent edit, card update, or delete sends the versions it read and fails as ADR 0005 says. The operation decides which rule applies. A caller cannot choose to overwrite.

Each web save carries a request id. A resent request returns its first answer and writes nothing. Note numbers come from a one-row counter. A create locks the counter, checks the retry key, and takes a number only for a new note, so a refused or rolled-back create spends no number. The counter never goes down. A create records its retry key as digests of the key and of the input. Purge removes the note and its earlier states but keeps those digests, so the same key never creates a second note.

## Consequences

- Lists, polls, and version checks read one row. History and its comparisons read the earlier states without replaying changes.
- Every save copies the whole previous state, card moves included, and the intermediate autosaves of a session stay stored although history does not show them. Storage has to be measured on long notes. Pruning those intermediate states would remove data and needs a new decision.
- An agent sees the text version jump many times during one long web session. Nobody should show that counter to people as a count of versions.
- All creates in a community wait on the counter row, one after another.
- A web session's final version is known only at the next text write, when the person leaves, or after 10 idle minutes. Webhooks (#21) must choose between delivering each save and delivering a session once it ends.
- The changes feed (#18) cannot resume from a timestamp, because a transaction can commit after a later one. It needs a position that follows commit order.
- Ground stores note text exactly as sent, because whitespace changes Markdown formatting.

## Alternatives considered

- **Append-only revisions, with an open revision that each autosave of a session overwrites.** A session id names many saves, so a resent save after another writer looked like a new edit and could overwrite that writer's text. Closing idle sessions also needed a background writer outside the access module.
- **A session draft beside immutable revisions.** The current text would live in two places, and every reader would have to merge them.
- **Every autosave as its own version.** It contradicts one session, one version.
- **A database sequence for numbers.** A rolled-back create spends a number, and the retry lookup and the number would not be taken together.
