# ADR-0024: Board order belongs to the column

Date: 2026-12-23
Status: Accepted

## Context

Teams put the work they want someone to pick up first at the top of a column. Sorting by the last text edit let a spelling correction change that choice for everyone. Treating position as a card field would make a reorder compete with edits to the card and could give neighboring cards new versions.

## Decision

Each column keeps a shared sequence of active cards and a history of that sequence. People and agents name the cards on either side of the gap and the last move they saw for the card. If the card has moved or the gap has closed, Ground rejects the move so the client can read the current order. This lets people and agents work on different parts of a column without silently displacing each other’s work.

## Consequences

Ground saves membership and order together. Moving within a column leaves note and card versions alone. Personal webhooks receive `card_reordered` so they can distinguish a reorder from a state change. Existing clients that change only the state still append the card to its destination.

Keeping previous sequences costs more storage in long columns. Purging a note removes its entries from those sequences while preserving the order of the other cards.
