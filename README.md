# Truco Uruguayo

Mesa virtual para jugar al truco uruguayo online con amigos, de 2, 4 o 6 jugadores (mano a mano, 2 contra 2, 3 contra 3).
Los jugadores cantan y responden como en una mesa de verdad; la mesa lleva las bazas, define cada mano y anota los puntos.

## Cómo levantarlo

Necesitás Node 18 o más nuevo.

```bash
npm install
npm start
```

Abrí `http://localhost:3000`, creá una sala y tocá **Invitar** para copiar el enlace.
En la misma red wifi, el enlace usa la IP de tu compu (la consola también la muestra al arrancar).

## Demo local de 6 jugadores

Con el servidor andando (`npm start`), abrí `http://localhost:3000/demo.html`: se abren 6 jugadores
reales, cada uno en su pantalla, y juegan solos tocando la interfaz (reparten, cantan, responden,
se hacen señas y anotan). Se puede pausar, cambiar la velocidad, ampliar la pantalla de un jugador
tocando su nombre o tomar el control de cualquiera. La demo no se incluye en la imagen de producción.

## Producción

En línea en **https://truco.mperezfrontan.com** (matiserver, `186.52.253.133`, SSH por el puerto 6000).
En el servidor no va nada de código: solo `~/truco/docker-compose.yml` y `~/truco/.env`.

```
Cloudflare (HTTPS) → túnel cloudflared → Caddy :80 → contenedor "truco" :3000 (red docker "web")
```

**Desplegar una versión nueva** (desde esta compu):

```bash
scripts/deploy.sh
```

Construye la imagen para `linux/amd64`, la carga en el servidor por SSH, sube `docker-compose.yml`,
reinicia el contenedor y espera el chequeo de salud. El `.env` del servidor no se pisa (se crea solo la primera vez).
Destino por defecto: `mati@186.52.253.133` (puerto SSH 6000) con `~/.ssh/ubuntu-server.pem`; se cambia con `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_KEY`, `DEPLOY_DIR`.

Ojo: reiniciar el contenedor borra las salas abiertas.

**Caddy** (`~/caddy/Caddyfile` del servidor) tiene este bloque:

```
http://truco.mperezfrontan.com {
	import common
	reverse_proxy truco:3000
}
```

Como el Caddyfile tiene `admin off`, `caddy reload` no funciona: para aplicar cambios hay que
`docker compose -f ~/caddy/docker-compose.yml restart caddy` (corta todos los sitios un segundo).

**Variables del `.env`**

| Variable | Para qué | Por defecto |
|---|---|---|
| `TRUCO_IMAGE` | Imagen a usar | `truco-uyu:latest` |
| `MAX_ROOMS` | Salas abiertas a la vez | `500` |

**Alternativa con GitHub.** Si subís el repo, [.github/workflows/docker.yml](.github/workflows/docker.yml) publica la
imagen en `ghcr.io/<usuario>/<repo>:latest` en cada push a `main`. Poniendo esa imagen en `TRUCO_IMAGE`, el servidor
se actualiza con `docker compose pull && docker compose up -d` sin construir nada en tu compu.

**Caché.** Cloudflare guarda JS y CSS por horas; el servidor sirve el HTML con `?v=<hash>` en esos archivos,
así cada deploy usa URLs nuevas y nadie se queda con la versión vieja.

## Qué tiene

- Salas con código de 4 letras; el que crea la sala elige 2, 4 o 6 jugadores.
- Cada uno ve la mesa desde su lugar; los compañeros quedan enfrentados / alternados.
- **Repartir** (con la mesa completa): mezcla, da 3 cartas empezando por la mano y da vuelta la muestra. El mazo pasa a la derecha solo.
- Arrastrar cartas a la mesa, jugar tapada, dar vuelta, mostrar la mano, irse al mazo.
- Botones de cantos (envido, flor, truco) que aparecen como globos sobre tu lugar; «Quiero / No quiero» solo aparecen cuando hay algo para responder.
- Señas que solo ve tu equipo.
- Tanteador con fósforos (malas y buenas), a 30 o a 40. Al terminar cada mano se anotan solos el envido, la flor y el truco, con el detalle en el chat; los botones + y − sirven para corregir.
- En 3 contra 3, rondas pico (mano a mano) intercaladas con las redondas mientras nadie está en las buenas: las parejas enfrentadas juegan de a una, los que esperan no ven sus cartas y en los dos primeros mano a mano las muestras van tapadas.
- Las reglas de las cartas (muestras, jerarquía, envido, flor y pardas) están en `public/rules.js`, compartido por el servidor y el navegador.
- Chat, registro de la partida y los cursores de los demás sobre la mesa.
- Ayuda con la jerarquía según la muestra y el cálculo de tu envido o flor.
- Si se te corta la conexión o recargás la página, volvés a tu lugar con tus cartas.

Las salas viven en memoria: si se reinicia el servidor, se pierden.
