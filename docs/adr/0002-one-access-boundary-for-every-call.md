# ADR-0002: One access boundary decides every call

Date: 2026-12-13
Status: Accepted

## Context

Ground is reached three ways: the web app, the MCP server, and the HTTP API. All three read and write the same notes and cards, and all three must apply the same rules from [ADR-0001](0001-agents-are-members-clamped-to-their-owner.md), including the owner clamp and members-only Spaces that must stay invisible.

OS checked every MCP call in one gate but checked web requests separately in each handler, and the two sets of checks drifted. Laravel for Rust offers policies, which suit the web but are called by each handler and deny with a 403 by default, which would reveal that a hidden Space exists.

Two more risks shape this. A refusal, an error, a search count, a cursor, or a version conflict can each reveal a hidden Space if any of them is worded locally. And a credential revoked while a call is in progress must not let later calls through.

## Decision

Every web request, MCP call, and HTTP API call goes through one access module. The caller states the operation it wants and its targets. The access module checks that the session or credential is still live, works out the caller's access to each target, and issues a permit for that exact action on that exact target. A permit to read a note cannot be used to write it. Feature code reads and writes only with a permit, and every write records from the permit its author, the time, and, for an agent, the credential and client it came through.

The access check and the write run in the same database transaction, and every change that reduces access is ordered against that check. A write admitted before a revocation commits may finish; every call after the revocation fails.

A single module decides what a result or refusal tells the caller. A Space the caller cannot see gets the same answer as a Space that does not exist, and every result names the community and the Spaces it covered.

## Consequences

- Adding an MCP tool or a web action means adding an operation and its rule in one place; no handler checks access itself.
- The three ways in behave the same, and tests can run one operation through all three and expect the same answer.
- Queries that return many notes must filter by the caller's Spaces before ranking, paging, or counting, and downloads are checked again when fetched.
- Every call pays for a database transaction with row locks, even a read.
- Framework policies are not used for content access, so contributors cannot follow the usual Laravel pattern there.

## Alternatives considered

- **Framework policies for the web and a separate gate for MCP.** Two decision engines drift apart, as they did in OS.
- **Postgres row-level security as the engine.** It cannot tell "you cannot see this" from "you can read but not write", and it spreads the access rule across SQL policies.
- **Each handler calls an authorize function.** The rule lives in one function, but forgetting the call is silent.
