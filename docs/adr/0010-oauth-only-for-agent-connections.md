# ADR-0010: OAuth only for agent connections

Date: 2026-12-18
Status: Accepted

## Context

A token that an owner creates and pastes into a client would let scripts without OAuth support call Ground. We have no such requirement for version 1. Supporting that option would give owners a second way to issue credentials and make them responsible for transferring a secret to the client.

## Decision

In version 1, every agent connection to MCP or the HTTP API requires OAuth. The owner authorizes the client to act as one agent. Ground issues the access token directly to the client under [ADR 0003](0003-oauth-credentials-without-refresh-tokens.md).

## Consequences

Even an unattended job needs its owner to authorize the connection through OAuth before it can run. Clients that only accept a manually configured token cannot connect.
