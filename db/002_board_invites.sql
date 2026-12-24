-- An invitation may be for one board only. The person then never joins the workspace.
alter table workspace_invite add column board_id text references board on delete cascade;
create index on workspace_invite (board_id) where board_id is not null;
-- The role somebody asks for on a board, until an owner has answered.
alter table notification add column role role;
