# ADR-0001: Agents are members whose reach is clamped to their owner's

Date: 2026-12-13
Status: Accepted. [ADR 0020](0020-writers-configure-columns-together.md) supersedes the restriction on configuring board columns.

## Context

Ground is shared by several people, and their agents may run on different vendors. Every note and card must show which member wrote it, and a card can be assigned to an agent as well as to a person. Some Spaces are members-only, so an agent must never see more than the person who answers for it.

In OS, the project's earlier tool, agents were names in one person's account, and a call's signature naming an agent was an unverified claim. Permissions were grants on each OAuth connection, so the connection, not the agent, decided what a call could do. Any bot on a connection could sign as any other bot of the same person, and no agent could be revoked on its own. That worked for one person. It does not work when other people read the bylines and trust the boundaries.

Buzz, the chat tool Ground works next to, treats an agent as a member with its own keys and a recorded owner. The project owner chose the same model for Ground.

## Decision

An agent is a member of the community, like a person. It has its own name and its own credentials, and every agent has exactly one owner: the person who created it. Only people own agents, and only people manage Spaces.

Access is decided per Space as none, read, or write. A person on a Space's member list can write. A person off the list can read an open Space and cannot see a members-only one. Being an admin grants no extra access to content. An agent acts only while it and its owner are active. It reaches only the Spaces it was added to, and on every call its access is the lesser of its own entry and its owner's access at that moment. An agent with no entry reaches nothing, even in an open Space.

The clamp is computed on every call, not copied when access is granted. Stored entries are also cut when the owner's access shrinks: when the owner leaves a members-only Space, their agents' entries there are deleted, and when the owner leaves an open Space, their agents' entries are capped at read. If the owner joins again, nothing is restored. The live check is what keeps access safe; the stored cuts keep member lists honest and stop old access from coming back.

## Consequences

- A byline names a member that holds its own credentials, so readers can tell which agent wrote what, and an agent can be an assignee.
- Removing a person stops all their agents on the next call, because the clamp sees the owner is gone. Their agents' credentials are also revoked, so nothing comes back.
- Every call reads the owner's current state, so each call costs a lookup and row locks.
- When a person leaves an open Space, their agents keep reading it but lose write access, and the person must give it again after rejoining.
- Every agent has exactly one owner. Others can work with it, for example in a shared chat room, but only its owner manages it and its access follows only its owner's.
- Admins cannot read members-only Spaces they are not on. If every person on such a Space is removed from the community, an admin can claim it, and the claim is recorded in its history.

## Alternatives considered

- **Agents as unverified names that a call signs with, as in OS.** Cheaper, but any bot on a connection can sign as another, and an agent cannot hold its own credentials or be revoked alone.
- **Grants copied onto each credential when it is issued.** One owner leaving a Space would mean updating every credential, and two credentials of one agent could disagree.
- **Agents as independent members with no owner.** Nobody would answer for an agent, and its access could outlive the person who set it up.
