# Contributing to meetdo

Thanks for helping. Bug reports, fixes, connector improvements and docs are all welcome. For a larger change, open an issue first so we can agree on the approach.

## Setup

You need Node.js 26 (see `.nvmrc`) and npm.

```sh
npm install
npm run dev
```

If `npm install` fails while building better-sqlite3 (common on Windows without the Visual Studio C++ tools), run `npm install --ignore-scripts` instead. better-sqlite3 ships prebuilt binaries, so it still works.

The server runs on http://localhost:3000 and the web app on http://localhost:5173.

The repository is an npm workspace:

- `apps/server`: Fastify, Socket.IO, Drizzle ORM on SQLite (better-sqlite3)
- `apps/web`: React app built with Vite
- `packages/shared`: types and schemas used by both

Dependency versions are pinned in `package-lock.json`. Keep Vite on version 7 (pinned through `overrides` in the root `package.json`) unless the change is discussed first.

## Checks

Run these before you open a pull request. CI runs the same steps.

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

`npm run test:watch` reruns tests as you edit.

End-to-end tests use Playwright. They build the app, start it on port 4310 with a throwaway data folder, and drive the host, audience and presenter screens in separate browsers:

```sh
npx playwright install chromium   # once
npm run e2e
```

To use a browser you already have instead, set `E2E_BROWSER_CHANNEL=msedge` (or `chrome`). A failed run keeps a trace in `test-results/`; open it with `npx playwright show-trace`.

## Database changes

Edit `apps/server/src/db/schema.ts`, then generate a migration:

```sh
npm run db:generate --workspace @meetdo/server
```

Commit the generated files in `apps/server/drizzle/`. The server applies migrations on start.

## Commits and pull requests

- Write short, capitalized, imperative commit messages, the way you would say it: "Add poll results view", "Fix code entry on small screens". No type prefixes.
- Keep each pull request to one change, with tests where it makes sense.
- Describe what changed and how you checked it.

## Security issues

Do not open a public issue for a vulnerability. See [SECURITY.md](SECURITY.md).
