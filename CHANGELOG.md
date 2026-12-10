# Changelog

All notable changes to meetdo are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Meeting bot**: paste a Google Meet, Teams or Zoom link and a bot joins under its own name, waits for the host to let it in, and reads the chat. It never talks or posts, and turns itself off when the meeting ends. It runs in a separate worker (`apps/meeting-bot`, Docker Compose profile `bot`) and is off until the server sets `BOT_RUNNER`. The source card shows each step as it happens. Not yet tested against live meetings.
- Meeting bots can run on Fly.io (`BOT_RUNNER=fly`): each bot gets its own Machine, which destroys itself when the bot leaves. The repository has a ready `fly.toml`, and each release also publishes the bot image `ghcr.io/kaitzekos/meetdo-bot`.
- The README shows how to run the published Docker image with one `docker run` command.
- The dashboard's Links section says who can open your links (only this computer, the same Wi-Fi or anyone) and how to reach more people.
- **Share publicly**: one button in the dashboard gives meetdo a free public https address through a Cloudflare quick tunnel, so people anywhere can join without a server or an account. Join links and QR codes switch to it on every screen. Turn it off with `PUBLIC_SHARE=off`.
- The Docker image includes Cloudflare's `cloudflared`, so sharing works in Docker too.

### Changed

- Phones joining an event download about a third less: each screen now loads on its own, so the audience page no longer carries the dashboard.
- The README says plainly which chat sources have been tested against the real platform.
- A host who opens meetdo on `localhost` now gets join links and QR codes with the computer's Wi-Fi address, so phones on the same network can join. A set `PUBLIC_URL` is used instead when there is one.
- The README screenshots are retaken: the chat sources list matches the app, the join ticket shows a sample public address, and the analytics chart spreads the sample chat over time.
- The Microsoft Teams source no longer asks you to request "protected API" access from Microsoft. That form is gone, and admin consent for `Chat.Read.All` is now the only approval step.

### Fixed

- The event report says "1 source", "1 poll" and "1 person" instead of "1 sources", "1 polls" and "1 people".

### Removed

- The Zoom panelist bot (`apps/zoom-bot`, Compose profile `zoom-bot`). The meeting bot replaces it for meetings on your own Zoom account. Existing Zoom bot sources still show on their events.

### Security

- The event creation password is compared in constant time.
- `ws` (used by the Socket.IO client) is pinned to 8.23.1 or later, which fixes a memory exhaustion advisory ([GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)).

## [0.1.0] - 2026-12-09

The first public release.

### Added

**Live activities**

- Nomination rounds with categories, nominee lists and nicknames.
- Q&A with upvotes, moderation and host replies.
- Polls: multiple choice, word cloud, rating and open text, with votes by chat letter.
- Quizzes with a lobby, timed questions, speed scoring and a podium.

**Screens**

- An audience page that people open with a 6-digit code or a QR code. It leads with the live activity and lists the rest under "Also running".
- A presenter screen and a stream overlay.
- A host dashboard with activity badges on its tabs.
- Light and dark themes.

**For the host**

- A review list for unclear names, plus merging duplicates, renaming and adding nicknames.
- Removing any message from the count.
- Name matching that understands full names, nicknames and first name plus last initial.
- Optional AI help with messy names, used only when you add an Anthropic API key.
- An event report, a results CSV and a full audit CSV.
- Operator links that the admin can replace at any time, which revokes the old link.
- Saved event details and duplicating an event's setup.

**Chat sources**

- Zoom webinar and meeting chat, by webhook or Realtime Media Streams (RTMS).
- YouTube Live, Twitch, Discord and Facebook Live.
- Restream, which brings every chat it collects into one connection.
- Microsoft Teams meeting chat, through Microsoft Graph.
- A browser extension for Zoom on the web, Google Meet, Teams on the web and Skool.
- Importing a saved chat file (Zoom "Save chat", or `Name: message` lines).
- A Test connection button for each source, which also refuses sources with missing details.

**Running it**

- A Docker image for amd64 and arm64 at `ghcr.io/kaitzekos/meetdo`, and a Docker Compose file.
- Deploy guides for Docker, Railway, Fly.io and Cloudflare Tunnel.
- One SQLite database file for all data, with connector secrets encrypted at rest.
- An optional password for creating events (`CREATE_PASSWORD`).

[Unreleased]: https://github.com/kaitzekos/meetdo/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/kaitzekos/meetdo/releases/tag/v0.1.0
