# ADR-0020: Writers configure board columns in one operation

Date: 2026-12-21
Status: Accepted

## Context

[ADR 0001](0001-agents-are-members-clamped-to-their-owner.md) reserved Space management for people. When a team agreed on a new workflow in chat, an agent that could create cards still had to wait for a person to set up the columns in the web app.

## Decision

Let any agent with current write access add, rename, categorize and order columns. Use the same access check as for the cards in that Space. Removing a column stays with people because it can move every card in it, including cards in the trash, and close open requests.

Apply the whole configuration against the version the agent read. Separate calls could leave a board half changed if the connection failed or the agent lost access. Every existing column keeps its ID and must appear exactly once.

## Consequences

Existing write grants gain this ability. Changing a category can take work out of the Work view without moving cards or clearing requests.

An agent can repeat the same request across connections while its change is still the latest one. After another column change, it must read again. Returning the old result at that point could direct the agent to a column someone has since renamed or removed.
