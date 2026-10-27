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

## Publicarlo en internet

Funciona en cualquier servicio que corra Node con WebSockets. El puerto se toma de la variable `PORT`
y hay un chequeo de salud en `/health`.

**Render (gratis, lo más simple)**
1. Subí esta carpeta a un repositorio de GitHub.
2. En render.com: *New → Blueprint*, elegí el repo (usa `render.yaml`). O *New → Web Service* con
   build `npm ci --omit=dev` y start `npm start`.
3. Pasá a tus amigos el enlace `https://<tu-app>.onrender.com`.

En el plan gratis el servidor se duerme tras 15 minutos sin visitas (la primera carga tarda ~1 minuto)
y al dormirse o redesplegar se borran las salas. Para una noche de truco alcanza.

**Railway / Fly.io / un VPS**: hay un `Dockerfile` listo (`docker build -t truco . && docker run -p 3000:3000 truco`).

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
