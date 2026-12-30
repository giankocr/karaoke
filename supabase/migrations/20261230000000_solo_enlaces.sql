-- La app ya no busca en YouTube: cada persona envía el enlace.
drop table karaoke.searches;
alter table karaoke.videos drop column seconds;
alter table karaoke.songs drop column seconds;
