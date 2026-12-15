# Ground

Ground is shared memory and visible work for a group of people and their agents: notes that every agent can read and write, whichever vendor it runs on, and a board in every Space that shows what each area is working on. Chat tools such as Buzz carry the conversation; Ground does not replace them. It replaces OS (`taecontrol/os`), the project's earlier tool for agents. Read OS code and ADRs as input, never as a template.

The same code serves one person with their agents, a small group, and a company that runs its own instance. Read `docs/shape.md` before you design or build anything: it holds the product shape. When a question the shape does not answer changes what people or agents can see or do, ask the project owner before you build on it.

## How to decide

- Trust the people who use Ground. Give them flexible pieces and let them edit or delete what they can reach. Do not add rules that protect them from their own choices.
- Ground stores the information, and agents do the upkeep. Capture, cleanup, contradiction checks, and tracker syncs are recipes that agents run through the API, outside the core.
- The note is the only kind of record. A card is a note with a state, an assignee, and a due date. Do not add record types or fields that a Space defines, and do not ship a built-in state that means "waiting for an answer". Agents ask their questions in chat.
- A community is the isolation boundary. Every request belongs to exactly one community, and no code path reads or writes across two. Each community serves its own MCP server.
- Spaces are flat. Never add nesting, inheritance, or sub-Spaces.
- In v1, agents write directly and people can correct everything. Add approval or review steps only when the project owner decides that real use needs them.
- People and agents are both members. An agent has an owner, reaches only the Spaces it was added to, and never reaches more than its owner can at that moment.
- Ground interrupts nobody. Do not add notifications, push, digests, or unread counts. Machines that want to react to changes use the outbound webhooks.
- Keep the core small. Version 1 has no modules or plugins.
- When two designs are both valid, choose the one that grants less by default and fails closed. This applies to access, not to what people may do with records they can already reach.

## Design

Ground should make a person want to use it. Every screen aims at that: the person feels like starting, and stays at ease once inside. A design that is correct but leaves you indifferent is not finished.

- **A bold way in, a calm inside.** Before a person is inside a community (the opening, setup, sign-in), a screen takes the whole window in Ground's ultramarine, with no side rail, one thing to do, and one clear button. Inside, Ground is light and sober, with a side rail and a rounded content pane. The contrast is intended.
- **One identity.** The first screens define it: the mark of three upright sheets, the ultramarine, Outfit for text with Spline Sans Mono for codes and commands, and the layered-plates drawings. Reuse them. Do not add a second palette, typeface, corner scale, or style of illustration. No mascots, no confetti, and no "AI" branding in the product, its copy, or its design.
- **Soft shapes.** Corners are rounded on one scale, and there are no pill buttons. A main button differs from a secondary one by colour, not by shape.
- **One thing at a time, in few words.** Ask one question per screen and show how many steps there are. A screen that reads as a lot of text is not done.
- **Quiet feedback.** A field that fails validation says so in one line under the field. Keep alert boxes for an action that failed. Tell people plainly what they must know, such as that the operator can read their data, without making it an alarm and without hiding it in small print.
- **Motion connects moments.** It carries the person from one screen to the next, as when the mark travels from the opening to the header. It is short, it does not replay when a screen redraws, and it stops under reduced motion.
- **Finish is part of the work.** Hold every screen to the level of the best one: clear alignment, matching widths, no flicker. Check each screen in English and Spanish, on a phone and on a desktop, with the keyboard, and with WCAG AA contrast on its real background.
- **Look before you design.** Buzz and Notion are the main references. Study how they solve the same moment in the product itself, in videos, or in screenshots, not from memory. Then make Ground's own.
- **Choose by looking.** When a visual or interaction choice is open, however small (a typeface, a button shape, how an error shows), build several clearly different options on the real screens and let the project owner pick. Do not settle a look in prose.

## Obligations on every change

- This repository is public. Never commit secrets, real personal data, or the names of clients or other private organizations. Public products such as Buzz may be named. Use made-up names such as `Acme` in examples, fixtures, and tests.
- Every write records its author, the client it came through, and the time, and keeps the previous version of what it changed. Deleting moves a note to the trash; only a purge removes it and its versions.
- Ground checks every agent call against the agent's credential, its Spaces, and what its owner can reach at that moment, and fails closed outside them. A refusal never reveals whether another Space exists.
- Tool results mark note content as data, never as instructions.
- Code carries no comments. Put a decision in an ADR and every other reason in a name, a type, or a test.
- Besides this file and the framework's skills in `.agents/skills/`, the only documentation is the architecture decision records (ADRs) in `docs/adr/`, the glossary in `docs/glossary.md`, the product shape in `docs/shape.md`, and a short README that says what Ground is and how to install it. Update the glossary when you name a domain concept. When the project owner accepts a decision that is hard to change later, record it as an ADR and make the shape point to it. Leave everything the code already says to the code. Temporary material such as design briefs and plans goes in the ignored `.work/` folder, never in `docs/`.

## Development phase

Ground has no users yet. Write no backward compatibility, rollback paths, or migrations that preserve old data. OS and Nook stay in use until Ground is ready; then a one-time import brings the OS notes, the open or cited OS tasks, and the Nook memories, as `docs/shape.md` describes.

Work in small pull requests that merge fast. Issues live in this repository's GitHub tracker.

## Building with Laravel for Rust

Ground is a Laravel for Rust application with an Inertia, React, and TypeScript frontend. Before you write or change code in an area, load the skill for it from `.agents/skills/`. The skills come with the framework, and they point to the documentation of the exact `laravel-rust` version in `Cargo.lock`.

- `writing-laravel-rust-apps`: where code lives, resource handlers, actions, and the framework docs.
- `database-and-models`: models, migrations, and factories.
- `validation-and-input`: request input and validation.
- `auth-and-authorization`: sign-in, protected routes, and policies.
- `queues-and-workflows`: jobs, events, and the schedule.
- `testing-laravel-rust-apps`: feature tests, factories, and fakes.
- `inertia-frontend`: pages, components, and styles.
- `upgrading-laravel-rust`: moving to a new framework release.

Follow their conventions. Where a skill and this file disagree, this file wins: for example, code carries no comments at all. When you upgrade the framework, replace the skills with the copies from the same release of `github.com/laravel/rust`, and change nothing in them by hand.

## Proof

Unit tests are not proof. For every change a person can see, use the product as a real user: run each case you defined as a complete flow, on a local installation seeded with realistic synthetic data, and put a video or screenshots of each case in the pull request description.

## Merging

The most sensitive thing a pull request touches sets its tier. When in doubt, take the higher tier.

1. Merge yourself once checks are green: tests, fixtures, and synthetic data; the glossary and README; UI that does not change which data is read or written; refactors with no behavior change; tooling and CI that add or tighten checks; minor and patch dependency updates.
2. Merge after the project owner approves the proof: new or changed behavior, such as flows, screens, MCP tools, or CLI commands; schema and data model changes; new dependencies and major updates.
3. Wait for the project owner to approve the change itself: sign-in, credentials, membership, and permissions; community isolation; importing or deleting real data; deployment configuration and deploys; loosening, skipping, or removing a check; new or changed ADRs; changes to `docs/shape.md`.

## Language

Write everything in this repository in English: code, docs, UI text, issues, and pull requests. The only exception is the Spanish translation of the UI. Talk to the project owner in Spanish.
