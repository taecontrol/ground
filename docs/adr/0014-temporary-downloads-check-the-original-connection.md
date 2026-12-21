# ADR-0014: Temporary downloads check the original connection

Date: 2026-12-19
Status: Accepted. [ADR 0021](0021-removing-a-file-ends-its-temporary-links.md) limits a link to one revision of the attachment.

## Context

An MCP client can read a small attachment in a tool result. Reading a 25 MiB file in 16 KiB pages would take thousands of calls. The client may have no separate [HTTP API connection](0011-ground-owns-agent-credentials.md) to download it. Its MCP credential works only at the MCP endpoint. A signed link to the storage bucket would keep working after the agent lost access.

## Decision

When an agent asks for the contents of an attachment over 256 KiB, Ground returns a temporary link to that file. Files up to 256 KiB arrive in pages through the same tool. This supersedes only the ban on attachment links in [ADR 0007](0007-ground-serves-every-attachment-itself.md). Storage stays private.

Anyone with the link can fetch that file for up to five minutes without presenting an OAuth token. Each request, including a request for a byte range, must pass the [access check](0002-one-access-boundary-for-every-call.md) for the original connection, agent, owner and note. Ground also checks that the same file is still attached. The link grants no other operation.

## Consequences

A client can resume a download until the link expires. It can ask for a fresh link through the original tool. An admitted download can finish after access ends.

A forwarded link gives its holder the same temporary read access. Clients and operators must keep it out of notes, chat and logs. The query string on `/downloads` carries the secret. Proxies must omit it from access logs.
