# Colecciones Postman — Clúster Súbete

Tres colecciones complementarias:

1. **Gateway completo**: todas las rutas posibles de KrakenD, las seis APIs, el emisor de tokens y los alias locales.
2. **Rutas directas**: solo `rutas-crud` y `rutas-mid`, llamados directo en `8081`/`8082`, para depurar los servicios sin gateway (incluye openrouteservice).
3. **Rutas en AWS**: las mismas APIs de Rutas contra las tareas de ECS, sin gateway y con el secreto compartido del despliegue.

| Archivo | Qué es |
| --- | --- |
| `trip-forge-gateway.postman_collection.json` | Colección del gateway completo |
| `trip-forge-gateway-local.postman_environment.json` | Entorno del gateway local (`http://127.0.0.1:8080`) |
| `trip-forge-rutas.postman_collection.json` | Colección directa de Rutas: CRUD + MID |
| `trip-forge-rutas-local.postman_environment.json` | Entorno de Rutas directas (`crudUrl`, `midUrl`, secreto) |
| `trip-forge-rutas-aws.postman_collection.json` | Colección directa de Rutas en AWS ECS: CRUD + MID |
| `RUTAS.md` | Inventario generado de todas las rutas del gateway |
| `generar-coleccion.mjs` / `verificar-coleccion.mjs` | Generan y validan la colección del gateway |
| `generar-coleccion-rutas.mjs` / `verificar-coleccion-rutas.mjs` | Generan y validan la colección directa de Rutas |

La documentación de las APIs de Rutas (CRUD y MID, con el flujo de openrouteservice) está aparte, en [`../docs/rutas/README.md`](../docs/rutas/README.md).

## Cobertura

- **34 rutas prefijadas**: una por operación expuesta de los seis contratos (sin la operación interna), más las dos rutas `/reservas-crud/health` y `/reservas-mid/health` que agrega el generador del gateway.
- **28 alias sin prefijo** (`/rutas`, `/perfiles`, `/reservas`, …) que solo existen con la configuración local del gateway (`configurar-local.js` o `generar-config.js --runtime`).
- **2 rutas propias del gateway**: `POST /token` y `GET /__health`.
- **64 rutas locales únicas** (más la interna opcional); la colección tiene **69 peticiones principales** (las 64 rutas, las 2 variantes de creación de `POST /rutas` y 3 comprobaciones negativas) y **2 peticiones opcionales** de la ruta interna: **71 peticiones** en total.

El detalle está en [`RUTAS.md`](RUTAS.md). La colección incluye, además, los siguientes atajos:

| Carpeta | Peticiones |
| --- | ---: |
| `00. Gateway y autenticación` | 2 |
| `01. Rutas CRUD` | 8 |
| `02. Rutas MID` | 3 |
| `03. Perfiles y calificaciones` | 8 |
| `04. Puntaje y calificaciones` | 3 |
| `05. Reservas CRUD` | 9 |
| `06. Reservas MID` | 4 |
| `07. Alias directos (gateway --runtime)` | 29, en subcarpetas por servicio |
| `98. Trazados con token de servicio` | 2, opcionales |
| `99. Comprobaciones` | 3 |

## Publicar una ruta: dos modos

El contrato de `rutas-crud` permite publicar de dos formas y las tres colecciones las incluyen:

| Modo | Cuerpo | Qué hace el CRUD | Requisitos |
| --- | --- | --- | --- |
| Trazado propio | `trazado` con un `LineString`; `generarTrazado` omitido o `false` | Guarda la geometría tal cual | `rutas:escribir`; no usa openrouteservice |
| Trazado automático | sin `trazado`; `generarTrazado: true` | Pide un token de servicio y llama al MID; el MID genera la geometría | `ORS_API_KEY` en el MID y cliente `rutas-crud` con `rutas:trazados` |

```mermaid
sequenceDiagram
  participant C as Cliente
  participant G as KrakenD
  participant CRUD as rutas-crud
  participant E as Emisor
  participant MID as rutas-mid
  participant ORS as openrouteservice

  Note over C,CRUD: Modo 1: el cliente envía el trazado
  C->>G: POST /rutas-crud/rutas con trazado
  G->>CRUD: Reenvía + X-Gateway-Secret + X-Usuario-Id
  CRUD-->>C: 201 con la ruta guardada

  Note over C,ORS: Modo 2: el CRUD genera el trazado
  C->>G: POST /rutas-crud/rutas con generarTrazado: true
  G->>CRUD: Reenvía sin trazado
  CRUD->>E: POST /token (rutas-crud, rutas:trazados)
  E-->>CRUD: access_token
  CRUD->>G: POST /rutas-mid/interno/trazados
  G->>MID: Reenvía con el token de servicio
  MID->>ORS: Directions
  ORS-->>MID: LineString
  MID-->>CRUD: LineString
  CRUD-->>C: 201 con la ruta y el trazado
```

