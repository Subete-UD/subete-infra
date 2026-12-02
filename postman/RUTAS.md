# Rutas del gateway

Generado desde `../../Cluster-Subete-viajes-compartidos/contratos` con las reglas de `configurar-local.js` (rutas prefijadas y alias). La operación interna se lista aparte: la configuración local la publica y `generar-config.js --runtime` la omite.

- **34** rutas prefijadas (incluye las dos rutas de salud de Reservas que agrega el generador; la operación de trazados se cuenta aparte en la carpeta 98).
- **28** alias sin prefijo del modo local.
- **2** rutas propias del gateway: `POST /token` y `GET /__health`.
- **64 rutas locales principales** en total (sin la interna).
- **1** ruta interna (`/interno/`), publicada por la configuración local y omitida por `generar-config.js --runtime`.

La colección repite `POST /rutas-crud/rutas` y `POST /rutas` (alias) para documentar las dos formas de publicar: con `trazado` manual o con `generarTrazado: true` para que lo genere el CRUD. El inventario cuenta rutas únicas, no peticiones.

## Rutas prefijadas

| Método | Ruta | Alcance |
| --- | --- | --- |
| `GET` | `/rutas-crud/health` | pública |
| `GET` | `/rutas-crud/rutas` | `rutas:leer` |
| `POST` | `/rutas-crud/rutas` | `rutas:escribir` |
| `GET` | `/rutas-crud/rutas/{id}` | `rutas:leer` |
| `PUT` | `/rutas-crud/rutas/{id}` | `rutas:escribir` |
| `DELETE` | `/rutas-crud/rutas/{id}` | `rutas:escribir` |
| `PATCH` | `/rutas-crud/rutas/{id}/cupos` | `rutas:escribir` |
| `GET` | `/rutas-mid/health` | pública |
| `GET` | `/rutas-mid/conductores/{id}/panel` | `perfiles:leer`, `rutas:leer` |
| `GET` | `/rutas-mid/rutas/compatibles` | `rutas:leer` |
| `GET` | `/perfiles-y-calificaciones/health` | pública |
| `GET` | `/perfiles-y-calificaciones/calificaciones` | `perfiles:leer` |
| `POST` | `/perfiles-y-calificaciones/calificaciones` | `calificaciones:escribir` |
| `GET` | `/perfiles-y-calificaciones/perfiles` | `perfiles:leer` |
| `POST` | `/perfiles-y-calificaciones/perfiles` | `perfiles:escribir` |
| `GET` | `/perfiles-y-calificaciones/perfiles/{id}` | `perfiles:leer` |
| `PUT` | `/perfiles-y-calificaciones/perfiles/{id}` | `perfiles:escribir` |
| `DELETE` | `/perfiles-y-calificaciones/perfiles/{id}` | `perfiles:escribir` |
| `GET` | `/puntaje-y-calificaciones/health` | pública |
| `POST` | `/puntaje-y-calificaciones/calificaciones/validadas` | `calificaciones:escribir` |
| `GET` | `/puntaje-y-calificaciones/perfiles/{id}/puntaje` | `perfiles:leer` |
| `GET` | `/reservas-crud/health` | pública |
| `GET` | `/reservas-crud/reservas` | `reservas:leer` |
| `POST` | `/reservas-crud/reservas` | `reservas:escribir` |
| `GET` | `/reservas-crud/reservas/{id}` | `reservas:leer` |
| `DELETE` | `/reservas-crud/reservas/{id}` | `reservas:escribir` |
| `POST` | `/reservas-crud/reservas/{id}/cancelaciones` | `reservas:escribir` |
| `PATCH` | `/reservas-crud/reservas/{id}/estado` | `reservas:escribir` |
| `POST` | `/reservas-crud/reservas/confirmadas` | `reservas:escribir` |
| `GET` | `/reservas-crud/reservas/operaciones/{idOperacion}` | `reservas:leer` |
| `GET` | `/reservas-mid/health` | pública |
| `POST` | `/reservas-mid/reservas/{id}/cancelar` | `reservas:escribir` |
| `GET` | `/reservas-mid/reservas/{id}/clima` | `reservas:leer` |
| `POST` | `/reservas-mid/reservas/reservar-cupo` | `reservas:escribir` |

## Alias directos (solo configuración local)

El gateway base (sin `--runtime`) no expone estos alias. Cada uno equivale a la ruta prefijada del mismo método y operación.

| Método | Ruta | Alcance |
| --- | --- | --- |
| `GET` | `/rutas` | `rutas:leer` |
| `POST` | `/rutas` | `rutas:escribir` |
| `GET` | `/rutas/{id}` | `rutas:leer` |
| `PUT` | `/rutas/{id}` | `rutas:escribir` |
| `DELETE` | `/rutas/{id}` | `rutas:escribir` |
| `PATCH` | `/rutas/{id}/cupos` | `rutas:escribir` |
| `GET` | `/conductores/{id}/panel` | `perfiles:leer`, `rutas:leer` |
| `GET` | `/rutas/compatibles` | `rutas:leer` |
| `GET` | `/calificaciones` | `perfiles:leer` |
| `POST` | `/calificaciones` | `calificaciones:escribir` |
| `GET` | `/perfiles` | `perfiles:leer` |
| `POST` | `/perfiles` | `perfiles:escribir` |
| `GET` | `/perfiles/{id}` | `perfiles:leer` |
| `PUT` | `/perfiles/{id}` | `perfiles:escribir` |
| `DELETE` | `/perfiles/{id}` | `perfiles:escribir` |
| `POST` | `/calificaciones/validadas` | `calificaciones:escribir` |
| `GET` | `/perfiles/{id}/puntaje` | `perfiles:leer` |
| `GET` | `/reservas` | `reservas:leer` |
| `POST` | `/reservas` | `reservas:escribir` |
| `GET` | `/reservas/{id}` | `reservas:leer` |
| `DELETE` | `/reservas/{id}` | `reservas:escribir` |
| `POST` | `/reservas/{id}/cancelaciones` | `reservas:escribir` |
| `PATCH` | `/reservas/{id}/estado` | `reservas:escribir` |
| `POST` | `/reservas/confirmadas` | `reservas:escribir` |
| `GET` | `/reservas/operaciones/{idOperacion}` | `reservas:leer` |
| `POST` | `/reservas/{id}/cancelar` | `reservas:escribir` |
| `GET` | `/reservas/{id}/clima` | `reservas:leer` |
| `POST` | `/reservas/reservar-cupo` | `reservas:escribir` |

## Rutas propias del gateway

| Método | Ruta | Alcance |
| --- | --- | --- |
| `POST` | `/token` | pública |
| `GET` | `/__health` | pública |

## Ruta interna (opcional)

KrakenD publica solo `POST /rutas-mid/interno/trazados` entre las operaciones internas. El cliente `rutas-crud` pide el alcance `rutas:trazados` al emisor y llama a la operación con ese token. La configuración local (`configurar-local.js`) la registra y el emisor local incluye al cliente `rutas-crud` con `RUTAS_CRUD_SECRET`. La configuración de despliegue con `--runtime` la omite: si el CRUD del clúster usa `GATEWAY_URL`, el gateway debe publicarla para que `generarTrazado` funcione. La colección la deja en la carpeta **98. Trazados con token de servicio**.

| Método | Ruta | Alcance |
| --- | --- | --- |
| `POST` | `/rutas-mid/interno/trazados` | token de servicio |

