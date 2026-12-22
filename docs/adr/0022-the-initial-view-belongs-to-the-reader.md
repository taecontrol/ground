# ADR-0022: The initial view belongs to the reader

Date: 2026-12-21
Status: Accepted

## Context

One person follows work on a board while another looks up notes in the same Space. A quick visit to another tab says little about what either person wants to see next time. A browser preference would leave them to repeat the choice on each device.

## Decision

Ground keeps an explicit choice for each person and Space in the community. Anyone who can read a Space can choose their own initial view. Tying the choice to membership would exclude people who read an open Space without joining it.

## Consequences

Ground checks current access before reading or changing the choice. Losing access hides it until access returns. A new account starts with no choices, even if it uses a former member's email address.

Ground keeps previous choices with their author, client and time. They belong to the account, so they stay out of shared Space history, agent tools and webhooks. Purging the Space removes its choices and their history.
