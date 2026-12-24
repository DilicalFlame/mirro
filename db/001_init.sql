create type role as enum ('viewer','commenter','editor','owner');   -- ordered, so max() works

create table app_user (
  id text primary key, email text unique, name text not null, colour text not null,
  password_hash text, guest boolean not null default false,
  notify jsonb not null default '{"mention":true,"reply":true,"job":true}',
  last_active_at timestamptz, created_at timestamptz not null default now(),
  check (guest or (email is not null and password_hash is not null)));

create table session (
  token_hash bytea primary key, user_id text not null references app_user on delete cascade,
  expires_at timestamptz not null);

create table workspace (
  id text primary key, slug text not null unique, name text not null,
  default_access role default 'editor',            -- null means new boards start private
  links_allowed boolean not null default true, created_at timestamptz not null default now());

create table workspace_member (
  workspace_id text references workspace on delete cascade, user_id text references app_user on delete cascade,
  role role not null, primary key (workspace_id, user_id));

create table workspace_invite (
  id text primary key, workspace_id text not null references workspace on delete cascade,
  token_hash bytea not null unique, email text, role role not null check (role <> 'owner'),
  invited_by text not null references app_user, expires_at timestamptz not null, accepted_at timestamptz);

create table board (
  id text primary key, workspace_id text not null references workspace on delete cascade,
  title text not null, workspace_access role,      -- null means private
  created_by text not null references app_user, head_seq bigint not null default 0,
  is_eval boolean not null default false, trashed_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index on board (workspace_id, updated_at desc);

create table board_member (
  board_id text references board on delete cascade, user_id text references app_user on delete cascade,
  role role not null, primary key (board_id, user_id));
create table board_star (
  board_id text references board on delete cascade, user_id text references app_user on delete cascade,
  primary key (board_id, user_id));
create table share_link (
  id text primary key, board_id text not null references board on delete cascade,
  token text not null unique, role role not null check (role <> 'owner'),
  uses int not null default 0, expires_at timestamptz, revoked_at timestamptz,
  created_by text references app_user, created_at timestamptz not null default now());
-- who came in through which link: one person may hold several, and turning one off must reach exactly its guests
create table share_use (
  link_id text references share_link on delete cascade, user_id text references app_user on delete cascade,
  primary key (link_id, user_id));

create table board_update (
  board_id text references board on delete cascade, seq bigint, bytes bytea not null, actor text,
  created_at timestamptz not null default now(), primary key (board_id, seq));
create table board_snapshot (
  board_id text references board on delete cascade, upto_seq bigint, bytes bytea not null,
  object_count int not null, layout jsonb not null, -- rectangles for the loading screen
  created_at timestamptz not null default now(), primary key (board_id, upto_seq));
create table board_version (
  id text primary key, board_id text not null references board on delete cascade,
  kind text not null, name text, bytes bytea not null, object_count int not null, actors text[] not null,
  created_at timestamptz not null default now());
create index on board_version (board_id, created_at desc);

create table thread (
  id text primary key, board_id text not null references board on delete cascade,
  object_id text, x double precision not null, y double precision not null,
  source text not null default 'person', job_id text, resolved_by text, resolved_at timestamptz,
  created_at timestamptz not null default now());
create table comment (
  id text primary key, thread_id text not null references thread on delete cascade,
  author_id text references app_user, body text not null check (length(body) <= 4000),
  mentions text[] not null default '{}', client_key text unique,
  created_at timestamptz not null default now(), edited_at timestamptz);
create table notification (
  id text primary key, user_id text not null references app_user on delete cascade,
  kind text not null, actor_id text, board_id text references board on delete cascade,
  thread_id text references thread on delete cascade, comment_id text references comment on delete cascade,
  body text not null, link text, created_at timestamptz not null default now(), read_at timestamptz);
create index on notification (user_id, created_at desc);

create table ai_job (
  id text primary key, board_id text not null references board on delete cascade,
  kind text not null, input jsonb not null, status text not null default 'queued',
  stage text, progress int not null default 0, result jsonb, error text,
  requested_by text not null references app_user, attempts int not null default 0, undone boolean not null default false, usage jsonb,
  created_at timestamptz not null default now(), finished_at timestamptz);

create index on workspace_member (user_id);
create index on board_member (user_id);
create index on share_use (user_id);
create index on share_link (board_id);
create index on workspace_invite (workspace_id);
create index on thread (board_id);
create index on comment (thread_id);
create index on ai_job (board_id, created_at desc);
-- one running job per board, kept by the database so two requests at once cannot both win
create unique index one_job_per_board on ai_job (board_id) where status in ('queued','running','applying');
