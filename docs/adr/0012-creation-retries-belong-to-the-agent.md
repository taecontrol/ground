# ADR-0012: Creation retries belong to the agent

Date: 2026-12-19
Status: Accepted

## Context

Ground can save a note and lose the reply. An agent that switches from MCP to HTTP to try again must use a different credential under [ADR 0011](0011-ground-owns-agent-credentials.md). Tying the retry to that credential would create a duplicate. Tying it to the owner would make independent agents share keys.

## Decision

Within a community, each agent has its own set of creation keys across all its connections. Ground checks current access on every attempt. An exact retry can recover the number while the agent can still read the note. Reusing the key with different input is a conflict.

## Consequences

Replacing a connection leaves the original attribution intact. A caller that needs the current text reads the note separately, since someone may have edited it before the retry. Ground keeps the receipt digests after purge so a delayed retry cannot recreate the note.
