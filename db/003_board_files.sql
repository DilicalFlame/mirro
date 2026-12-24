-- Pictures on a board. The id is made from the bytes, so the same picture is kept once for each board.
create table board_file (
  board_id text not null references board on delete cascade, id text not null, type text not null, bytes bytea not null,
  created_by text references app_user on delete set null, created_at timestamptz not null default now(), primary key (board_id, id)
);
