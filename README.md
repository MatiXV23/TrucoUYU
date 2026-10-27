# Truco Uruguayo

Mesa virtual para jugar al truco uruguayo online con amigos, de 2, 4 o 6 jugadores (mano a mano, 2 contra 2, 3 contra 3).
Como una mesa de verdad: la página no impone reglas, los jugadores cantan y anotan.

## Cómo levantarlo

Necesitás Node 18 o más nuevo.

```bash
npm install
npm start
```

Abrí `http://localhost:3000`, creá una sala y tocá **Invitar** para copiar el enlace.
En la misma red wifi, el enlace usa la IP de tu compu (la consola también la muestra al arrancar).

## Producción (Docker Compose)

En el servidor no va nada de código: solo `docker-compose.yml` y un `.env`.

**Cómo llega la imagen.** Cada push a `main` dispara GitHub Actions
([.github/workflows/docker.yml](.github/workflows/docker.yml)), que construye la imagen para amd64 y arm64
y la publica en `ghcr.io/<tu-usuario>/<tu-repo>:latest`. Los tags `v1.2.3` también publican `:1.2.3`.

**Primera vez en el servidor**
1. Copiá `docker-compose.yml` y `.env.example` a una carpeta del servidor.
2. Renombrá `.env.example` a `.env` y poné tu imagen en `TRUCO_IMAGE` (todo en minúsculas).
3. Si el repo es privado, la imagen también lo es: o la hacés pública en GitHub
   (*Packages → truco-uyu → Package settings → Change visibility*), o te logueás una vez en el servidor con
   `docker login ghcr.io -u <tu-usuario>` usando un token con permiso `read:packages`.
4. Levantalo:

   ```bash
   docker compose up -d
   ```

Tus amigos entran en `http://<IP-del-servidor>:3000` (abrí ese puerto en el firewall).

**Actualizar** después de un push (esperá a que termine la Action):

```bash
docker compose pull && docker compose up -d
```

Ojo: actualizar reinicia el servidor y se borran las salas abiertas.

**Variables del `.env`**

| Variable | Para qué | Por defecto |
|---|---|---|
| `TRUCO_IMAGE` | Imagen a usar | (obligatoria) |
| `TRUCO_PORT` | Puerto público | `3000` |
| `TRUCO_BIND` | `0.0.0.0` abierto; `127.0.0.1` si hay un proxy con HTTPS adelante | `0.0.0.0` |
| `MAX_ROOMS` | Salas abiertas a la vez | `500` |

**Con dominio y HTTPS (opcional).** Poné `TRUCO_BIND=127.0.0.1` y un proxy como Caddy adelante
(`reverse_proxy 127.0.0.1:3000`); los WebSockets pasan sin configuración extra.

## Qué tiene

- Salas con código de 4 letras; el que crea la sala elige 2, 4 o 6 jugadores.
- Cada uno ve la mesa desde su lugar; los compañeros quedan enfrentados / alternados.
- **Repartir**: mezcla, da 3 cartas empezando por la mano y da vuelta la muestra. El mazo pasa a la derecha solo.
- Arrastrar cartas a la mesa, jugar tapada, dar vuelta, mostrar la mano, irse al mazo.
- Botones de cantos (envido, flor, truco y respuestas) que aparecen como globos sobre tu lugar.
- Señas que solo ve tu equipo.
- Tanteador con fósforos (malas y buenas), a 30 o a 40.
- Chat, registro de la partida y los cursores de los demás sobre la mesa.
- Ayuda con la jerarquía según la muestra y el cálculo de tu envido o flor.
- Si se te corta la conexión o recargás la página, volvés a tu lugar con tus cartas.

Las salas viven en memoria: si se reinicia el servidor, se pierden.
