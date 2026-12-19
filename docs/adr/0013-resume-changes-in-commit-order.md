# ADR-0013: Resume changes in commit order

Date: 2026-12-19
Status: Accepted

## Context

An agent can stop halfway through reading changes across Spaces. An edit that started earlier can commit after the agent's last check. As [ADR 0006](0006-notes-keep-every-replaced-state-and-web-saves-win.md) explains, resuming from the last time shown can skip that edit. An ordinary sequence can also assign numbers in a different order from the commits.

## Decision

Order changes once per community. A writer takes its position near the end of the transaction that saves the change and holds its turn until commit. An agent can start from a time. Each check then covers a fixed interval of committed changes. The last page gives the agent a place to start the next check, even when nothing was visible.

Group card moves within that interval by card and UTC day before splitting results into pages. A later move belongs to the next check, even on the same day. Each page applies current access and trash rules. The cursor belongs to one agent in one community and hides the positions, since gaps would reveal activity in other Spaces.

## Consequences

An agent keeps one cursor regardless of how many Spaces it can read. Independent Spaces can make each other wait briefly at commit. Separate counters would reduce that contention but require a growing list of positions and a rule for merging them as access changes.

A cursor grants no access. To look further back after a new grant or a restoration, the agent can start again from an earlier time. Restarting can repeat changes.