En el compose local, `rutas-crud` recibe `GATEWAY_URL`, `MID_CLIENT_ID=rutas-crud` y `MID_CLIENT_SECRET=RUTAS_CRUD_SECRET`; con `MID_URL` (desarrollo aislado) llama al MID directo con `X-Gateway-Secret`. La ruta interna debe estar publicada en el gateway para que funcione el segundo modo.

## Importar y ejecutar

1. En Postman: **File → Import** y selecciona los dos archivos `.json`.
2. Selecciona el entorno **Súbete — Gateway local**.
3. Abre **00. Gateway y autenticación → POST /token — Obtener JWT (cliente demo)**.
4. Cambia `clientSecret` por el valor de `DEMO_SECRET` de tu `.env.cluster` (o por el secreto del cliente que uses). No se versiona ningún secreto real.
5. Ejecuta ese `POST /token`. El script guarda el JWT en `{{token}}`; las demás peticiones lo usan como `Authorization: Bearer {{token}}`.
6. Recorre las carpetas de servicios. Las peticiones de creación capturan los ids para las siguientes:
   - `POST /rutas-crud/rutas` → `{{rutaId}}` y `{{rutaIdPropia}}`.
   - `POST /perfiles-y-calificaciones/perfiles` → `{{perfilId}}`.
   - `POST /reservas-crud/reservas` y `POST /reservas-mid/reservas/reservar-cupo` → `{{reservaId}}` e `{{idOperacion}}`.

Para el gateway desplegado en Azure, cambia `gatewayUrl` en el entorno por su URL HTTPS. No cambies las rutas: los prefijos son los mismos.

## Colección de Rutas (directa)

Sirve para probar **solo** `rutas-crud` y `rutas-mid` sin pasar por KrakenD. Usa `X-Gateway-Secret`, no JWT.

1. Importa `trip-forge-rutas.postman_collection.json` y `trip-forge-rutas-local.postman_environment.json`.
2. Selecciona el entorno **Súbete — Rutas directas**.
3. Cambia `clusterSecret` por el valor de `CLUSTER_SECRET` de tu `.env.cluster`.
4. Ejecuta las carpetas en orden: salud, CRUD, MID.

Incluye **14 peticiones**:

- `00. Salud`: `GET /health` del CRUD y del MID.
- `01. CRUD directo`: listar, publicar con trazado manual, publicar con `generarTrazado: true`, detalle, editar, ajustar cupos y cerrar. Las dos publicaciones capturan `{{rutaId}}` y `{{rutaIdPropia}}`.
- `02. MID directo`: `POST /interno/trazados`, búsqueda de rutas compatibles y panel del conductor.
- `99. Comprobaciones`: dos `401` sin `X-Gateway-Secret`.

`crudUrl` y `midUrl` apuntan a `http://127.0.0.1:8081` y `http://127.0.0.1:8082`. La publicación con `generarTrazado: true` necesita `ORS_API_KEY` en el MID; sin clave responde `503` y es el resultado esperado. Si el CRUD corre en el clúster, la generación automática requiere además `GATEWAY_URL` y las credenciales `MID_CLIENT_ID`/`MID_CLIENT_SECRET`; con `MID_URL` llama al MID directo con `X-Gateway-Secret`.

## Colección de Rutas en AWS (ECS)

Pruebas directas de `rutas-crud` y `rutas-mid` contra las tareas de ECS, sin gateway ni JWT en la colección. Usa `X-Gateway-Secret`.

1. Importa `trip-forge-rutas-aws.postman_collection.json`.
2. Crea un entorno privado con `awsCrudUrl` y `awsMidUrl` (URLs HTTPS de ECS, sin barra final) y `awsClusterSecret` con el valor de `CLUSTER_SECRET` del despliegue.
3. Selecciona ese entorno y ejecuta las carpetas en orden: `00. Salud` → `01. Rutas CRUD` → `02. Rutas MID` → `99. Comprobaciones`.

