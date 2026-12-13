# Ground

Ground is where a group of people and their agents keep what stays true: decisions and their reasons, the notes they work from, the questions that wait on a person, and what each agent has learned. Chat tools such as Buzz carry the live conversation; Ground keeps the conclusions. It replaces OS (`taecontrol/os`), the owner's earlier tool for agents. Read OS code and ADRs as input, never as a template.

The same code serves one person with their agents, a small group, and a company that runs its own instance. Read `docs/shape.md` before you design or build anything: it holds the accepted product shape. When a question the shape does not answer changes what people or agents can see or do, ask the owner before you build on it.

## How to decide

- Trust the people who use Ground. Give them flexible pieces and let them edit or delete what they own. Do not add rules that protect them from their own choices.
- Ground is a reference, not a feed. Store what stays true, and the questions that block work until a person answers them, each with its author and source. Never turn the rest of agent activity into something a person has to read or clear.
- A community is the isolation boundary. Every request belongs to exactly one community, and no code path reads or writes across two. Each community serves its own MCP server.
- Spaces are flat. Never add nesting, inheritance, or sub-Spaces.
- In v1, agents write directly and people can correct everything. Add approval or review steps only when the owner decides that real use needs them.
- Ground interrupts nobody. Do not add notifications, push, digests, or unread counts for activity. The home screen shows only the open questions that wait on the person.
- Keep the core small and stable. A capability that not every community needs is a module that a community turns on.
- When two designs are both valid, choose the one that grants less by default and fails closed. This applies to access, not to what people may do with records they can already reach.
- Ground looks sober, technical, and clean. No "AI" branding in the product, its copy, or its design.

## Obligations on every change

- This repository is public. Never commit secrets, real personal data, or the names of clients or other private organizations. Public products such as Buzz may be named. Use made-up names such as `Acme` in examples, fixtures, and tests.
- Every write records its author, the client it came through, the time, and its source, and keeps the previous version of what it changed. A deletion removes the record and its versions.
- Every agent action is checked against the agent's community membership and Space permissions, and fails closed outside them. A refusal never reveals whether another Space exists.
- Code carries no comments. Put a decision in an ADR and every other reason in a name, a type, or a test.
- Besides this file, the only documentation is the architecture decision records (ADRs) in `docs/adr/`, the glossary in `docs/glossary.md`, the product shape in `docs/shape.md`, and a short README that says what Ground is and how to install it. Update the glossary when you name a domain concept. When the owner accepts a decision that is hard to change later, record it as an ADR and make the shape point to it. Leave everything the code already says to the code.

## Development phase

Ground has no users yet. Write no backward compatibility, rollback paths, or migrations that preserve old data. OS stays in production until Ground is ready; then a one-time script imports the owner's notes and attachments from OS.

Work in small pull requests that merge fast. Issues live in this repository's GitHub tracker.

## Proof

Unit tests are not proof. For every change a person can see, use the product as a real user: run each case you defined as a complete flow, on a local installation seeded with realistic synthetic data, and put a video or screenshots of each case in the pull request description.

## Merging

The most sensitive thing a pull request touches sets its tier. When in doubt, take the higher tier.

1. Merge yourself once checks are green: tests, fixtures, and synthetic data; the glossary and README; UI that does not change which data is read or written; refactors with no behavior change; tooling and CI that add or tighten checks; minor and patch dependency updates.
2. Merge after the owner approves the proof: new or changed behavior, such as flows, screens, MCP tools, or CLI commands; schema and data model changes; new dependencies and major updates.
3. Wait for the owner to approve the change itself: sign-in, credentials, membership, and permissions; community isolation; the module interface; importing or deleting real data; deployment configuration and deploys; loosening, skipping, or removing a check; new or changed ADRs; changes to `docs/shape.md`.

## Language

Write everything in this repository in English: code, docs, UI text, issues, and pull requests. Talk to the owner in Spanish.
