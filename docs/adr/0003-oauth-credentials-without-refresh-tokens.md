# ADR-0003: OAuth credentials without refresh tokens

Date: 2026-12-13
Status: Accepted

## Context

Any standard MCP client must be able to connect to Ground over OAuth, and each connection becomes a credential of one agent ([ADR-0001](0001-agents-are-members-clamped-to-their-owner.md)). Many agents work unattended for days, such as a bot in a chat room or a scheduled tracker sync.

The MCP authorization specification (2025-11-25) says servers should issue short-lived access tokens. For an unattended agent that only works if the server also issues refresh tokens, which clients exchange for new access tokens; OAuth leaves refresh tokens optional.

OS ran its own OAuth server on the same stack with connections that expired after 7, 30, or 90 days and no refresh tokens, and the major clients connected to it. Ground also checks every credential on every call ([ADR-0002](0002-one-access-boundary-for-every-call.md)), so a revoked credential stops at the next call whatever its lifetime.

## Decision

Ground issues one opaque access token per credential and no refresh tokens. The person sets the expiry on the consent screen; 90 days is preselected, and the person can choose no expiry instead. The owner or an admin can revoke a credential at any time, and revocation takes effect on the next call.

## Consequences

- An unattended agent never loses its connection because a refresh failed or was retried.
- A stolen token works until it expires, someone revokes it, or its agent is disabled. A token with no expiry never expires on its own.
- Ground departs from a "should" in the MCP specification. If a major client refuses tokens without refresh tokens, this decision must be revisited.
- Refresh tokens can be added later to the same credential without changing who holds access or how calls are checked.

## Alternatives considered

- **Short-lived access tokens with rotating refresh tokens.** Closer to the specification, but a lost or retried refresh can disconnect an unattended agent, and the live check on every call already gives fast revocation.
