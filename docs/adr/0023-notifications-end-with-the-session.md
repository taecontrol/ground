# ADR-0023: Notifications end with the session that turned them on

Date: 2026-12-22
Status: Accepted

## Context

A person learns that someone needs them only when they open Ground, so an agent can wait hours for a short answer. A browser receives notifications only through a service that its maker runs, such as Google or Apple. That service sees every message pass, and the message then appears on a screen that may be locked in a room full of people. The address it gives a browser keeps working after the person signs out or loses access.

## Decision

A person turns notifications on for each device, and that choice belongs to their session there. When the session ends, so do its notifications. Ground checks the session and the person's [current access](0002-one-access-boundary-for-every-call.md) again just before sending, and sends nothing for a request that no longer waits.

Ground notifies about new [attention requests](0009-attention-belongs-to-the-note.md) and assignments that come from someone else. The text names who asks and counts the notes that wait. It never names the note. Ground encrypts the text for the device, so the service learns when a device is notified but not what it says.

The key that identifies Ground to those services comes from the application key, so an installation has nothing else to configure.

## Alternatives considered

Keeping the choice for the person would spare them from turning notifications on after each sign-in. It would also leave a borrowed or lost device receiving them after its session was closed.

An empty message would hide even its size from the service, but the device would have to ask Ground for the text while the browser runs in the background. A slow connection would leave a notification that says nothing.

## Consequences

A person who signs in again turns notifications on again. Replacing the application key without keeping the previous one ends every session and with it every notification.

A lock screen can show the name of whoever asks. A notification lost on the way is not sent again, and the request still waits in the Inbox.
