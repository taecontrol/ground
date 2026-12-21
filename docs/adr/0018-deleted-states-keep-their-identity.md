# ADR-0018: Deleted states keep their identity

Date: 2026-12-20
Status: Accepted

## Context

A card’s history refers to its past states by number. If a Space deletes its highest numbered state and gives that number to a new column, old moves appear to lead to the new column. A delayed retry of the original creation could also bring back a state someone deliberately removed.

## Decision

Keep the deleted state’s last definition and creation request in the Space’s deletion event. History can still name the column, and the Space reserves both identifiers permanently. A separate catalogue would have to keep a second copy of the same facts in sync.

Move every affected card in the same transaction, including cards in the trash. This keeps the chain of moves in each card’s history even if the destination disappears before someone restores the card.

## Consequences

Creating a state now costs a lookup in deletion history. Ground must retain those events for the life of the Space. Every reader and writer must understand them before the first deletion. After that, running an older writer could reuse a reserved number.
