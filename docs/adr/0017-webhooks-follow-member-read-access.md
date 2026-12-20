# ADR-0017: Webhooks follow member read access

Date: 2026-12-20
Status: Accepted

## Context

An agent that reads five Spaces needs one destination for replies across all five. Requiring a writer in each Space to register it excludes agents with read access. A destination can also keep learning when a team works and which notes change after its agent loses access.

## Decision

Each member can have one webhook in the community. A person manages their own destination and each agent they own. The webhook follows the member’s [current read access](0001-agents-are-members-clamped-to-their-owner.md). An agent also needs at least one live connection.

Ground records a delivery for each eligible destination with the change. It checks access again before sending. Losing access to a Space cancels its pending deliveries. A pause, a block or a gap between connections cancels all pending deliveries for that agent. Restoring access starts with new changes.

## Consequences

Each save costs one short-lived record per eligible destination. A single cutoff for all Spaces would discard pending replies from the other four when the agent loses access to one. Replaying [List changes](0013-resume-changes-in-commit-order.md) would combine separate saves.

A request already sent can arrive after revocation. Ground limits what leaves the community to a signed reference. A receiver can verify its origin, but the agent must still [check the proposal and reply](0016-recipients-manage-their-own-requests.md) under its current permissions.
