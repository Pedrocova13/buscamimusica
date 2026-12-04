# Sintonía

Publicada en <https://buscamimusica.pages.dev/> (Cloudflare Pages). En tu app de Spotify, añade esa dirección exacta en **Redirect URIs**.

Elige tus listas de Spotify, recibe canciones parecidas (solo grabaciones originales: sin remixes, directos, sped up, karaoke, covers…) y guárdalas en una playlist nueva de tu cuenta.

## Cómo funciona

1. **Tus listas:** lee tus playlists (propias o colaborativas) y tus me gusta desde Spotify.
2. **Ajustes:** cuántas canciones, máximo por artista, más conocidas o más por descubrir, y qué tipos de versión dejar fuera.
3. **Canciones:** busca tus artistas en Deezer, saca sus artistas relacionados, puntúa a los que se repiten entre varias semillas y elige sus canciones más escuchadas que pasen el filtro. Puedes escuchar 30 s de cada una, quitar las que no quieras o pedir otra tanda.
4. **Spotify:** busca cada canción en Spotify, comprueba que sea la versión original y crea una playlist privada.

Las recomendaciones salen de Deezer porque Spotify cerró sus endpoints de recomendaciones y artistas relacionados para apps nuevas (noviembre de 2024).

## Modo offline

Sintonía se puede instalar como app (PWA) y abre sin internet. Guarda en el navegador tu última búsqueda: sin conexión puedes revisarla, quitar canciones y pedir otra tanda. Lo que necesita internet (leer listas, buscar, escuchar avances y crear la playlist) se desactiva y vuelve solo al recuperar la conexión. Al pulsar "Salir" se borra la sesión guardada.

## Cuentas

Opcionales. Con una cuenta (usuario y contraseña) Sintonía guarda tu Client ID y el acceso a Spotify, así entras desde otro dispositivo sin repetir los pasos.

- Servidor: Cloudflare Pages Functions (`functions/api/[[path]].js`) con una base D1 llamada `sintonia` (`migrations/`).
- Contraseñas con PBKDF2 (100 000 iteraciones, sal propia). El acceso a Spotify se guarda cifrado con AES-GCM; la llave es el secreto `ENC_KEY` del proyecto de Pages.
- Sesión en una cookie `HttpOnly`, `Secure`, `SameSite=Lax` de 90 días. Tras 10 contraseñas fallidas, el usuario queda bloqueado 15 minutos.
- No hay recuperación de contraseña (no se pide email).
- Si Spotify renueva el acceso, la app lo vuelve a guardar en la cuenta; si renovar falla en un dispositivo, prueba con el último guardado.

Configurar desde cero:

```powershell
npx wrangler d1 create sintonia   # copia el database_id a wrangler.toml
npx wrangler d1 migrations apply sintonia --remote
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" | npx wrangler pages secret put ENC_KEY --project-name buscamimusica
```

En local: crea `.dev.vars` con `ENC_KEY=<32 bytes en base64>`, ejecuta `npx wrangler d1 migrations apply sintonia --local`, `npm run build` y `npx wrangler pages dev`. `npm start` sirve la app sin cuentas.

## Requisitos de Spotify (desde febrero de 2026)

- Cada persona registra su propia app gratis en <https://developer.spotify.com/dashboard> y pega su **Client ID** en Sintonía. La propia app explica los pasos.
- El dueño de cada app de desarrollador necesita **Spotify Premium**.
- Cada app de desarrollador admite como mucho 5 usuarios, por eso cada persona usa la suya.
- En **Redirect URIs** hay que poner exactamente la dirección donde se abre Sintonía (la app la muestra con un botón para copiarla). En local es `http://127.0.0.1:5173/`; Spotify no acepta `localhost`.

## Usar en local

```powershell
npm start
```

Abre <http://127.0.0.1:5173/>. No hay dependencias que instalar (solo Node 18 o superior).

## Publicar

```powershell
npm run deploy
```

Copia los archivos públicos a `dist/` y los sube al proyecto `buscamimusica` de Cloudflare Pages (pide `npx wrangler login` la primera vez).

Además, cada push a `main` se publica solo con GitHub Actions (`.github/workflows/deploy.yml`): pasa los tests, construye `dist/` y despliega. Necesita el secreto `CLOUDFLARE_API_TOKEN` (permiso *Account › Cloudflare Pages › Edit*) y la variable `CLOUDFLARE_ACCOUNT_ID` en el repositorio.

## Tests

```powershell
npm test
```

Cubren el filtro de versiones, la normalización de títulos y el ranking.

## Estructura

| Archivo | Qué hace |
|---|---|
| `src/filters.js` | Detecta remixes, directos, acústicas, sped up, covers, demos, ediciones y remasters |
| `src/rank.js` | Puntúa artistas parecidos y reparte canciones por rondas |
| `src/deezer.js` | Llamadas JSONP a Deezer con límite de ritmo (40 cada 5 s) |
| `src/engine.js` | Une todo: semillas, artistas relacionados, canciones, filtro |
| `src/spotify.js` | OAuth PKCE, lectura de listas, búsqueda y creación de playlist |
| `src/session.js` | Guarda y recupera la última sesión para usarla sin conexión |
| `src/account.js` | Cuenta de Sintonía: entrar, crear cuenta y guardar Spotify |
| `functions/api/[[path]].js` | API de cuentas (Cloudflare Pages Functions + D1) |
| `lib/crypto.js` | Contraseñas, tokens de sesión y cifrado |
| `sw.js` | Service worker: guarda la app y las portadas para abrir sin internet |
| `src/app.js` | Interfaz |
