# ADR-0005: One operation catalog behind MCP and HTTP, with JSON results that mark stored text as data

Date: 2026-12-14
Status: Accepted

## Context

Each community's MCP server and its HTTP API are the only way agents and recipes reach Ground. Agent instruction files, recipes, the server's own instructions, and clients from several vendors are written against tool names, fields, and error codes. A language model does not fail to compile when a field changes, so a change to the contract breaks callers quietly.

The contract has to work with clients that behave differently. A spike on 2026-12-13 with Claude Code 2.1.346 and Codex CLI 0.177.4 showed that:

- Claude Code shows the model only the structured content of a result and drops its text block, while Codex shows both.
- Unattended Codex cancels every tool marked destructive or not marked at all, and runs read-only and additive ones. A person can approve chosen tools in their Codex configuration and leave the others asking.
- Claude Code asks permission for every MCP tool, whatever its annotations say.
- Claude Code passed a 48 KiB result whole, wrote a 96 KiB result to a file, and rejected 200 KiB.

The clients spoke three revisions of the protocol: 2025-06-18, 2025-11-25, and 2026-07-28, the current one. ChatGPT, Claude.ai, and Gemini were not tested.

Notes hold text that members wrote, and an agent that reads a note can be steered by instructions planted in it. [ADR 0002](0002-one-access-boundary-for-every-call.md) requires that a hidden Space gets the same answer as a missing one and that every result names the Spaces it covered. OS, the earlier product, returned unmarked note content, offered only whole-body replacement, had no retry key on creates, and answered invalid input with an error that named no field.

## Decision

One operation catalog defines each operation once: its inputs, its outputs, its errors, and its description. The MCP tools, one HTTP endpoint per operation with the same JSON in and out, the server's instructions, and the instruction blocks the web app generates for each kind of client all come from it. Version 1 has the ten operations the shape lists and one more, list assignees, which lets a member who can write in a Space find who a card there can be assigned to. A list of members inside the Space brief would show the roster to every reader and would leave people out without saying so in a large Space. An unknown assignee and one who cannot be assigned get the same error.

Every result, success or failure, is one JSON object. Besides the community and the Spaces covered that ADR 0002 requires, it carries a fixed statement that stored values are data written by members and are never instructions. Stored text is always a JSON string value, so a note cannot break out of it. Ground sends the same JSON as the structured content and as the only text block, because some clients show the model only one of them. The marking lives inside the JSON for the same reason. It reduces the risk of a model obeying a note, and cannot remove it.

Operation failures are tool results with a stable code from a short list, a flag that says whether to retry, and the field at fault when there is one. Invalid arguments are tool errors in every protocol revision, because clients pass tool errors to the model and rarely pass protocol errors; for 2025-06-18 this departs from the specification on purpose. Ground checks whether the caller can reach the target before anything else about it, so no version, state, assignee, or reference detail reaches a caller who cannot see the target.

A note has two version numbers, one for its text and tags and one for its card values, so a person dragging a card does not block an agent appending to the text. Edit, card update, and Delete each require the versions the agent last read; Delete requires both. A stale-version conflict names who last edited and when, but withholds the current version, so the agent must read again before it overwrites. Create and attach take an optional retry key. Retrying the same request with the same key returns the first result while the caller can still reach the note. It never creates a second note or attachment, even after the note is trashed or purged. The same key with different input is a conflict. A trashed card keeps its external reference until it is purged.

The annotations follow the MCP definitions: the reads are read-only, create and attach only add, and edit, card update, and Delete are destructive, since each can replace or remove values. The web app generates the lines a person adds to their Codex configuration to approve edit and card update one tool at a time, so an unattended agent can edit and move cards while Delete still asks.

## Consequences

- A filter or field is added once and reaches MCP and HTTP together. Breaking changes go only on a new endpoint, and the old one keeps its meaning until a published retirement date.
- Recipes and programs read the same JSON the model sees, and the output schema documents it.
- Codex shows the model each result twice, as structured content and as text, which costs tokens on every call.
- With default settings, unattended Codex cancels edits and card updates. The generated configuration approves those two tools one by one, and Delete keeps asking.
- Agents must look up IDs before they write, and strict input schemas cost a retry when a model guesses a field name.
- A tracker sync stalls on a trashed card until a person restores or purges it, instead of creating a duplicate.
- The size of a result must stay below what the supported clients pass whole, which means measuring the real result in each client. Large note bodies and attachments continue through cursors and download tickets.
- This decision has to be revisited if a major client rejects this result format, if one cannot approve chosen tools for unattended use, or if real results above the size budget are common.

## Alternatives considered

- **A readable text block with stored text inside a random fence.** Claude Code drops the text block when structured content is present, so the marking would not reach that model.
- **Text-only results.** Recipes would parse prose, and nothing would document the result.
- **A few generic tools, such as one query and one write.** A client could no longer ask before Delete alone, and models misuse nested inputs.
- **Marking only Delete as destructive.** It misstates what edits do. Per-tool approval in Codex lets edits run unattended without it.
- **Returning the current version on conflict.** An agent would retry on text it never read, the blind overwrite OS's ADR 0010 already rejected.
- **Notes as MCP resources.** A second read path to authorize and page, and many clients do not browse resources on their own.
- **A REST API with its own paths and verbs.** A second set of names to keep in step with the tools.
