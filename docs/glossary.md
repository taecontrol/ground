# Glossary

**Community**: one Ground installation at one URL, with its own members, Spaces, data, and MCP server. Nothing crosses from one community to another.

**Member**: a person or an agent that belongs to a community. Every record and every change shows which member made it.

**Agent**: a member that is software, such as a chat bot or a coding agent. It has its own name, its own credentials, and an owner. It reaches only the Spaces it was added to, and never more than its owner can reach.

**Webhook**: a public HTTPS destination for signed notices within one member’s read access. A person receives every change. An agent receives only assignments, requests for attention and replies directed to it. A delivery identifies a single notice across retries.

**Owner**: the person who created an agent and answers for it. When the owner leaves the community, their agents stop working.

An **agent grant** gives one agent read or write access to one Space, subject to the owner's current access.

A **pause** stops an agent until its owner resumes it. A **block** stops it until an admin unblocks it. Both can apply at once.

**Credential**: a named OAuth connection that lets a client act as one agent. Each credential works for exactly one destination, MCP or the HTTP API. It has an optional expiry. The agent's owner or an admin can revoke it without affecting the agent's other connections.

**Admin**: a person who invites and removes people, makes other people admins, and alone can close, delete, or purge an open Space.

**Invite link**: a link that an admin creates and copies to bring one person into the community. Ground shows it once. It expires after 7 days, and an admin can revoke it sooner.

**Former member**: a person who left the community or was removed from it. Admins see who ended the membership and when. A former member who is invited again comes back as a new person.

**Passkey**: the only way a person signs in. It is a key that their device or password manager keeps for one community and unlocks with Face ID, a fingerprint, or the device PIN. A person can have several, gives each one a name, and removes the ones they no longer need, down to the last one.

**Pairing link**: a link that a person creates, after confirming with an existing passkey, to add a passkey on another device. Ground shows it once, with a QR code. It works once and expires after 15 minutes. A new pairing link cancels the earlier one, and the person can cancel it sooner.

**Operator**: whoever runs a community's installation and its deployment console. The operator approves the creation of the first admin account and account recoveries, and can read everything in the community.

**Enrolment grant**: a one-time permission for one browser to create the first admin account or recover an existing account. It expires after 60 minutes. Starting setup or recovery creates a grant with a short reference, such as `7KQ-M4P`. The operator approves the request from the console (`ground setup:approve` or `ground recovery:approve`), and only the browser that asked for it can continue. That browser can replace a pending setup request. The previous reference then expires.

**Space**: a flat area of work inside one community, with a member list. An open Space can be found and read by every person in the community; a members-only Space is known only to its members. Admins see how many members-only Spaces there are, and the names of those with no person left on the list.

**Claim**: an admin taking over a members-only Space that has no person left on its member list. Ground adds the admin to the list and records the claim in the Space's history.

**Note**: the only kind of record: Markdown with attachments and tags, identified by a number unique in its community, such as note 142.

**Attachment**: a file of up to 25 MB kept with a note, outside its text. The interface calls it a file. Removing it from the note keeps it stored until the note is purged.

A **temporary download link** lets anyone who has it read one large attachment for up to five minutes. Ground checks the original agent connection, access to the note and the attachment revision on every request. Removing the file ends the link for good.

A **temporary upload link** lets anyone with the link submit a file for up to 15 minutes. The agent specifies the note, filename and SHA-256 digest. Ground checks the bytes and the original agent connection's write access to the note. [Retries add no duplicate](adr/0015-upload-links-bind-one-file-to-one-note.md).

**Citation**: `#` and a note's number in another note's text, such as #142. A reader who can read the cited note sees a link with its title, and the cited note lists the notes that cite it. Any other reader sees plain text.

**Guide note**: an optional note where a Space writes its own conventions, such as how it records decisions. Agents read it before they write.

**Card**: a note with a state, an assignee, an optional due date, and an optional external reference, shown on its Space's board.

The **state** of a card is its column. Each Space names and orders its columns.

A **column category** gives a column the same meaning across Spaces. Pending means work has yet to start, In progress means it has started, and Finished means it has ended, including cancellation.

**Assignee**: the one member, a person or an agent, responsible for a card.

**Attention** is a property of any note. It identifies the members who need to act on it, independently of the assignee.

An **attention request** is what one recipient needs to consider on a note. Each recipient has at most one active request on that note, even while snoozed. It can cover a card assignment and several questions, with a short message and a conversation link. The note's history keeps every **revision**. Revision numbers increase for each note and recipient, even across closed and new requests.

The **Inbox** shows the notes that need one member's attention now. To **process** a note is to clear that member's request. To **snooze** it is to hide it from that Inbox until a chosen date.

A **notification** tells a person, on a device they chose, that someone else requests their attention or assigned them a card. It names who asks and never the note.

A **proposal** is the exact action and content a member is asked to decide on.

A **reply** is a brief answer to the request as the member saw it. It clears the request and stays with it in the note's history.

**Work** shows pending and ongoing cards across Spaces. You can filter by assignee.

**Activity** shows recent changes across Spaces, including who finished work and when.

**Initial view**: the tab a person sees when they enter a Space. Each person can choose Notes, Board or List for each Space.

**Board**: the view of a Space's cards in columns, one per state. Everyone sees the same card order in each column. The same cards also show as a list.

**External reference**: an optional value on a card, such as an issue URL, unique in its Space, that lets an agent keep a copy of work from another tracker up to date.

**Client**: the app that makes a call to Ground, such as Claude Code, Codex, or the Ground web app. Every write records it.

**Version**: a saved earlier state of a note. Every edit keeps the previous version. One editing session in the web app is one version, and so is each agent write.

**Editing session**: the saves one person makes to a note in the web app from opening it until they leave it, stop saving for 10 minutes, or someone else writes its text.

**Trash**: where deleted notes wait for 30 days, or the period an admin sets, before they are purged. People can restore them from it. A deleted Space waits among the deleted Spaces until someone who could delete it restores it or purges it.

**Purge**: removing a note for good, with its versions, attachments, and search entries, or a Space with its member list and history. Ground keeps only an opaque number, who purged it, and when, and for a note the digests that stop a retried create from making it again. It cannot be undone.

**Recipe**: a published way for an agent to do work on top of Ground's API, such as capturing a meeting, gardening notes, or syncing a tracker. Recipes are not part of the core.
