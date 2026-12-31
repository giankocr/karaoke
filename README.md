# Karaoke en fila

Tus amigos escanean un QR, buscan una canción o pegan un enlace de YouTube, ponen su nombre y entran a la fila. La pantalla de la TV presenta a cada quien y reproduce las canciones en el orden en que se eligieron.

- **Página:** sitio estático de Next.js, publicado en GitHub Pages.
- **Fila:** función `karaoke` y base de datos en Supabase (`supabase/`).

## Usarla

- En la computadora conectada a la TV: **Organizar una fiesta**, escribe el PIN (o entra con tu correo), elige un código si quieres, y pulsa **Empezar el karaoke**.
- Tus amigos escanean el QR o escriben el código.
- **Copiar enlace de control** te permite saltar o quitar canciones desde tu celular. No lo compartas: quien lo tenga controla la fiesta.

- Quien organiza ve **Subir**, **Bajar** y el estado de cada canción (En fila, Cantada, Saltada, Quitada) en la página de la fila. En la TV se abre con **Administrar fila**.
- Las canciones nunca se borran de la base: solo cambian de estado.

## Configuración en Supabase

El secreto `HOST_PIN` (Edge Functions > Secrets) es el PIN para crear fiestas. Nunca va en este repositorio.

`YOUTUBE_API_KEY` activa la búsqueda por nombre: es una clave gratuita de **YouTube Data API v3**, creada en https://console.cloud.google.com. Sin ella se puede seguir pegando enlaces.

### Login con código al correo

1. Conecta un servicio de correo (SMTP) en **Authentication > Emails > SMTP Settings**. El correo incluido en Supabase solo llega a tu equipo.
2. En **Authentication > Emails > Templates**, usa `{{ .Token }}` en lugar del enlace en **Confirm sign up** y en **Magic link or OTP**.
3. Agrega el secreto `LOGIN_REQUIRED` con valor `1`. Desde ese momento, crear una fiesta pide entrar con correo en lugar del PIN. Los invitados siguen entrando solo con el código. Quita el secreto para volver al PIN.

## Límites

- YouTube permite 100 búsquedas gratis al día. Las repetidas se guardan 7 días y no cuentan; pegar un enlace tampoco.
- Cada fiesta se cierra a las 48 horas. Cada celular puede tener 10 canciones en espera.
- Algunos videos no permiten reproducirse fuera de YouTube; la pantalla los salta sola.

## Probar en tu computadora

Necesita Node 22.18 o superior. No requiere cuenta de Supabase: usa una base local en `.data/`. El PIN local es `local` y el código de acceso siempre es `123456` (no se envía ningún correo).

    npm install
    npm run dev
    npm test

## Publicar cambios

    npm run publicar                                                     # la página
    npx supabase functions deploy karaoke --no-verify-jwt --use-api      # la función
    npx supabase db push                                                 # migraciones nuevas

Los dos últimos necesitan `npx supabase login` y `npx supabase link` una vez.
