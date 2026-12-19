# ADR-0015: Upload links bind one file to one note

Date: 2026-12-19
Status: Accepted

## Context

Ground accepts attachments up to 25 MiB. A file that large cannot fit in a single MCP request. As with [downloads](0014-temporary-downloads-check-the-original-connection.md), an agent needs a separate way to transfer the bytes. Anyone who obtains an upload link could publish arbitrary content under the agent's name unless the agent identifies the file in advance.

## Decision

An agent with write access can request a temporary link to Ground by giving the note number, filename and SHA-256 digest. For up to 15 minutes, anyone with the link can submit those exact bytes for that note. The filename comes from the agent’s request. Ground records the agent and client that requested the link.

Ground checks the [original connection](0011-ground-owns-agent-credentials.md) and its write access before storing the bytes privately and again when attaching them. Revocation during a slow upload can still stop publication. A direct link to the storage provider would bypass Ground's checks.

## Consequences

The link can add at most one attachment. Clients must keep it out of notes and chat. Ground and its proxies must omit the query string from upload logs.

An agent that supplied a [retry key](0012-creation-retries-belong-to-the-agent.md) can repeat the operation through another live connection of its own. Ground checks that connection's access. If the upload succeeded and the note remains readable, the agent gets the original attachment ID. If it never finished, a writer can get a fresh link. As with [web uploads](0007-ground-serves-every-attachment-itself.md), interrupted writes can leave private bytes without a record.
