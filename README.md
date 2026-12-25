<div align="center">

<img src="apps/web/public/logo.svg" width="72" alt="Mirro logo">

# Mirro

**An infinite whiteboard where a whole team edits at once, work done offline merges cleanly,<br>and an AI facilitator tidies up when the talking stops.**

[![CI](https://github.com/DilicalFlame/mirro/actions/workflows/ci.yml/badge.svg)](https://github.com/DilicalFlame/mirro/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Svelte](https://img.shields.io/badge/Svelte_5-FF3E00?logo=svelte&logoColor=white)
![Yjs](https://img.shields.io/badge/CRDT-Yjs-2348D6)
![Postgres](https://img.shields.io/badge/Postgres-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white)

### [Open the live app → mirro-fawn.vercel.app](https://mirro-fawn.vercel.app)

Log in as `ana@northwind.example` with `mirro-demo-2026`, or [look in as a guest](https://mirro-fawn.vercel.app/s/demo).

[Setup](#setup) · [Test logins](#test-logins) · [Feature status](#feature-status) · [Test hooks](#test-hooks) · [Tests](#tests) · [AI usage log](#ai-usage-log) · [**Architecture**](ARCHITECTURE.md)

</div>

![Three people on one board, with live cursors](docs/screenshots/realtime.png)

## Screenshots

| Landing page | Boards |
|:-:|:-:|
| ![Landing page](docs/screenshots/landing.png) | ![List of boards](docs/screenshots/boards.png) |
| **AI: notes sorted into themes** | **AI: a diagram from one sentence** |
| ![Nine notes in three labelled themes](docs/screenshots/cluster.png) | ![URL shortener drawn as shapes and connectors](docs/screenshots/diagram.png) |
| **Comments and mentions** | **Version history** |
| ![Comment threads beside the board](docs/screenshots/comments.png) | ![Earlier versions of a board](docs/screenshots/history.png) |
| **Sharing and roles** | **Live cursors** |
| ![Share dialog with roles and a link](docs/screenshots/share.png) | ![Three people on one board](docs/screenshots/realtime.png) |

<sub>The two AI pictures were taken with `AI_FAKE=1`, which gives fixed answers instead of calling the model.</sub>

## Setup

### Everything in containers

Needs Docker.

```sh
git clone https://github.com/DilicalFlame/mirro.git && cd mirro
{ echo PUBLIC_URL=http://localhost; echo EVAL_HOOKS=1; echo AI_FAKE=1
  for k in POSTGRES_PASSWORD TICKET_SECRET INTERNAL_KEY; do echo "$k=$(openssl rand -hex 32)"; done; } > .env
docker compose up -d --build --wait      # http://localhost
docker compose exec -e DEMO_PASSWORD=mirro-demo-2026 api-1 node db/seed.ts   # demo workspace and logins
```

### For development

Needs Node 24, pnpm and Docker.

```sh
pnpm install
pnpm dev                                 # http://localhost:5173, writes .env.local with fresh secrets
DEMO_PASSWORD=mirro-demo-2026 pnpm seed  # once, in a second terminal
```

### Settings

Every setting is in [`.env.example`](.env.example).

| Variable | What it does |
|---|---|
| `PUBLIC_URL` | The address people use. With `https://your.domain`, Caddy fetches the certificate. |
| `POSTGRES_PASSWORD`, `TICKET_SECRET`, `INTERNAL_KEY` | Secrets. Make each with `openssl rand -hex 32`. |
| `GROQ_API_KEY` | For real AI answers from Groq. Only the worker receives it. |
| `GROQ_MODEL` | The Groq model, `openai/gpt-oss-120b` by default. At its rate limit, `openai/gpt-oss-20b` is asked once instead. |
| `ANTHROPIC_API_KEY` | For answers from Claude, when there is no Groq key. |
| `AI_FAKE` | `1` gives fixed answers without a key, `0` calls the model. |
| `AI_MODEL` | The Claude model, `claude-sonnet-5-6` by default. |
| `EVAL_HOOKS` | `1` opens the [test hooks](#test-hooks) and `/eval`. |
| `BROWSER_PAGES` | How many shared web pages may be open at once. |

## Test logins

They work on the [live app](https://mirro-fawn.vercel.app). On your own copy, the seed command above creates them. The accounts hold demo data only.

| Email | Password | Role |
|---|---|---|
| `ana@northwind.example` | `mirro-demo-2026` | Owner |
| `ben@northwind.example` | `mirro-demo-2026` | Editor |
| `mia@northwind.example` | `mirro-demo-2026` | Editor |
| `tomas@northwind.example` | `mirro-demo-2026` | Commenter |
| none, open `/s/demo` | none | Viewer, as a guest |

To see live editing, log in as Ana and as Ben in two different browsers and open **Q3 retro**.

## Feature status

| | Requirement | Status | Where to look |
|---|---|:-:|---|
| **M1** | Accounts, workspaces, boards, four roles enforced on the server, share links | ✅ | `apps/api` |
| **M2** | Infinite canvas: shapes, notes, text, connectors, frames; select, move, resize; undo and redo per person | ✅ | `apps/web/src/canvas` |
| **M3** | CRDT sync, live cursors with names, 10+ editors, offline edits merge | ✅ | `apps/sync` |
| **M4** | Snapshot compaction, version history with restore, 2,000 objects in under 2 seconds | ✅ | `apps/sync/log.ts` |
| **M5** | Comments and mentions on objects, notifications | ✅ | `apps/api/talk.ts` |
| **M6** | AI: cluster notes, text to diagram, summary with action items; async with progress, synced, undoable | ✅ | `apps/worker` |
| **G1** | Export to PNG, SVG and PDF; templates | ✅ | `apps/web/src/panels/Export.svelte` |
| **G2** | Smooth panning at 2,000 objects | ✅ | `tests/load.spec.ts` |
| **Bonus** | Voice to sticky notes | ✅ | `apps/web/src/panels/Voice.svelte` |
| **Bonus** | "Critique my design", which leaves comments | ✅ | `apps/worker/kinds.ts` |
| **Bonus** | Realtime across two server instances with Redis | ✅ | `compose.yml` |

✅ built and covered by automated tests. Those use fixed AI answers; on 26 December all four AI features were also run on the live app with GPT-OSS at Groq. Each finished in 2 to 3 seconds and showed up for a second person, and undoing the first three put the board back as it was. The voice test uses simulated speech.

**Measured** on 26 December 2026, on one Windows PC running the production containers:

| Check | Result |
|---|---|
| Six real browsers and the REST API writing at once, one browser going offline | 151 of 151 objects, the same everywhere |
| Six raw clients, 600 objects, one sync instance stopped halfway | no lost edits |
| 300 creates at once, then 600 patches at once | 1.0 s and 1.0 s, no lost edits |
| Board with 2,000 objects, first paint | 0.6 to 0.9 s |
| The same board while panning | 95% of frames within 7.1 ms |

**On the live app**, the same day, over the internet from one PC:

| Check | Result |
|---|---|
| Six editors and the REST API writing at once, one editor going offline and back | 600 of 600 objects, the same for all seven clients |
| 300 creates at once, then 600 patches at once | 1.5 s and 2.4 s, no lost edits |
| An edit or a cursor reaching the others | 0.1 to 0.2 s |
| REST writes, 20 at a time | median 0.14 s, 95% within 0.2 s |
| Board with 2,000 objects, first paint | 1.7 s |
| Reconnecting when a function ends after five minutes | 1 s, no lost edits |

<details>
<summary><b>Everything you can do on a board</b></summary>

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

</details>

## Test hooks

Open when `EVAL_HOOKS=1`. Changes go through the same document as the canvas, so open browsers show them live.

| Method | Path | Returns |
|---|---|---|
| `POST` | `/api/eval/session` | `board_id`, `owner_token`, `editor_token`, `commenter_token`, `viewer_token` |
| `GET` | `/api/boards/{board_id}/objects` | `{"objects": [{"id", "type", "x", "y", "w", "h", "text", …}]}` |
| `POST` | `/api/boards/{board_id}/objects` | the new object with its `id` |
| `PATCH` | `/api/boards/{board_id}/objects/{id}` | the changed object |

```sh
BASE=http://localhost
S=$(curl -s -X POST $BASE/api/eval/session)
BOARD=$(echo "$S" | jq -r .board_id); TOKEN=$(echo "$S" | jq -r .editor_token)
curl -s -X POST $BASE/api/boards/$BOARD/objects -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"type":"sticky","x":0,"y":0,"w":160,"h":160,"text":"Hello"}'
echo "$BASE/b/$BOARD?token=$TOKEN"       # open the board in a browser
```

`/eval` does the same from a page and runs a check. `/status` shows the live instances and latencies.

## Tech stack

| Part | Built with |
|---|---|
| Client | Svelte 5, Canvas 2D, Yjs, IndexedDB, service worker; GSAP on the landing page |
| Realtime | Hocuspocus, Redis pub/sub |
| API and jobs | Node 24, Hono, Zod, BullMQ |
| Storage | Postgres 18, Redis 8 |
| AI | GPT-OSS on Groq, or Claude; both with structured outputs |
| Delivery | Vercel, or Docker Compose and Caddy; GitHub Actions |

The diagram, the data model and the trade-offs are in [**ARCHITECTURE.md**](ARCHITECTURE.md).

## Tests

With `pnpm dev` running (add `AI_FAKE=1`), or against any deployment by setting `BASE`. Two of the browser tests, for offline work and for copies of web pages, need the built application: use `BASE=http://localhost` with the containers. Two others cannot pass on the live app: one counts the shapes of the fixed AI answer, and one opens a shared real web page.

```sh
pnpm check          # types
pnpm test           # documents, API contract, facilitator
pnpm test:e2e       # browser journeys, roles, offline, exports, accessibility, 2,000 objects
pnpm test:storm     # six editors, 600 objects, one loses its network
KILL="docker compose stop sync-1" BASE=http://localhost pnpm test:storm    # and a sync instance goes away
AI_FAKE=0 pnpm test facilitator    # the facilitator's fixed inputs on the real model
```

CI runs all of them except the last against the production images, and scans the history for secrets.

## AI usage log

**In the product:** the facilitator asks a model on Groq (or Claude, with that key instead) for clustering, diagrams, summaries and critiques. The prompts are in [`apps/worker/kinds.ts`](apps/worker/kinds.ts).

**In building it:** the code, tests and documentation were written with Claude Code (Claude Opus 5.6), working from a written specification and UI designs, and directed by Devesh.

| Date | What Claude Code was used for | Direction given |
|---|---|---|
| 24 Dec | First version: landing page, API, sync, worker, client, tests, containers | The specification and UI designs |
| 24 Dec | Sharing single boards, live cursors, layout fixes | Problems found while using the app |
| 24 Dec | Drawing tools, themes, voting, Excalidraw import | Take the best ideas from well-known whiteboards |
| 24 Dec | Rotation, laser fix, new toolbar, keyboard focus | Problems found while using the app |
| 24 Dec | Tables, web pages on the board, voice notes, groups, Mermaid | Requested features |
| 24 Dec | Shared real web pages, with sound | Requested features |
| 26 Dec | Check against the brief, two unreliable tests fixed, README, architecture document, screenshots | The brief and the submission checklist |
| 26 Dec | Groq for the facilitator, one-function build for Vercel without Redis, load tests on the live app | Use Groq for the AI, and deploy to Vercel |

## Deploy to Vercel

[`apps/vercel`](apps/vercel) puts the API, the sync service and the facilitator into one function, and the client beside it as static files. It needs a Postgres that Vercel can reach, such as Neon's free plan, and no Redis. Without `DATABASE_URL` the pages open, but nobody can log in.

```sh
vercel link
vercel env add NAME production     # PUBLIC_URL, DATABASE_URL, TICKET_SECRET, INTERNAL_KEY, GROQ_API_KEY, AI_FAKE=0, EVAL_HOOKS=1
DATABASE_URL=... node db/migrate.ts
vercel deploy --prod
```

What differs from the containers: shared real web pages are not offered, since they need a server of their own. A function ends after five minutes, so clients reconnect about that often; edits made in between are kept on the device and sent again.

## Run it on a server

- **Release:** `./release.sh NEW_TAG OLD_TAG` moves services one at a time, smoke tests, and goes back on failure.
- **On Ubuntu 23.10 or later**, shared web pages need `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` on the server, because Chromium builds its sandbox with user namespaces. To keep it after a restart, put the setting in `/etc/sysctl.d/`. Everything else works without it.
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

- On Groq's free plan the facilitator gets 8,000 tokens a minute and 100 requests a day for each of its two models. A job waits up to 90 seconds for its turn, then says that the limit is reached.
- The live app runs on free plans of Vercel, Neon and Groq. After a quiet time the first answer may take a few seconds, and a very large burst of requests may wait for the small database.
- With Docker Compose, one server is one point of failure. Postgres and Redis run once.
- 10,000 objects and 100 people per board are enforced limits; tests go up to 2,000 objects and seven clients.
- There is no email. Invitations are links to copy, and there is no password reset by mail. Addresses are not verified either: inviting an email lets in whoever signed up with it.
- Speech becomes text through the browser's own recognition. Where a browser has none, you get the recording. Recent versions of Chrome recognise many languages on the device; elsewhere the browser may send the audio to its vendor, and Mirro asks before that.
- PDFs use Helvetica. Lines with emoji or other scripts go in as pictures, so they cannot be selected.
- Pictures need a connection to be added: up to 4 MB each and 300 a board, kept in Postgres. An older version in the history is shown in the board's present look.
- When two people type in the same table cell, the last one wins. Other text is merged letter by letter.
- The API can make a table with its cells, but not change them afterwards.
- An open page lies above everything else on the board.
- In drawings from Excalidraw, the colours become the nearest ones here.
- Across a workspace, search matches board titles. The text of notes is searched inside an open board.
