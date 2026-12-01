# Colección Postman — Gateway del clúster Súbete

Colección para recorrer **todas las rutas posibles del gateway** (KrakenD) del clúster: las seis APIs del grupo A, B y C, el emisor de tokens y los alias locales del modo `--runtime`.

| Archivo | Qué es |
| --- | --- |
| `trip-forge-gateway.postman_collection.json` | Colección importable en Postman o Newman |
| `trip-forge-gateway-local.postman_environment.json` | Entorno local (`http://127.0.0.1:8080`) con las variables de la demostración |
| `RUTAS.md` | Inventario generado de todas las rutas, métodos y alcances |
| `generar-coleccion.mjs` | Regenera la colección desde los contratos OpenAPI |
| `verificar-coleccion.mjs` | Comprueba que no falte ni sobre ninguna ruta |

La documentación de las APIs de Rutas (CRUD y MID, con el flujo de openrouteservice) está aparte, en [`../docs/rutas/README.md`](../docs/rutas/README.md).

## Cobertura

- **34 rutas prefijadas**: una por operación expuesta de los seis contratos (sin la operación interna), más las dos rutas `/reservas-crud/health` y `/reservas-mid/health` que agrega el generador del gateway.
- **28 alias sin prefijo** (`/rutas`, `/perfiles`, `/reservas`, …) que solo existen con la configuración local del gateway (`configurar-local.js` o `generar-config.js --runtime`).
- **2 rutas propias del gateway**: `POST /token` y `GET /__health`.
- **64 rutas locales únicas**; la colección tiene **67 peticiones principales** (las 64 rutas más 3 comprobaciones negativas) y **2 peticiones opcionales** de la ruta interna: **69 peticiones** en total.

El detalle está en [`RUTAS.md`](RUTAS.md). La colección incluye, además, los siguientes atajos:

| Carpeta | Peticiones |
| --- | ---: |
| `00. Gateway y autenticación` | 2 |
| `01. Rutas CRUD` | 7 |
| `02. Rutas MID` | 3 |
| `03. Perfiles y calificaciones` | 8 |
| `04. Puntaje y calificaciones` | 3 |
| `05. Reservas CRUD` | 9 |
| `06. Reservas MID` | 4 |
| `07. Alias directos (gateway --runtime)` | 28, en subcarpetas por servicio |
| `98. Rutas internas (solo despliegue)` | 2, opcionales |
| `99. Comprobaciones` | 3 |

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
| `perfilId` | `usr-12` | Perfiles y puntaje |
| `rutaId` | `ruta-0001` | Rutas semilla para consultas |
| `rutaIdPropia` | `ruta-0013` | Ruta de `usr-01` para editar/cerrar; si está cerrada, crea una primero |
| `reservaId` | `res-0001` | Reservas; créala antes si no existe |
| `idOperacion` | UUID fijo | Confirmación y cancelación de Reservas |

`{{token}}`, `{{tokenTrazados}}` y los ids capturados viven en variables de colección; el entorno solo aporta los valores de configuración.

## Orden recomendado para la demostración

1. **00. Gateway y autenticación → POST /token**. Sin esto todo lo protegido responde 401.
2. **01. Rutas CRUD → POST /rutas**. Captura `{{rutaId}}` y `{{rutaIdPropia}}`; después funcionan `GET`, `PUT`, `PATCH /cupos` y `DELETE` sobre esa ruta. Si responde 403 `no_autorizado`, revisa la nota de `X-Usuario-Id` en **Solución de problemas**.
3. **02. Rutas MID → GET /rutas/compatibles** y **GET /conductores/{{conductorId}}/panel**. Las fechas se calculan solas en el pre-request de la colección.
4. **03. Perfiles y calificaciones → POST /perfiles**. Captura `{{perfilId}}`; luego consulta, edita, desactiva y lista calificaciones.
5. **05. Reservas CRUD → POST /reservas**. Captura `{{reservaId}}`; luego consulta, cambia estado, confirma y cancela.
6. **06. Reservas MID → POST /reservar-cupo**. Ejercita el flujo de negocio completo de Reservas.
7. **98. Rutas internas (solo despliegue) → POST /interno/trazados**. Es opcional: el compose local omite esa ruta y el cliente `rutas-crud` no está registrado, así que recibirás `404`/`401`. En un despliegue cuyo gateway publique `/interno/`, ejecuta antes su **token de servicio**; el token demo no tiene `rutas:trazados` y recibirá 403.

## Comprobaciones negativas

La carpeta `99. Comprobaciones` no forma parte del inventario de rutas. Sirve para distinguir los errores del gateway de los del servicio:

- Sin `Authorization` en una ruta protegida → **401** del gateway.
- Credenciales inválidas en `/token` → **401 `invalid_client`** del emisor.
- Ruta inexistente → **404 de KrakenD** con el texto plano `404 page not found`. Un 404 con JSON o HTML es del servicio (recurso inexistente o ruta no implementada).

## Probar el trazado de openrouteservice

