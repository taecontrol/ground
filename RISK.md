# Risk

Every merge to `main` deploys to production. This file says how much risk each kind of change carries and who may merge it.

## How to find the level

Ask these questions in order and stop at the first yes.

1. Could the change alter who gets in, what a person or an agent can read or write, what leaves Ground, or what data is lost? High.
2. Does it change what Ground does or stores, or what it is built from? Medium.
3. Otherwise, low.

The riskiest thing a pull request touches sets its level. When you are not sure, take the higher one. The lists name the areas. The questions decide a case the lists do not name.

## High: the project owner approves the change before it merges

- Access: sign-in, passkeys, sessions, setup approval, enrolment grants, invitations, account recovery, membership, admin rights, and permissions.
- Agents: credentials, the Spaces an agent reaches, the check against what its owner can reach, and the marking of note content as data in tool results.
- Community isolation.
- The request boundary: trusted proxies and hosts, cookie attributes, CSRF, rate limits, security headers, and the application key.
- Data that can be lost: a migration that changes or drops data that exists in production, imports, purge, and anything that removes versions or the record of who wrote what.
- Data that leaves: outbound webhooks, notifications, and exports.
- Production: its variables, secrets, domain, database, and the build, deploy, and start commands.
- A check that gets looser: skipping, weakening, or removing a test, a lint, or a CI job.
- The rules: this file, `AGENTS.md`, the ADRs, and `PRODUCT.md`.

A change inside one of these areas that cannot alter access or data, such as copy, a status code that grants nothing, or a test, takes the level of what it changes. Say in the pull request why it is not high.

## Medium: merge it yourself after proof and an independent review

- New or changed behavior outside the high areas: flows, screens, MCP tools, and CLI commands.
- A migration that only adds tables, columns, or indexes.
- A refactor inside a high area.
- New dependencies, major updates, and framework upgrades.
- The container image and `compose.yaml`.

Before you merge: checks are green, each case is proven on the running product as `AGENTS.md` asks, and a review by another model found nothing that blocks. Then tell the project owner what merged, with the pull request link. An open visual or interaction choice still goes to the owner first, as the Design section of `AGENTS.md` says.

## Low: merge it yourself once checks are green

- Tests, fixtures, and synthetic data.
- The glossary and README.
- Copy, translations, and styles that do not change which data is read or written.
- Refactors with no behavior change outside the high areas.
- Tooling and CI that add or tighten checks.
- Minor and patch dependency updates.
