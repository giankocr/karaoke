-- Resultados guardados 7 días: una búsqueda repetida no gasta cuota de YouTube.
create table karaoke.searches (
  term       text primary key,
  videos     jsonb not null,
  created_at timestamptz not null default now()
);
alter table karaoke.searches enable row level security;
