# ADR-0009: Attention belongs to the note

Date: 2026-12-18
Status: Accepted

## Context

In OS, agents created tasks just to ask questions. Reassigning an existing card to ask would hide who is doing the work. A tag cannot tell two recipients apart when one answers and the other needs more time. A question may also concern a document that has never been a task.

## Decision

Keep attention on the note, with one active request per recipient. Derive each member's Inbox from those requests. Preserve the reasons for a request so that reassigning work can clear the assignment without losing an explicit question. Keep each reply with the version of the request and proposal the member saw.

## Consequences

Members can clear their Inboxes while their work continues. The same note carries the decision and the eventual result across agents and conversations.

Agents need to read and manage attention through both MCP and HTTP. This extends the initial scope of the [shared operation catalog](0005-one-operation-catalog-for-mcp-and-http.md). The access checks and treatment of stored content as data still apply.

Two agents asking the same member must preserve each other's questions in one request. They give up the ability to close each question separately. An agent that learns only one answer in chat must keep the remaining question open.

Requests and replies share the note's audience. Agents must keep private discussion in its original channel. A change to a proposal requires fresh confirmation of a pending reply. This differs from an ordinary [web text save](0006-notes-keep-every-replaced-state-and-web-saves-win.md), because an agent may rely on that reply to act outside Ground.