Incluye **16 peticiones**:

- `00. Salud`: health del CRUD y del MID (públicas).
- `01. Rutas CRUD`: listar, publicar con trazado manual, publicar con `generarTrazado: true`, detalle, editar, ajustar cupos y cerrar. `POST /rutas` guarda `rutaId`, `rutaIdPropia` y `rutaIdCupos`; el resto del flujo los usa.
- `02. Rutas MID`: rutas compatibles, panel del conductor y `POST /interno/trazados`.
- `99. Comprobaciones`: cuatro `401` sin `X-Gateway-Secret` (listado, compatibles, creación y panel).

`conductorId` y `usuarioId` vienen en `usr-01`; cámbialos si el despliegue usa otros. La publicación automática necesita `ORS_API_KEY` en el MID y que el CRUD del despliegue tenga `GATEWAY_URL` con el cliente `rutas-crud` (`MID_CLIENT_SECRET=RUTAS_CRUD_SECRET`) o, si usa `MID_URL`, el `X-Gateway-Secret` directo. El panel depende del servicio de reputación. Las fechas se calculan en el pre-request de la colección.

## Variables del entorno

| Variable | Valor por defecto | Para qué |
| --- | --- | --- |
| `gatewayUrl` | `http://127.0.0.1:8080` | Host del gateway |
| `clientId` | `usr-01` | Cliente demo registrado en `CLIENTES_JSON` |
| `clientSecret` | `CAMBIAR_POR_DEMO_SECRET` | Secreto del cliente demo (`DEMO_SECRET`) |
| `rutasCrudClientId` | `rutas-crud` | Cliente de servicio para `rutas:trazados` |
| `rutasCrudClientSecret` | `CAMBIAR_POR_RUTAS_CRUD_SECRET` | Secreto de `rutas-crud` (`RUTAS_CRUD_SECRET`) |
| `usuarioId` | `usr-01` | `sub` del JWT y `X-Usuario-Id` de Rutas |
| `conductorId` | `usr-12` | Panel del conductor y calificaciones |

`{{token}}`, `{{tokenTrazados}}` y los ids (`perfilId`, `rutaId`, `rutaIdPropia`, `reservaId`, `idOperacion`) viven en **variables de colección**. Tienen valores iniciales de la semilla y las peticiones de creación los actualizan; el entorno solo aporta la configuración y las credenciales.

La colección directa de Rutas usa su propio entorno: `crudUrl`, `midUrl`, `clusterSecret`, `usuarioId` y `conductorId`. Sus ids (`rutaId`, `rutaIdPropia`, `rutaIdCupos`) también son variables de colección y se actualizan al crear rutas.

Para la publicación automática en el compose, `rutas-crud` toma del `.env.cluster`: `GATEWAY_URL`, `MID_CLIENT_ID=rutas-crud` y `MID_CLIENT_SECRET=RUTAS_CRUD_SECRET`. El mismo `RUTAS_CRUD_SECRET` es el secreto del cliente en el emisor y el valor de `rutasCrudClientSecret` para la carpeta **98**. Sin `ORS_API_KEY` en el MID, la variante automática responde `503`.

## Orden recomendado para la demostración

1. **00. Gateway y autenticación → POST /token**. Sin esto todo lo protegido responde 401.
2. **01. Rutas CRUD → POST /rutas-crud/rutas — Publica una ruta con trazado manual**. Captura `{{rutaId}}` y `{{rutaIdPropia}}`; después funcionan `GET`, `PUT`, `PATCH /cupos` y `DELETE` sobre esa ruta. Si responde 403 `no_autorizado`, revisa la nota de `X-Usuario-Id` en **Solución de problemas**. La petición **Publica una ruta con trazado automático** es la otra variante: úsala para probar `generarTrazado: true` y vuelve a la manual si el MID responde `503`.
3. **02. Rutas MID → GET /rutas/compatibles** y **GET /conductores/{{conductorId}}/panel**. Las fechas se calculan solas en el pre-request de la colección.
4. **03. Perfiles y calificaciones → POST /perfiles**. Captura `{{perfilId}}`; luego consulta, edita, desactiva y lista calificaciones.
5. **05. Reservas CRUD → POST /reservas**. Captura `{{reservaId}}`; luego consulta, cambia estado, confirma y cancela.
6. **06. Reservas MID → POST /reservar-cupo**. Ejercita el flujo de negocio completo de Reservas.
7. **98. Trazados con token de servicio** es opcional: el CRUD ya obtiene su propio token cuando publica con `generarTrazado: true`. Úsala para probar `POST /rutas-mid/interno/trazados` por separado: define `rutasCrudClientSecret` con `RUTAS_CRUD_SECRET`, ejecuta **POST /token — Token de servicio (rutas:trazados)** y luego la ruta interna.

