-- Voting: one round at a time on a board. Votes are kept here and not in the shared document, so they stay secret until the round ends.
create table vote_round (
  id text primary key, board_id text not null references board on delete cascade, each int not null check (each between 1 and 20),
  started_by text references app_user on delete set null, created_at timestamptz not null default now(), ended_at timestamptz
);
create unique index vote_round_board on vote_round (board_id);
create table vote (
  round_id text not null references vote_round on delete cascade, user_id text not null references app_user on delete cascade, object_id text not null,
  n int not null check (n > 0), primary key (round_id, user_id, object_id)
);
