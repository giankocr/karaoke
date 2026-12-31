-- Solo agrega columnas vacías: no toca ninguna canción existente.
-- position null = orden de llegada (id). finished_at = cuándo salió de la fila.
alter table karaoke.songs add column position integer;
alter table karaoke.songs add column finished_at timestamptz;