## Comprobaciones negativas

La carpeta `99. Comprobaciones` no forma parte del inventario de rutas. Sirve para distinguir los errores del gateway de los del servicio:

- Sin `Authorization` en una ruta protegida → **401** del gateway.
- Credenciales inválidas en `/token` → **401 `invalid_client`** del emisor.
- Ruta inexistente → **404 de KrakenD** con el texto plano `404 page not found`. Un 404 con JSON o HTML es del servicio (recurso inexistente o ruta no implementada).

## Probar el trazado de openrouteservice

El MID es quien llama a openrouteservice, en `POST /interno/trazados`. El flujo del CRUD pasa por KrakenD. Para una prueba aislada del MID puedes llamar al puerto local del servicio:

```powershell
# Desde subete-infra. Lee el secreto sin imprimirlo.
$secret = ((Get-Content .env.cluster | Where-Object { $_ -match '^CLUSTER_SECRET=' }) -split '=', 2)[1]
$body = @{
  origen  = @{ type = 'Point'; coordinates = @(-74.0645, 4.6486) }
  destino = @{ type = 'Point'; coordinates = @(-74.0415, 4.7012) }
} | ConvertTo-Json -Depth 5
Invoke-RestMethod -Uri 'http://127.0.0.1:8082/interno/trazados' `
  -Method Post -Headers @{ 'X-Gateway-Secret' = $secret } `
  -ContentType 'application/json' -Body $body
```

Sin `ORS_API_KEY` el MID responde `503 dependencia_no_disponible` con `detalle.servicio = openrouteservice`. Para habilitarlo, agrega la clave en `.env.cluster`, recrea solo el MID y repite:

```powershell
docker compose --env-file .env.cluster -f compose.yaml -f compose.local.yaml up -d --no-deps --force-recreate rutas-mid
```

Con clave, un trayecto válido responde `200` con un `LineString` en coordenadas `[longitud, latitud]`; uno sin ruta responde `422`. El flujo normal de negocio es `POST /rutas` con `generarTrazado: true` y sin `trazado`: el CRUD pide la geometría al MID y la guarda. La variante con `trazado` manual no pasa por el MID ni necesita `ORS_API_KEY`.

En el compose local, `configurar-local.js` publica `POST /rutas-mid/interno/trazados` y el emisor registra al cliente `rutas-crud` con `RUTAS_CRUD_SECRET`, así que la publicación automática funciona en cuanto haya `ORS_API_KEY`. La configuración de despliegue con `--runtime` omite las rutas `/interno/`: si el CRUD del clúster usa `GATEWAY_URL`, el gateway debe publicar esa ruta o la variante automática responde `503`.

## Verificación de la cobertura

Los verificadores comparan las colecciones con los contratos, sin levantar el clúster:

```powershell
npm run verificar        # gateway: 64 rutas locales y las 2 variantes de POST /rutas
npm run verificar:rutas  # directa: 11 rutas del CRUD y del MID, 12 peticiones con las 2 variantes
```

`verificar` informa **64 rutas locales únicas**, **66 peticiones locales cubiertas** (las 64 rutas más las 2 variantes) y la ruta interna de la carpeta 98. `verificar:rutas` informa **11 rutas** y **12 peticiones** sin contar las comprobaciones negativas. Si falta una variante de creación, el verificador del gateway falla.

Para ejecutar las colecciones completas con Newman, después de configurar los secretos en sus entornos:

```powershell
# Gateway completo
npx newman run trip-forge-gateway.postman_collection.json `
  -e trip-forge-gateway-local.postman_environment.json

# Rutas directas (CRUD + MID)
npx newman run trip-forge-rutas.postman_collection.json `
  -e trip-forge-rutas-local.postman_environment.json
```

La colección del gateway tiene **71 peticiones** (69 principales y 2 opcionales). La variante automática devuelve `503` mientras `ORS_API_KEY` esté vacía, como se documenta.

## Regenerar las colecciones

Se generan desde los contratos del repositorio del clúster, no se editan a mano:

