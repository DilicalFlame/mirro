# Mirro

A shared whiteboard for retros, brainstorms and system design. Everyone edits at once, work done offline merges when you are back, and a facilitator sorts notes into themes, draws diagrams from a sentence, writes the summary and reviews a design.

**On a board**

- Draw with a pen or marker, rub out with the eraser, and point with the laser. Hold still at the end of a stroke and it becomes a clean shape or line.
- Notes in eight colours, nine shapes, connectors, frames, pictures (paste, drop or pick) and stamps. `Ctrl` and an arrow key grows a flowchart.
- Everybody sees each other's cursor as the tool in hand, strokes while they are drawn, and what someone writes beside their cursor (`/`).
- Five themes, four backgrounds and a hand-drawn look belong to the board. Light or dark belongs to each person.
- Turn anything with the round handle at its lower left corner. It catches at every 45 degrees, and Shift gives steps of 15.
- Vote on what is there: 1, 3 or 5 votes each, secret until somebody shows the results. Commenters can vote too.
- Make tables (`Shift T`) or paste cells from a spreadsheet. Several people can fill in a table, add rows and move columns at the same time.
- Put web pages on the board (`W`, or paste a link): YouTube, Figma, Google Docs and most others. Nothing is loaded from another site until somebody opens the page. A card shows the page's own name and picture. A site that refuses to be shown inside another one opens as a copy: our server fetches the page's code and the card shows it in a sandbox, without its scripts and without your sign-in; links, searches and Back work. For a site that gives no copy (Instagram, Amazon), or to use the real page, **Open the real page** runs it in a browser on our server: everyone on the board sees it, and editors click and type in it together. Everyone hears what it plays, and can turn that off for themselves. It is forgotten when the last person leaves. A card can also mirror your own browser window, for you alone; keep a picture of it and everyone sees that.
- Speak, and each idea becomes a note. A recording can stay on the board as a voice note that everybody can play.
- Keep things together in groups (`Ctrl G`), line them up, space them out or tidy them into a grid, mirror them and make them fainter.
- Paste a Mermaid flowchart and it is drawn with shapes and lines you can edit.
- Drop or paste an Excalidraw drawing and it becomes objects you can edit.
- Present frame by frame, run a timer, and right-click for the rest. Press `?` for every shortcut.

## Run it

**Everything in containers.** Needs Docker.

```sh
{ echo PUBLIC_URL=http://localhost; echo EVAL_HOOKS=1; echo AI_FAKE=1
  for k in POSTGRES_PASSWORD TICKET_SECRET INTERNAL_KEY; do echo "$k=$(openssl rand -hex 32)"; done; } > .env
docker compose up -d --build --wait      # http://localhost
```

`AI_FAKE=1` gives the facilitator fixed answers. For real ones set `AI_FAKE=0` and `ANTHROPIC_API_KEY` in `.env`; only the worker receives the key. For a server, set `PUBLIC_URL=https://your.domain` and Caddy fetches the certificate. All settings: `.env.example`.

**For development.** Needs Node 24, pnpm and Docker.

```sh
pnpm install
pnpm dev                                 # http://localhost:5173, writes .env.local with fresh secrets
pnpm seed                                # once: the Northwind demo workspace and /s/demo; prints the password
```

The landing page is `landing/`, plain files with no build step. It is served at `/`; the application has every other address.

## How it fits together

```
 browser ──https──> Caddy ──┬── /            landing/ (static, GSAP)
  Svelte 5, canvas          ├── /b/… /w/…    apps/web (static, works offline)
  Yjs copy in IndexedDB     ├── /api/*       api-1, api-2     Hono: accounts, permissions, REST
        │                   └── /sync        sync-1, sync-2   Hocuspocus: the only writer of boards
        └── WebSocket ─────────────────────────┘   │
                                                   ├── Postgres  an append-only log per board, snapshots, versions
          worker  <── BullMQ ── Redis ─────────────┘             everything else in plain tables
          facilitator jobs      queue, relay between instances, events
```

