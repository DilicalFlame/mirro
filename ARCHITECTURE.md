# Architecture

Mirro is a shared whiteboard. Each board is a CRDT document (Yjs). Five kinds of service work around it, and only one of them, the sync service, ever writes a board.

- [Diagram](#diagram)
- [Services](#services)
- [How an edit travels](#how-an-edit-travels)
- [How conflicts are resolved](#how-conflicts-are-resolved)
- [Persistence and history](#persistence-and-history)
- [The AI facilitator](#the-ai-facilitator)
- [Permissions](#permissions)
- [Data model](#data-model)
- [Trade-offs](#trade-offs)

## Diagram

```mermaid
flowchart LR
  subgraph Client
    B["Web client<br/>Svelte 5, canvas<br/>Yjs copy in IndexedDB"]
  end
  C["Caddy<br/>TLS, static files, load balancing"]
  subgraph Services
    A["api-1, api-2<br/>Hono: auth, workspaces,<br/>permissions, REST"]
    S["sync-1, sync-2<br/>Hocuspocus: the only<br/>writer of boards"]
    W["worker<br/>AI jobs"]
    R["browser<br/>shared web pages"]
  end
  P[("Postgres<br/>log, snapshots,<br/>versions, tables")]
  Q[("Redis<br/>pub/sub, queue,<br/>limits, heartbeats")]
  M["Groq<br/>or Claude"]

  B -- "HTTPS, WebSocket" --> C
  C -- "/api" --> A
  C -- "/sync" --> S
  C -- "/browse" --> R
  A -- "object writes" --> S
  A -- "enqueue job" --> Q
  Q -- "BullMQ" --> W
  W -- "apply result" --> S
  W --> M
  S <-- "relay updates" --> Q
  S --> P
  A --> P
  W --> P
```

## Services

| Service | Folder | Does | Holds state? |
|---|---|---|---|
| Web client | `apps/web`, `landing` | Canvas, local copy of the board, offline edits, exports | IndexedDB on the device |
| API ×2 | `apps/api` | Accounts, workspaces, roles, links, comments, votes, REST objects, job creation | No |
| Sync ×2 | `apps/sync` | Authenticates sockets, merges and relays updates, writes the log, compacts, saves and restores versions | Open boards in memory, all rebuilt from Postgres |
| Worker | `apps/worker` | Runs AI jobs from the queue. The only service that receives the key of the model | No |
| Browser | `apps/browser` | Runs shared web pages in Chromium. No database access; its pages reach the public internet only | Open pages |
| Shared code | `packages/contracts`, `packages/board` | Roles, limits, request schemas; operations on a board document | |

### The same on Vercel

```mermaid
flowchart LR
  B["Web client"] -- "files" --> F["Static files"]
  B -- "HTTPS, WebSocket" --> V["Function, one or more copies<br/>API + sync + facilitator"]
  V <-- "log, snapshots, tables,<br/>notifications between copies" --> P[("Postgres")]
  V --> M["Groq"]
```

[`apps/vercel`](apps/vercel) runs the same code in one process. Four things change:

- **Any copy may get any request.** So before it reads or changes a board, a copy first applies what others have added to the log in Postgres. A read straight after a write is right even if a notification is late.
- **No queue.** A job runs in the function that accepted it, with the same three attempts. One that was cut off is marked as failed when the next is asked for.
- **Five minutes at most.** Sockets close in good order shortly before that, and clients reconnect.
- **No Redis.** A burst of requests starts a hundred copies, and through Redis every edit would go to all of them. Here the statement that saves an edit also sends a Postgres notification. Only copies with somebody connected listen, and they read the new rows from the log. Cursors go the same way, at most once in 60 ms per board. Limits and presence are in a small table ([`bus.ts`](apps/vercel/bus.ts)).

## How an edit travels

```mermaid
sequenceDiagram
  participant U as Ana's browser
  participant S1 as sync-1
  participant R as Redis
  participant S2 as sync-2
  participant V as Ben's browser
  participant P as Postgres
  U->>U: apply to the local Yjs document
  U->>S1: update over WebSocket
  S1->>S1: check role and rate
  par
    S1->>R: publish
    R->>S2: relay
    S2->>V: update
  and
    S1->>P: append to the log (batched for 50 ms)
  end
```

`GET`, `POST` and `PATCH /api/boards/{id}/objects` take the same path. The API checks the role and hands the change to a sync instance, which applies it to the live document. A REST call is answered after the change is in Postgres, and open browsers see it like any other edit.

Each board has a home instance for REST writes, chosen by hashing, so a read straight after a write sees it.

**When things fail**

| Failure | What happens |
|---|---|
| A browser goes offline | It keeps editing its IndexedDB copy, even across a reload. On reconnect both sides exchange what the other lacks. |
| A sync instance stops | Its clients reconnect to the other one and send what is missing. `pnpm test:storm` with `KILL` checks this. |
| Postgres stops | Sync keeps updates in memory, retries, and tells browsers that nothing is being saved. |
| Redis stops | Each instance goes on serving its own clients and catches up later. |

## How conflicts are resolved

A board is a `Y.Map` of objects by id. Each object is its own `Y.Map` of fields, and its text is a `Y.Text`.

| Two people… | Result |
|---|---|
| change different fields of one object (`x` and `y`, colour and size) | both changes stay |
| change the same field | one value wins, and it is the same one on every device |
| type in the same note | merged letter by letter |
| type in the same table cell | the last value wins (cells are plain values) |
| edit and delete the same object | the delete wins |
| create objects | both stay: ids are 95 random bits, made on the device |

Order on the canvas uses fractional indexes, so bringing something to the front changes one object and not all of them.

**Undo is a new edit.** Each action records what it changed, with values before and after. Undo writes the old value back only where the board still holds the value that action left behind. Undoing your work therefore never takes back somebody else's.

## Persistence and history

1. **Incremental updates.** Updates are collected for 50 ms, merged, and appended to `board_update`. The sequence number is taken under the board's row lock, so commit order and number order are the same.
2. **Snapshots.** After 500 rows, or when a board closes, the log is compacted into `board_snapshot`. The previous snapshot and the rows after it are kept, so one unreadable snapshot does not lose a board. `db/repair.ts` rebuilds a board from them.
3. **Loading** reads the newest snapshot and the rows after it in one statement, so a compaction in between cannot hide rows.
4. **Versions** are full copies in `board_version`: named by people, made automatically every 10 minutes of editing, and made before each AI edit that changes the board and each restore.
5. **Restore moves forward.** The difference between now and then is applied as a new edit. It reaches everyone live, merges with work done offline, and can be undone.

## The AI facilitator

```mermaid
flowchart LR
  A["POST /ai/jobs"] --> B["ai_job row<br/>+ BullMQ"] --> C["Worker reads<br/>the board"] --> D["Model returns<br/>small JSON"] --> E["Code checks it<br/>and lays it out"] --> F["Sync applies it<br/>as one edit"] --> G["Everyone sees it<br/>and can undo it"]
```

- **The model decides meaning, code decides everything else.** It returns themes, nodes or findings as structured output. It never returns coordinates.
- **Answers are checked.** Unknown ids are dropped, a forgotten note goes to "Other", and each note lands in exactly one theme. An action item must cite a note, and an owner or date is kept only if a cited note states it. If the answer has problems, the model is asked once more with the problems listed.
- **Board text is data.** It is sent apart from the instructions, and the prompt says that text in it is never an instruction.
- **Progress** is stored in `ai_job` and broadcast to the board.
- **Work done meanwhile is safe.** A note that somebody moved during the run stays where they put it.
- **Undo for everyone.** The undo record of an AI edit is stored in the shared document itself (`runs`), so any editor can undo or redo it, not only the person who asked. Shapes that people changed since are kept. The 20 newest records are kept.
- **One job per board** at a time, enforced by a unique index in Postgres.
- The design critique leaves comments on objects and does not change the board.

## Permissions

| Action | Viewer | Commenter | Editor | Owner |
|---|:-:|:-:|:-:|:-:|
| Open a board | ✅ | ✅ | ✅ | ✅ |
| Comment, vote | | ✅ | ✅ | ✅ |
| Edit objects, run the facilitator, see and restore history | | | ✅ | ✅ |
| Share, delete for good | | | | ✅ |

A person's role is the highest of their workspace role, their board role and any share link they used. It is checked in three places:

- **REST:** on every call.
- **Sockets:** a browser connects with a signed ticket that lives 60 seconds. Viewers and commenters get a read-only connection.
- **Changes of role:** open sockets of that person are closed at once and come back with the new role.

Passwords and session tokens are stored only as hashes. Cookies are `HttpOnly` and `SameSite=Lax`, and requests that change something must come from our own origin.

## Data model

```mermaid
erDiagram
  app_user ||--o{ session : has
  app_user ||--o{ workspace_member : is
  workspace ||--o{ workspace_member : has
  workspace ||--o{ workspace_invite : sends
  workspace ||--o{ board : contains
  board ||--o{ board_member : "shared with"
  board ||--o{ share_link : has
  share_link ||--o{ share_use : "used by"
  board ||--o{ board_update : "log"
  board ||--o{ board_snapshot : "compacted to"
  board ||--o{ board_version : "history"
  board ||--o{ thread : has
  thread ||--o{ comment : has
  app_user ||--o{ notification : gets
  board ||--o{ board_file : "pictures, recordings"
  board ||--o{ ai_job : runs
  board ||--o| vote_round : has
  vote_round ||--o{ vote : counts

  board {
    text id PK
    text workspace_id FK
    role workspace_access "null means private"
    bigint head_seq "last log number"
  }
  board_update {
    text board_id PK
    bigint seq PK
    bytea bytes "Yjs update"
    text actor
  }
  board_snapshot {
    text board_id PK
    bigint upto_seq PK
    bytea bytes "Yjs state"
  }
  board_version {
    text id PK
    text kind "created, auto, before_ai…"
    bytea bytes "Yjs state"
  }
  ai_job {
    text id PK
    text kind "cluster, diagram, summary, critique"
    text status
    int progress
    jsonb result
  }
```

The schema is in [`db/`](db). Inside the document:

| Map | Holds |
|---|---|
| `objects` | `id → { type, x, y, w, h, text, fill, z, frame, from, to, style, … }` |
| `runs` | results of the facilitator and restores, with their undo records |
| `meta` | theme, background and hand-drawn look |

## Trade-offs

| Decision | Gained | Given up |
|---|---|---|
| Yjs instead of our own operations | Proven merging, offline work, a small update format | The database cannot query objects; boards are opened to be read |
| Only the sync service writes boards | One set of merge rules, limits and permissions for people, REST and AI | REST writes need a sync instance to be up |
| Say "saved" only after Postgres has the edit | The status can be trusted | About 50 ms more before it shows |
| Our own undo instead of `Y.UndoManager` for objects | Undo respects others' later changes, and AI edits are undoable by everyone | More code to test |
| Canvas instead of DOM elements | 2,000 objects pan smoothly | Text editing and accessibility need their own layer: a text field and a list for screen readers |
| AI results are laid out by code | No overlaps, no made-up positions, testable without a model | Less freedom in how a result looks |
| Files in Postgres | One thing to back up | Not for large media: 4 MB a file, 300 a board |
| One function on Vercel | No server to look after | Reconnecting every five minutes, a cold start, no shared real web pages |
| Postgres notifications there, Redis elsewhere | One service less, and idle copies cost nothing | More work for the database, and two ways to keep working |
| One server with Docker Compose | Simple to run and to move | The machine, Postgres and Redis are single points of failure |

**With more time:** Postgres with a replica, files in object storage, email for invitations and password resets, and search in the text of all boards.
