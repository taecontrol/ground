# ADR-0008: Owners pause agents and admins block them independently

Date: 2026-12-18
Status: Accepted

## Context

An owner can pause an agent while an admin has it blocked, or the admin can block it during a pause. A single enabled switch would let either person undo the other's decision.

## Decision

Only the owner can lift a pause. Only an admin can lift a block. An agent can work again only once both restrictions are gone.

## Consequences

Pausing or blocking an agent preserves its Space permissions. Ground still cuts those permissions when the owner loses access, as [ADR-0001](0001-agents-are-members-clamped-to-their-owner.md) requires. For example, if the owner leaves a members-only Space during a pause, resuming the agent does not let it back in.
