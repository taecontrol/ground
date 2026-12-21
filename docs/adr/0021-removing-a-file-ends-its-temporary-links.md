# ADR-0021: Removing a file ends its temporary links

Date: 2026-12-21
Status: Accepted

## Context

Ground [keeps a removed file](0007-ground-serves-every-attachment-itself.md) until the note is purged. A [temporary download link](0014-temporary-downloads-check-the-original-connection.md) may have reached someone outside Ground. Checking only the file ID and current permissions would let that person use the link again if someone restored the file within five minutes.

## Decision

Restoring keeps the original file, its ID and upload credit. Each restoration starts a new revision of the attachment. A temporary download link covers only the revision the agent requested. A person can remove or restore only the revision they saw.

## Consequences

An agent must request another link after restoration. An old tab cannot undo a later removal. The usual web address works again for current readers. Upload receipts still identify the original attachment, and purge still removes one stored object.

Every server must check revisions before any server can restore files. A rollback to a version that ignores revisions could grant access again.
