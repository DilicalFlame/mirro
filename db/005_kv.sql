-- Only used where there is no Redis (apps/vercel): limits, who is on which board, and messages too long for a notification.
-- Unlogged: nothing in it matters after a crash.
create unlogged table kv (k text primary key, v text not null, until timestamptz not null);
create index on kv (until);