El MID es quien llama a openrouteservice, en `POST /interno/trazados`. En el compose local el gateway no publica `/interno/` y el CRUD llama al MID directamente; por eso la prueba aislada se hace contra el puerto del MID:

```powershell
# Desde subete-infra. Lee el secreto sin imprimirlo.
$secret = ((Get-Content .env.cluster | Where-Object { $_ -match '^CLUSTER_SECRET=' }) -split '=', 2)[1]
$body = @{
  origen  = @{ type = 'Point'; coordinates = @(-74.0645, 4.6486) }
  destino = @{ type = 'Point'; coordinates = @(-74.0415, 4.7012) }
} | ConvertTo-Json -Depth 5
Invoke-RestMethod -Uri 'http://127.0.0.1:8082/interno/trazados' `
  -Method Post -Headers @{ 'X-Cluster-Secret' = $secret } `
  -ContentType 'application/json' -Body $body
```

Sin `ORS_API_KEY` el MID responde `503 dependencia_no_disponible` con `detalle.servicio = openrouteservice`. Para habilitarlo, agrega la clave en `.env.cluster`, recrea solo el MID y repite:

```powershell
docker compose --env-file .env.cluster -f compose.yaml -f compose.local.yaml up -d --no-deps --force-recreate rutas-mid
```

Con clave, un trayecto válido responde `200` con un `LineString` en coordenadas `[longitud, latitud]`; uno sin ruta responde `422`. El flujo normal de negocio es `POST /rutas` con `generarTrazado: true` y sin `trazado`: el CRUD pide la geometría al MID y la guarda. La ruta interna por el gateway (`/rutas-mid/interno/trazados`) solo existe en despliegues cuyo gateway la publique y exige el alcance `rutas:trazados`; en local está en la carpeta opcional **98** y da `404`.

## Verificación con Newman

La colección también corre sin la interfaz de Postman. Después de configurar `clientSecret` en el entorno:

```powershell
npx newman run trip-forge-gateway.postman_collection.json `
  -e trip-forge-gateway-local.postman_environment.json
```

En la última ejecución contra el compose local completo (2026-12-01) recorrió las **69 peticiones con 0 fallos y 152 aserciones**. La carpeta 98 es opcional y en local responde 401/404 como se documenta; el resto de las rutas llega al servicio a través de KrakenD.

## Regenerar la colección

La colección se genera desde los contratos del repositorio del clúster, no se edita a mano:

```powershell
cd postman
npm install
npm run generar
npm run verificar
```

Por defecto busca `../../Cluster-Subete-viajes-compartidos/contratos`. Para otra ubicación:

```powershell
$env:CONTRATOS_DIR = "C:\ruta\a\contratos"
npm run generar
npm run verificar
```

Si se agrega un contrato o una operación, vuelve a ejecutar `npm run generar` y revisa el diff de `RUTAS.md` y de la colección. `npm run verificar` falla si falta o sobra una ruta.

## Solución de problemas

- **401 en todo**: falta ejecutar `POST /token` o el token venció (5 minutos). Vuelve a pedirlo.
- **403 `no_autorizado` al crear/editar/cerrar una ruta**: el gateway no está reenviando `X-Usuario-Id`. Comprueba que la configuración del gateway incluya esa cabecera en `input_headers` y reinicia `gateway-config`/`gateway`; sin eso KrakenD no la reenvía al CRUD.
- **403 en `POST /rutas-mid/interno/trazados`**: el token demo no tiene `rutas:trazados`; usa el token de servicio de la carpeta 98.
- **404 de KrakenD (`404 page not found`)**: el prefijo o el alias no existe en esa configuración. Revisa si estás usando el gateway base (sin alias) o el local (`--runtime`).
- **404 con JSON/HTML pero la petición aparece como resuelta**: la ruta llegó al servicio; el recurso o la operación no existe en ese backend. No es un problema de la colección.
- **409/422**: conflicto de negocio (ruta llena, cupos insuficientes, trayecto inválido) o datos de ejemplo ya usados. Cambia los ids o vuelve a sembrar.
- **503**: una dependencia del servicio no está disponible (por ejemplo, Reservas MID sin su CRUD o clima). No es un fallo del gateway.

## Notas

- Los alias de **07. Alias directos** solo existen con la configuración local (`--runtime`). En la configuración base del gateway hay que usar la ruta prefijada equivalente; por eso cada alias describe su ruta canónica.
- El gateway inyecta `X-Cluster-Secret` hacia Rutas y `X-Gateway-Secret` hacia Perfiles y Reservas. La colección **no** envía esos secretos: los pone el gateway.
- En Rutas, el gateway deriva `X-Usuario-Id` del `sub` del JWT. La cabecera `X-Usuario-Id` de la colección es solo una ayuda para pruebas directas; si el token es de otro usuario, el gateway manda el valor del token.
- Los tokens duran 5 minutos. Si empiezas a recibir 401, vuelve a ejecutar `POST /token`.
- Al ejecutar `POST /rutas`, `POST /perfiles` o `POST /reservas` se crean datos reales en las bases locales. Usa `SEED_FORCE=1` o limpia los volúmenes si necesitas reiniciar la demostración.
