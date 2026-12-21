# ADR-0019: Agent webhooks deliver only directed work

Date: 2026-12-20
Status: Accepted

## Context

An agent can read many Spaces. Waking it for each save starts a run even when the agent itself made the change. Filtering at the receiver still requires a call to Ground to find out who made the change and whose attention it needs.

## Decision

Within the [existing access boundary](0017-webhooks-follow-member-read-access.md), Ground uses [attention requests](0009-attention-belongs-to-the-note.md) to decide which agents to wake. They already identify new assignments and questions. A reply goes to the contributors to the current request. Using just the latest author would lose earlier questions and could mistake the person who snoozed the request for its author.

## Consequences

An agent can rely on the same rule across connections and Spaces. An integration that needs every edit loses that stream through agent webhooks. Personal webhooks still receive every change the person can read. Agents can still read their Inbox and use List changes to find missed replies.