```powershell
cd postman
npm install
npm run generar; npm run verificar          # gateway completo
npm run generar:rutas; npm run verificar:rutas  # Rutas directas
```

Por defecto buscan `../../Cluster-Subete-viajes-compartidos/contratos`. Para otra ubicación:

```powershell
$env:CONTRATOS_DIR = "C:\ruta\a\contratos"
npm run generar
npm run verificar
npm run generar:rutas
npm run verificar:rutas
```

Si se agrega un contrato o una operación, vuelve a ejecutar los generadores y revisa el diff de `RUTAS.md` y de las colecciones. Los verificadores fallan si falta o sobra una ruta.

## Solución de problemas

- **401 en la colección de Rutas directas**: falta cambiar `clusterSecret` o no coincide con `GATEWAY_SECRET` (`CLUSTER_SECRET` en el compose).
- **403 en `POST/PUT/DELETE /rutas` directo**: `X-Usuario-Id` debe ser el `conductorId` de la ruta. La ruta semilla `ruta-0013` está cerrada; crea una nueva antes de editar/cerrar.
- **401 en todo el gateway**: falta ejecutar `POST /token` o el token venció (5 minutos). Vuelve a pedirlo.
- **403 `no_autorizado` al crear/editar/cerrar una ruta**: el gateway no está reenviando `X-Usuario-Id`. Comprueba que la configuración del gateway incluya esa cabecera en `input_headers` y reinicia `gateway-config`/`gateway`; sin eso KrakenD no la reenvía al CRUD.
- **403 en `POST /rutas-mid/interno/trazados`**: si el gateway exige el alcance `rutas:trazados`, el token demo no lo tiene. En el flujo normal el CRUD usa su propio token; si pruebas la carpeta 98 a mano, usa el token de servicio y confirma que `RUTAS_CRUD_SECRET` coincide con el registrado en el emisor.
- **400 al publicar una ruta**: el contrato admite una sola modalidad. Envía `trazado` con `generarTrazado` omitido o `false`, o envía `generarTrazado: true` sin `trazado`; no mandes ambos ni ninguno.
- **404 de KrakenD (`404 page not found`)**: el prefijo o el alias no existe en esa configuración. Revisa si estás usando el gateway base (sin alias) o el local (`--runtime`). Si `rutas-crud` usa `GATEWAY_URL`, confirma que el gateway publique `/rutas-mid/interno/trazados`.
- **404 con JSON/HTML pero la petición aparece como resuelta**: la ruta llegó al servicio; el recurso o la operación no existe en ese backend. No es un problema de la colección.
- **409/422**: conflicto de negocio (ruta llena, cupos insuficientes) o un trayecto sin camino vial. Cambia los ids o los puntos y vuelve a intentar.
- **503 en la publicación automática**: falta `ORS_API_KEY` en el MID, el CRUD no pudo obtener el token de servicio (`GATEWAY_URL`, `MID_CLIENT_ID`, `MID_CLIENT_SECRET=RUTAS_CRUD_SECRET`) o el gateway no publica la ruta interna. La variante con `trazado` manual sigue funcionando.
- **503 en otras rutas**: una dependencia del servicio no está disponible (por ejemplo, Reservas MID sin su CRUD o clima). No es un fallo del gateway.

## Notas

- `POST /rutas` aparece dos veces en la colección del gateway (prefijada y alias) y en las colecciones directas para documentar las dos formas de publicar. No son rutas duplicadas: la ruta del gateway es la misma y cambia el cuerpo.
- Los alias de **07. Alias directos** solo existen con la configuración local (`--runtime`). En la configuración base del gateway hay que usar la ruta prefijada equivalente; por eso cada alias describe su ruta canónica.
- El gateway inyecta `X-Gateway-Secret` hacia Rutas, Perfiles y Reservas. La colección **no** envía esos secretos: los pone el gateway.
- En Rutas, el gateway deriva `X-Usuario-Id` del `sub` del JWT. La cabecera `X-Usuario-Id` de la colección es solo una ayuda para pruebas directas; si el token es de otro usuario, el gateway manda el valor del token.
- Los tokens duran 5 minutos. Si empiezas a recibir 401, vuelve a ejecutar `POST /token`.
- Al ejecutar `POST /rutas`, `POST /perfiles` o `POST /reservas` se crean datos reales en las bases locales. Usa `SEED_FORCE=1` o limpia los volúmenes si necesitas reiniciar la demostración.