- **A board is a Yjs document.** Each edit is applied locally, sent to a sync instance, appended to Postgres within about 50 ms and only then called saved. Every 500 rows, and when a board closes, the log is compacted into a snapshot.
- **One path for writes.** REST calls and the facilitator hand their changes to the sync service, so they meet live edits under the same merge rules, undo and permissions.
- **Two sync instances** relay through Redis. Losing one costs its clients a reconnect and no edits.
- **Roles are checked on the server** for each REST call and each socket. Lowering a role changes open boards at once.
- **A board can be shared on its own.** Its owners invite by email, answer requests for access or copy a link, from the board or the list of boards. Those people see that board and nothing else of the workspace.
- **The facilitator proposes, code decides.** The model returns a small JSON answer; code checks it, places everything and applies it as one change that anybody can undo. An undo keeps whatever people have changed since.

| Folder | |
|---|---|
| `packages/contracts` | object schema, roles, limits, API shapes |
| `packages/board` | operations on a document: apply, undo, layout, templates, SVG |
| `apps/api`, `apps/sync`, `apps/worker`, `apps/web` | the services and the client |
| `db` | schema, migrations, demo data, smoke test, repair |

## Test it

With `pnpm dev` running (add `AI_FAKE=1`), or against any deployment by setting `BASE`, for example `BASE=http://localhost pnpm test`:

```sh
pnpm check          # types
pnpm test           # documents, API contract, the facilitator's twelve fixed inputs
pnpm test:e2e       # browser journeys, roles, offline, exports, accessibility, 2,000 objects
pnpm test:storm     # six editors, 600 objects, one loses its network
KILL="docker compose stop sync-1" BASE=http://localhost pnpm test:storm    # and a sync instance goes away
```

`/eval` makes throwaway sessions and runs a check from the browser. `/status` shows the live instances and latencies. `AI_FAKE=0 pnpm test facilitator` runs the twelve inputs on the real model.

## Run it for others

- **Release:** `./release.sh NEW_TAG OLD_TAG` moves services one at a time, smoke tests, and goes back on failure.
- **Back up:** `docker compose exec -T postgres pg_dump -U mirro -Fc mirro > backup.dump`
- **Restore**, with the services stopped, since they hold boards and connections open:
  ```sh
  docker compose stop api-1 api-2 sync-1 sync-2 worker
  docker compose exec -T postgres pg_restore -U mirro -d mirro --clean --if-exists < backup.dump
  docker compose up -d --wait
  ```
- **One board does not load:** `docker compose exec api-1 node db/repair.ts BOARD_ID` rebuilds it from the older snapshot and the log.
- **Boards open but do not save:** look at `/readyz`. If Postgres is down, start it; browsers send again what is missing.

## Known limits

- One server is one point of failure. Postgres and Redis run once.
- 10,000 objects and 100 people per board are enforced limits; tests go up to 2,000 objects and seven clients.
- There is no email. Invitations are links to copy, and there is no password reset by mail. Addresses are not verified either: inviting an email lets in whoever signed up with it.
- Speech becomes text through the browser's own recognition. Where a browser has none, you get the recording. Recent versions of Chrome recognise many languages on the device; elsewhere the browser may send the audio to its vendor, and Mirro asks before that.
- PDFs use Helvetica. Lines with emoji or other scripts go in as pictures, so they cannot be selected.
- Pictures need a connection to be added: up to 5 MB each and 300 a board, kept in Postgres. An older version in the history is shown in the board's present look.
- When two people type in the same table cell, the last one wins. Other text is merged letter by letter.
- The API can make a table with its cells, but not change them afterwards.
- An open page lies above everything else on the board.
- In drawings from Excalidraw, the colours become the nearest ones here.
- Across a workspace, search matches board titles. The text of notes is searched inside an open board.

## Where it differs from the specification

- Heartbeats are kept in Redis sorted sets, and each board has a home instance for REST writes, chosen by hashing, so a read straight after a write sees it.
- Who came in through which link is a table of its own instead of a column on the session: one person can use several links.
- Invitations last 14 days, and one can be for a single board. The specification adds only workspace members to a board.
- Cursors stay, dimmed, when a pointer leaves the canvas, and names fade only when more than eight people are here.
- A tab in the background closes its event stream and catches up when it is shown, because browsers allow six connections per host.
