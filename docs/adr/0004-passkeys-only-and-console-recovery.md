# ADR-0004: Passkeys only, and only the operator's console recovers an account

Date: 2026-12-13
Status: Accepted

## Context

A person needs a way to prove who they are to a community's web app, to get in the first time, to add devices, and to get back in after losing access. Ground must run without a mail server, in one container on any host, and a person who is not technical must use it daily (acceptance test 3 in the shape). The admin role grants no extra access to members-only Spaces ([ADR 0001](0001-agents-are-members-clamped-to-their-owner.md)).

Laravel for Rust 0.3 supports passwords and social login, and has no support for passkeys. A password that is the only factor must be long to be safe, which non-technical people struggle with, and a password the browser saves is a weaker version of a passkey. OS used email and password, with set-password links that a console command printed into its log.

Without mail, someone has to vouch for a person who lost access. An admin who can issue a recovery link can take over that person's account and their members-only Spaces. Whoever runs the installation can already read the whole database.

A spike on 2026-12-13 created a passkey on an iPhone through 1Password and used it to sign in from Chrome on macOS without typing a name. The spike did not try the QR code between devices, Linux, Android, Windows, or a person without a password manager.

## Decision

People sign in only with passkeys that are discoverable and require user verification. Ground has no passwords, no sign-in links by mail, and in version 1 no sign-in with Google, GitHub, or Microsoft.

Every passkey comes through one enrolment path: the first setup, an invite, a recovery, a pairing link for another device, or a passkey added while signed in. A pairing link or an added passkey needs a fresh confirmation with an existing passkey.

Only the operator, through the deployment console, recovers an account. The browser that asks for recovery shows a reference for the request. The operator checks who is asking, then approves the request for that email and reference. When that browser creates the new passkey, Ground replaces the old passkeys, cancels pending pairing links and recovery requests, and ends the old sessions in one step. The recovering browser starts a new session. The operator approves the first setup the same way. A console approval hands out no secret, so no command output or log line can be used to enter an account.

No admin can recover or enter another person's account. A matching email never links, recovers, or reactivates an account.

## Consequences

- Ground stores only the public key of each passkey. Passkeys resist phishing.
- A browser or device that cannot create passkeys cannot use Ground. If the non-technical test fails on mainstream devices, the project revisits this decision, with passwords as the likely fallback.
- Ground adds WebAuthn beside the framework, since Laravel for Rust 0.3 does not provide it.
- A person with no passkey left depends on the operator. The operator can recover any account; the recovery shows in the person's security history as approved through the console. An operator who approves the wrong person locks the real person out until another recovery.
- Passkeys are bound to the community's domain. Changing the domain breaks every passkey and requires a console recovery for every person, so a community picks its domain before it invites anyone.
- Anyone who gets an unused pairing link can add a passkey to that account before the link expires. The person sees the new passkey in their account and can remove it.
- Sign-in through a company's identity provider can later be added as another way to start the same session, without changing what the rest of Ground sees.

## Alternatives considered

- **Email and password, as the only factor or next to passkeys.** A safe password is hard for non-technical people, and next to passkeys it becomes the weakest way in and doubles the flows.
- **Recovery links issued by admins.** Whoever can issue one can enter that person's members-only Spaces.
- **A personal recovery code, with console recovery only for admins.** A member who lost every passkey and the code would lose their identity, while the operator can already read everything.
- **Recovery or sign-in links sent by mail.** Ground does not require a mail server, and emails are not verified.
- **Sign-in with Google, GitHub, or Microsoft in version 1.** Every installer would have to register an app with each provider. It is the expected base for company mode.
- **Set-password or recovery links printed by a console command, as in OS.** The link lands in command logs. Approving a request the browser started gives the operator the same power without a secret in any log.
