# ADR-0011: Ground owns each agent credential

Date: 2026-12-19
Status: Accepted

## Context

[ADR 0002](0002-one-access-boundary-for-every-call.md) requires Ground to record which credential an agent used for each write. If the OAuth issuer owned that record, replacing the issuer would require preserving its identifiers and revocation state to keep history and active connections intact.

## Decision

The issuer registers clients and handles authorization codes. When a client exchanges a code, Ground creates the credential in the same transaction. Ground checks it and the agent's current access on each call.

Each credential works for one client, agent, community and destination. A connection to the MCP server cannot authorize a direct call to the HTTP API. This lets the owner revoke access through one destination independently of the other.

## Consequences

Ground maintains token verification, expiry and revocation. A client that uses both destinations asks for consent twice. A new OAuth implementation must let Ground issue the credential atomically with the code exchange. Client registrations and pending authorizations may still need migration.
