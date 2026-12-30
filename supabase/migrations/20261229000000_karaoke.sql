-- Esquema propio, fuera de la API pública de Supabase (que solo expone "public").
-- Solo la función "karaoke" lee y escribe aquí.
create schema karaoke;

create table karaoke.parties (
  id         integer generated always as identity primary key,
  code       text not null unique,
  name       text not null,
  host_hash  text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table karaoke.videos (
  id         text primary key,
  title      text not null,
  channel    text not null,
  seconds    integer,
  fetched_at timestamptz not null default now()
);

create table karaoke.searches (
  term       text primary key,
  video_ids  jsonb not null,
  created_at timestamptz not null default now()
);

create table karaoke.songs (
  id         integer generated always as identity primary key,
  party_id   integer not null references karaoke.parties(id) on delete cascade,
  singer     text not null,
  guest_hash text not null,
  video_id   text not null,
  title      text not null,
  channel    text not null,
  seconds    integer,
  status     text not null default 'queued'
             check (status in ('queued', 'playing', 'done', 'skipped', 'removed')),
  created_at timestamptz not null default now()
);

create index songs_party_status_idx on karaoke.songs (party_id, status, id);
-- Nunca puede haber dos canciones sonando en la misma fiesta.
create unique index songs_one_playing_idx on karaoke.songs (party_id) where status = 'playing';

-- Segunda barrera: RLS sin políticas niega todo a los roles públicos.
alter table karaoke.parties enable row level security;
alter table karaoke.videos enable row level security;
alter table karaoke.searches enable row level security;
alter table karaoke.songs enable row level security;
revoke all on schema karaoke from public;
