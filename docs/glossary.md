# Glossary

**Community**: one Ground instance at one URL, with its own members, Spaces, data, and MCP server. Nothing crosses from one community to another. A person can belong to several communities and switch between them in the app.

**Member**: a person or an agent that belongs to a community. Every record shows which member wrote it.

**Agent**: a member that is software, such as a chat bot or a coding agent. It has its own name and credential, and a person who is responsible for it.

**Space**: a flat area of work inside one community. A Space never contains other Spaces. It is private (one person and the agents they add), shared (a named group of members), or common (every member). A member sees a Space only when they belong to it.

**Decision**: a record of what was decided, why, who decided it, when, which sources support it, and which earlier decision it replaces. A replaced decision stays, marked as replaced, until someone deletes it.

**Note**: a Markdown text with attachments that holds the living context of a Space: facts, documents, and processes. People can always edit it.

**Open question**: a question that waits for a person to answer it. It is open, answered, or dropped, and an answer can become a decision. It is not a task.

**Agent memory**: what one agent has learned in one Space, such as preferences, rules, and corrections. Every person in the Space can read and edit it.

**Client**: the app that makes a call to Ground, such as Claude Code, Codex, or the Ground web app. Every write records it.

**Source**: where a record came from: a link or a short reference to a chat thread, an email, a call, a commit, or a document. Every write records one.

**Admin**: a member who invites and removes members and manages permissions in a community. Any member can create Spaces and add others to the Spaces they belong to.

**Version**: a saved earlier state of a record. Every edit to a decision, note, open question, or agent memory entry keeps the previous version. Deleting a record deletes its versions too.

**Core**: the small, stable part of Ground that every community runs: communities, members, sign-in, Spaces and permissions, the MCP server, authorship and versions, search, file storage, and the four parts of every Space.

**Module**: an optional capability that a community turns on, such as Tasks. A module can live outside the core repository and still receive core updates.

**Task**: a record in the optional Tasks module, with the fields and views its community or Space defines.
