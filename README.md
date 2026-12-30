# Karaoke en fila

Tus amigos escanean un QR, buscan una canción en YouTube, ponen su nombre y entran a la fila. La pantalla de la TV presenta a cada quien y reproduce las canciones en el orden en que se eligieron.

- **Página:** sitio estático de Next.js, publicado en GitHub Pages.
- **Fila y búsqueda:** función `karaoke` y base de datos en Supabase (`supabase/`).

## Usarla

- En la computadora conectada a la TV: **Organizar una fiesta**, escribe el PIN y pulsa **Empezar el karaoke**.
- Tus amigos escanean el QR o escriben el código.
- **Copiar enlace de control** te permite saltar o quitar canciones desde tu celular. No lo compartas: quien lo tenga controla la fiesta.

## Configuración en Supabase

Secretos de la función (Edge Functions > Secrets). Nunca van en este repositorio:

- `HOST_PIN`: PIN largo para crear fiestas.
- `YOUTUBE_API_KEY`: clave gratuita de **YouTube Data API v3**, creada en https://console.cloud.google.com. Sin ella la búsqueda no funciona, pero pegar enlaces sí.

## Límites

- YouTube permite 100 búsquedas al día. Las repetidas se guardan 7 días y no cuentan. Pegar un enlace tampoco cuenta.
- Cada fiesta se cierra a las 48 horas. Cada celular puede tener 10 canciones en espera.
- Algunos videos no permiten reproducirse fuera de YouTube; la pantalla los salta sola.

## Probar en tu computadora

Necesita Node 22.18 o superior. No requiere cuenta de Supabase: usa una base local en `.data/`. El PIN local es `local`.

    npm install
    npm run dev
    npm test

## Publicar cambios

    npm run publicar                                                     # la página
    npx supabase functions deploy karaoke --no-verify-jwt --use-api      # la función
    npx supabase db push                                                 # migraciones nuevas

Los dos últimos necesitan `npx supabase login` y `npx supabase link` una vez.
