# ADR-0016: Recipients manage their own requests

Date: 2026-12-19
Status: Accepted

## Context

An agent that reports on a Space may receive a question about a note it can only read. Its owner should be able to let it clear its Inbox without giving it permission to edit the note. A reply has a wider effect. Another agent may rely on it to act outside Ground.

Several members can revise the [same request](0009-attention-belongs-to-the-note.md). The [proposal](../../PRODUCT.md#attention) can change even when the question stays the same. A quote might rise from $500 to $800 while the question still says “Send this quote?”

## Decision

A recipient with read access may process their own request to clear it or snooze it until a chosen date. The [access check](0002-one-access-boundary-for-every-call.md) permits only those changes to that recipient's existing request. Replying, asking, revising and withdrawing require write access. Saving a note to one's own Inbox creates a request, so it also requires write access.

Each attention write over MCP or HTTP changes one recipient's request. The agent must supply the latest revision for that note and recipient, even if that revision closed the request. It can omit the revision only when there has never been a request. A reply must also match the proposal and the note's text and card versions that the recipient saw.

## Consequences

A retry after a lost response cannot reopen a request the recipient has since processed. After a conflict the agent must read again. Even an unrelated edit or card move can require the recipient to confirm a reply again.
