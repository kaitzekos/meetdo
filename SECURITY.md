# Security policy

## Reporting a vulnerability

Please report security problems privately. Do not open a public issue.

Use GitHub's private vulnerability reporting: open the repository's Security tab and choose "Report a vulnerability". If that option is not available, open an issue that only asks for a private contact, without any details of the problem.

Include:

- what the problem is and what an attacker could do with it
- steps to reproduce, or a proof of concept
- the meetdo version or commit, and how it was deployed

You should get a reply within a week. Please give us a reasonable time to release a fix before you share details publicly.

## Supported versions

Fixes go into the latest release. Upgrade to it to get security fixes.

## Scope

In scope: the meetdo server, web app, browser extension and bots in this repository.

Out of scope: problems in a deployment's own setup, such as a missing `CREATE_PASSWORD` on a public server, an exposed port, or a `TRUST_PROXY` value that does not match the proxies in front of it. See the security notes in the [README](README.md#security-notes).
