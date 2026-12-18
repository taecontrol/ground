# ADR-0008: Owners pause agents and admins block them independently

Date: 2026-12-18
Status: Accepted

## Context

An owner can pause an agent while an admin has it blocked, or the admin can block it during a pause. A single enabled switch would let either person undo the other's decision.

## Decision

Only the owner can lift a pause. Only an admin can lift a block. An agent can work again only once both restrictions are gone.

## Consequences

The owner and admins can see both reasons an agent is inactive. Lifting one restriction can leave the agent inactive. Neither action grants access to a Space. The access rules in [ADR-0001](0001-agents-are-members-clamped-to-their-owner.md) still apply during a pause or a block, so a grant lost in the meantime stays lost.
