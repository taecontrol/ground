# ADR-0007: Ground serves every attachment itself, from private storage

Date: 2026-12-18
Status: Accepted. [ADR 0014](0014-temporary-downloads-check-the-original-connection.md) allows agents to request temporary download links for large attachments. [ADR 0015](0015-upload-links-bind-one-file-to-one-note.md) allows agents to request temporary upload links for one file and one note.

## Context

Issue #8 lets people attach files to notes. A file is content that a member uploaded, and Ground hands it back to other members' browsers. Two things about it are hard to change once files exist: who can reach the bytes, and what a browser is allowed to do with them.

[ADR 0002](0002-one-access-boundary-for-every-call.md) requires every call to pass one access boundary, and a refusal must not reveal that a Space exists. Object stores offer public addresses and signed links that skip the application. A signed link keeps working after its holder loses access, and a public address works for anyone who has it.

An uploaded file can be HTML or SVG with script in it. If Ground showed such a file in a page of its own address, the script would act as the person who opened it.

The files are large and live outside the database. A purge must remove them, but the object store cannot take part in a database transaction. Deleting bytes inside the transaction can leave a note whose files are gone when the transaction rolls back.

On Laravel Cloud the container's own disk is erased on every deploy. A file written there by mistake is lost without an error.

## Decision

Ground stores attachments in private storage and is the only way to read them. Every read goes through a route of Ground that passes the access boundary as a read of the note, at the moment of the request. Ground creates no public address and no signed link for an attachment. A request for a file the caller cannot reach gets the same answer as a request for a file that does not exist.

Ground decides how a browser treats a file from the first bytes of the file, never from the name or the type the uploader sent. Raster images (PNG, JPEG, GIF, WebP) and PDFs may open in the browser. Every other file is sent as a download with a generic type. Every file answer forbids type guessing and carries a sandbox policy, so a file can never run script as Ground.

Each attachment has its own record, apart from the note's text. Attaching or removing a file is not a text edit and creates no text version. The record keeps who attached it, through which client, and when. Removing a file keeps the record and the bytes, with who removed it and when, until the note is purged. The bytes are stored under the attachment's identifier alone.

A purge deletes the attachment records in its transaction and asks a queued job to delete the bytes. The job is queued only after the transaction commits, and it retries. A record never points at deleted bytes. Bytes can outlive their record for a short time, or for longer if the job keeps failing.

Attachments use a storage disk with a fixed name, `attachments`. Outside Laravel Cloud, Ground provides it on the local disk. On Laravel Cloud, Ground provides nothing, so the disk exists only when a bucket is attached under that name. Without it an upload fails with an error.

## Consequences

- Access to a file ends when access to its note ends, with no link left to expire or revoke.
- Every download passes through the application, which holds a connection for its whole length. Ground cannot hand large files to a content delivery network without a new decision.
- A file is never shown inside a Ground page with access to that page. An in-app viewer must work inside the sandbox or needs a new decision. Other kinds of file, such as SVG or HTML, open in the browser only if a later decision adds them to the list with a safe way to show them.
- An installation needs a queue worker for purged files to leave storage. Until the job runs, the bytes of a purged note stay in storage with nothing pointing at them.
- Bytes without a record can remain when an upload stops between the write of the bytes and the write of the record. Nothing reads them. Finding and deleting them needs a sweep of the storage that Ground does not have.
- History (#9) can restore a removed file because its record and bytes are kept. Export (#24), import (#25), and attaching through MCP (#17) read and write the same records.
- A Laravel Cloud environment without the `attachments` bucket refuses uploads. The rest of Ground keeps working.

## Alternatives considered

- **Signed links to the object store.** They are faster and cost the application nothing per download. A link keeps working for its whole lifetime after its holder is removed from the Space, and it can be passed on.
- **A separate address for user content.** It lets any file open in the browser safely. It needs a second domain and its own sign-in on every installation, including the ones people host themselves.
- **Deleting the bytes inside the purge transaction.** It needs no worker. A rollback or a timeout after some deletions leaves a note that lists files whose bytes are gone.
