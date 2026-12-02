/*
 * Genera una colección Postman específica para las APIs de Rutas.
 * No usa el gateway: llama directo a rutas-crud:8081 y rutas-mid:8082 con
 * X-Gateway-Secret. Para el gateway está la colección trip-forge-gateway.
 *
 * Uso: node generar-coleccion-rutas.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (nombre, defecto) => {
  const i = args.indexOf(nombre);
  return i >= 0 && args[i + 1] ? args[i + 1] : defecto;
};
const salida = path.resolve(arg("--salida", path.join(AQUI, "trip-forge-rutas.postman_collection.json")));
const entornoPath = path.resolve(arg("--entorno", path.join(AQUI, "trip-forge-rutas-local.postman_environment.json")));

const SECRETO = { key: "X-Gateway-Secret", value: "{{clusterSecret}}", type: "text" };
const USUARIO = { key: "X-Usuario-Id", value: "{{usuarioId}}", type: "text" };
const CONTENT_TYPE = { key: "Content-Type", value: "application/json", type: "text" };

function item({ nombre, metodo, base, ruta, descripcion, headers = [], query = [], body = null, tests = [] }) {
  const host = base === "crud" ? "{{crudUrl}}" : "{{midUrl}}";
  const queryHabilitada = query.filter((q) => !q.disabled);
  const raw = `${host}/${ruta.join("/")}` +
    (queryHabilitada.length ? `?${queryHabilitada.map((q) => `${q.key}=${q.value}`).join("&")}` : "");
  const request = {
    method: metodo,
    header: [...headers, ...(body ? [CONTENT_TYPE] : [])],
    url: { raw, host: [host], path: ruta, query },
    description: descripcion,
  };
  if (body !== null) {
    request.body = {
      mode: "raw",
      raw: JSON.stringify(body, null, 2),
      options: { raw: { language: "json" } },
    };
  }
  const evento = tests.length
    ? [{ listen: "test", script: { type: "text/javascript", exec: tests } }]
    : undefined;
  return {
    name: nombre,
    ...(evento ? { event: evento } : {}),
    request,
  };
}

const preRequest = [
  "// Fechas relativas para que las búsquedas y la creación de rutas funcionen hoy.",
  "const ahora = Date.now();",
  "const iso = (ms) => new Date(ms).toISOString();",
  "pm.collectionVariables.set('manana', iso(ahora + 24 * 60 * 60 * 1000));",
  "pm.collectionVariables.set('enUnaSemana', iso(ahora + 7 * 24 * 60 * 60 * 1000));",
  "const salida = new Date(ahora + 2 * 24 * 60 * 60 * 1000);",
  "salida.setUTCHours(6, 30, 0, 0);",
  "pm.collectionVariables.set('salidaRuta', salida.toISOString());",
  "pm.collectionVariables.set('salidaRutaEditada', new Date(salida.getTime() + 30 * 60 * 1000).toISOString());",
  "if (!pm.environment.get('clusterSecret') || pm.environment.get('clusterSecret') === 'CAMBIAR_POR_CLUSTER_SECRET') {",
  "  console.warn('Configura clusterSecret en el entorno con el valor de CLUSTER_SECRET.');",
  "}",
];

const testCollection = [
  "pm.test('El servicio respondió', () => pm.expect(pm.response.code).to.be.a('number'));",
  "if (pm.response.code === 401) {",
  "  console.warn('401: revisa X-Gateway-Secret y X-Usuario-Id.');",
  "}",
];

const capturaRuta = [
  "if (pm.response.code === 201) {",
  "  const b = pm.response.json();",
  "  if (b.id) {",
  '    pm.collectionVariables.set("rutaId", b.id);',
  '    pm.collectionVariables.set("rutaIdPropia", b.id);',
  "  }",
  "}",
];

const coleccion = {
  info: {
    _postman_id: "c7a1d2e3-4f50-4612-8b9c-0d1e2f3a4b50",
    name: "Súbete — Rutas CRUD y MID (directo)",
    description: [
      "Colección específica de las APIs de **Rutas**. Llama directo a `rutas-crud` (`8081`) y `rutas-mid` (`8082`), sin pasar por KrakenD.",
      "",
      "### Qué incluye",
      "- Las 7 operaciones del CRUD (8 peticiones: dos variantes de creación): salud, listado, publicación con trazado manual, publicación con `generarTrazado: true`, detalle, edición, cupos y cierre.",
      "- Las 4 operaciones del MID: salud, trazado con openrouteservice, búsqueda de rutas compatibles y panel del conductor.",
      "- Dos comprobaciones negativas para verificar `X-Gateway-Secret`.",
      "",
      "### Publicar una ruta: dos modos",
      "- **Con trazado propio:** envía `trazado` (un `LineString`) y omite `generarTrazado`. No usa openrouteservice.",
      "- **Con trazado automático:** omite `trazado` y envía `generarTrazado: true`. El CRUD llama al MID y este genera la geometría con openrouteservice.",
      "- Si el CRUD corre con `MID_URL`, llama al MID directo con `X-Gateway-Secret`. Si corre con `GATEWAY_URL` (clúster), pide un token `client_credentials` con `MID_CLIENT_ID`/`MID_CLIENT_SECRET` y usa `POST /rutas-mid/interno/trazados` por el gateway.",
      "",
      "### Cómo usarla",
      "1. Importa esta colección y `trip-forge-rutas-local.postman_environment.json`.",
      "2. Cambia `clusterSecret` por el valor de `CLUSTER_SECRET` de tu `.env.cluster`.",
      "3. Ejecuta `00. Salud` y luego `01. CRUD directo` / `02. MID directo`.",
      "4. Para `POST /rutas` con `generarTrazado: true` el MID necesita `ORS_API_KEY`; sin clave responde 503.",
      "",
      "La colección del gateway completo es `trip-forge-gateway.postman_collection.json`. Esta colección no usa tokens JWT.",
    ].join("\n"),
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  },
  event: [
    { listen: "prerequest", script: { type: "text/javascript", exec: preRequest } },
    { listen: "test", script: { type: "text/javascript", exec: testCollection } },
  ],
  variable: [
    { key: "clusterSecret", value: "CAMBIAR_POR_CLUSTER_SECRET", type: "secret" },
    { key: "usuarioId", value: "usr-01", type: "string" },
    { key: "conductorId", value: "usr-12", type: "string" },
    { key: "rutaId", value: "ruta-0001", type: "string" },
    { key: "rutaIdPropia", value: "ruta-0013", type: "string" },
    { key: "rutaIdCupos", value: "ruta-0001", type: "string" },
    { key: "rutaIdListada", value: "", type: "string" },
    { key: "manana", value: "", type: "string" },
    { key: "enUnaSemana", value: "", type: "string" },
    { key: "salidaRuta", value: "", type: "string" },
    { key: "salidaRutaEditada", value: "", type: "string" },
  ],
  item: [
    {
      name: "00. Salud",
      description: "Comprueba que los dos procesos responden. No requieren secreto.",
      item: [
        item({
          nombre: "GET /health — rutas-crud",
          metodo: "GET",
          base: "crud",
          ruta: ["health"],
          descripcion: "Sonda del CRUD en `http://127.0.0.1:8081/health`.",
          tests: ['pm.test("CRUD activo", () => pm.response.to.have.status(200));'],
        }),
        item({
          nombre: "GET /health — rutas-mid",
          metodo: "GET",
          base: "mid",
          ruta: ["health"],
          descripcion: "Sonda del MID en `http://127.0.0.1:8082/health`.",
          tests: ['pm.test("MID activo", () => pm.response.to.have.status(200));'],
        }),
      ],
    },
    {
      name: "01. CRUD directo (8081)",
      description: "Operaciones del CRUD con `X-Gateway-Secret`. Las escrituras usan `X-Usuario-Id`. `POST /rutas` aparece dos veces para mostrar la publicación con `trazado` manual y con `generarTrazado: true`.",
      item: [
        item({
          nombre: "GET /rutas — Listar",
          metodo: "GET",
          base: "crud",
          ruta: ["rutas"],
          descripcion: "Listado con filtros opcionales. Los filtros que restringen la consulta van desactivados para que el ejemplo devuelva la primera página.",
          headers: [SECRETO],
          query: [
            { key: "conductorId", value: "{{conductorId}}", description: "Filtra por conductor", disabled: true },
            { key: "estado", value: "abierta", description: "abierta, llena o cerrada", disabled: true },
            { key: "desde", value: "{{manana}}", description: "Salida desde (UTC)", disabled: true },
            { key: "hasta", value: "{{enUnaSemana}}", description: "Salida hasta (UTC)", disabled: true },
            { key: "limit", value: "20" },
            { key: "offset", value: "0" },
          ],
          tests: [
            'pm.test("Listado 200", () => pm.response.to.have.status(200));',
            "const b = pm.response.json();",
            'if (b.items?.[0]?.id) pm.collectionVariables.set("rutaIdListada", b.items[0].id);',
          ],
        }),
        item({
          nombre: "POST /rutas — Crear con trazado manual",
          metodo: "POST",
          base: "crud",
          ruta: ["rutas"],
          descripcion: "Crea una ruta enviando un `LineString` ya calculado en `trazado` y sin `generarTrazado`. No consume openrouteservice, pero sí exige `X-Gateway-Secret` y `X-Usuario-Id`. Captura `rutaId` y `rutaIdPropia`.",
          headers: [SECRETO, USUARIO],
          body: {
            conductorId: "{{usuarioId}}",
            origen: { nombre: "Chapinero", punto: { type: "Point", coordinates: [-74.0645, 4.6486] } },
            destino: { nombre: "Universidad", punto: { type: "Point", coordinates: [-74.0415, 4.7012] } },
            trazado: {
              type: "LineString",
              coordinates: [
                [-74.0645, 4.6486],
                [-74.06, 4.665],
                [-74.0415, 4.7012],
              ],
            },
            salida: "{{salidaRuta}}",
            cuposTotales: 3,
            precioTotal: 12000,
          },
          tests: [
            'pm.test("Ruta creada", () => pm.expect([201, 400, 401, 403]).to.include(pm.response.code));',
            ...capturaRuta,
          ],
        }),
        item({
          nombre: "POST /rutas — Crear con generarTrazado",
          metodo: "POST",
          base: "crud",
          ruta: ["rutas"],
          descripcion: "Crea una ruta sin `trazado` y con `generarTrazado: true`. El CRUD genera la geometría: con `MID_URL` llama al MID directo usando `X-Gateway-Secret`; con `GATEWAY_URL` pide un token `client_credentials` (`rutas-crud`, alcance `rutas:trazados`) y usa la ruta interna por el gateway. Sin `ORS_API_KEY` en el MID responde 503; un trayecto imposible responde 422.",
          headers: [SECRETO, USUARIO],
          body: {
            conductorId: "{{usuarioId}}",
            origen: { nombre: "Chapinero", punto: { type: "Point", coordinates: [-74.0645, 4.6486] } },
            destino: { nombre: "Universidad", punto: { type: "Point", coordinates: [-74.0415, 4.7012] } },
            generarTrazado: true,
            salida: "{{salidaRuta}}",
            cuposTotales: 3,
            precioTotal: 12000,
          },
          tests: [
            'pm.test("Creada o dependencia vial no disponible", () => pm.expect([201, 422, 503, 400, 401, 403]).to.include(pm.response.code));',
            ...capturaRuta,
          ],
        }),
        item({
          nombre: "GET /rutas/{id} — Detalle",
          metodo: "GET",
          base: "crud",
          ruta: ["rutas", "{{rutaId}}"],
          descripcion: "Consulta la ruta creada o la semilla `ruta-0001`.",
          headers: [SECRETO],
          tests: ['pm.test("Detalle o 404", () => pm.expect([200, 404, 401]).to.include(pm.response.code));'],
        }),
        item({
          nombre: "PUT /rutas/{id} — Editar",
          metodo: "PUT",
          base: "crud",
          ruta: ["rutas", "{{rutaIdPropia}}"],
          descripcion: "Edita la ruta creada. Si usas la semilla `ruta-0013`, está cerrada y responde 409; crea una primero.",
          headers: [SECRETO, USUARIO],
          body: {
            origen: { nombre: "Chapinero", punto: { type: "Point", coordinates: [-74.0645, 4.6486] } },
            destino: { nombre: "Universidad", punto: { type: "Point", coordinates: [-74.0415, 4.7012] } },
            trazado: {
              type: "LineString",
              coordinates: [
                [-74.0645, 4.6486],
                [-74.06, 4.665],
                [-74.0415, 4.7012],
              ],
            },
            salida: "{{salidaRutaEditada}}",
            cuposTotales: 4,
            precioTotal: 14000,
          },
          tests: ['pm.test("Edición o conflicto documentado", () => pm.expect([200, 400, 401, 403, 404, 409]).to.include(pm.response.code));'],
        }),
        item({
          nombre: "PATCH /rutas/{id}/cupos — Ajustar",
          metodo: "PATCH",
          base: "crud",
          ruta: ["rutas", "{{rutaIdCupos}}", "cupos"],
          descripcion: "Descuenta un cupo de la semilla `ruta-0001` (`delta: -1`). No usa la ruta creada para no bloquear su cierre; prueba también `delta: 1` para devolverlo.",
          headers: [SECRETO],
          body: { delta: -1 },
          tests: ['pm.test("Ajuste o conflicto documentado", () => pm.expect([200, 400, 401, 404, 409]).to.include(pm.response.code));'],
        }),
        item({
          nombre: "DELETE /rutas/{id} — Cerrar",
          metodo: "DELETE",
          base: "crud",
          ruta: ["rutas", "{{rutaIdPropia}}"],
          descripcion: "Cierra lógicamente la ruta. Si tiene cupos comprometidos responde 409; si ya estaba cerrada, 204.",
          headers: [SECRETO, USUARIO],
          tests: ['pm.test("Cierre o conflicto documentado", () => pm.expect([204, 401, 403, 404, 409]).to.include(pm.response.code));'],
        }),
      ],
    },
    {
      name: "02. MID directo (8082)",
      description: "Búsqueda, panel y generación de trazados. El MID exige `X-Gateway-Secret`. La ruta interna la llama el CRUD cuando publica con `generarTrazado: true`.",
      item: [
        item({
          nombre: "POST /interno/trazados — openrouteservice",
          metodo: "POST",
          base: "mid",
          ruta: ["interno", "trazados"],
          descripcion: "Genera un `LineString` con openrouteservice. El CRUD la usa para la publicación automática: directo con `MID_URL` y `X-Gateway-Secret`, o por el gateway con un token de servicio cuando está configurado `GATEWAY_URL`. Sin `ORS_API_KEY` responde 503; un trayecto imposible responde 422.",
          headers: [SECRETO],
          body: {
            origen: { type: "Point", coordinates: [-74.0645, 4.6486] },
            destino: { type: "Point", coordinates: [-74.0415, 4.7012] },
          },
          tests: ['pm.test("Trazado, sin ruta o dependencia no disponible", () => pm.expect([200, 400, 401, 422, 503]).to.include(pm.response.code));'],
        }),
        item({
          nombre: "GET /rutas/compatibles — Buscar",
          metodo: "GET",
          base: "mid",
          ruta: ["rutas", "compatibles"],
          descripcion: "Busca rutas abiertas que pasan cerca del origen y del destino en la ventana indicada. Consulta reputación para ordenar.",
          headers: [SECRETO],
          query: [
            { key: "origenLat", value: "4.6486" },
            { key: "origenLng", value: "-74.0645" },
            { key: "destinoLat", value: "4.7012" },
            { key: "destinoLng", value: "-74.0415" },
            { key: "desde", value: "{{manana}}" },
            { key: "hasta", value: "{{enUnaSemana}}" },
          ],
          tests: ['pm.test("Búsqueda o dependencia no disponible", () => pm.expect([200, 400, 401, 503]).to.include(pm.response.code));'],
        }),
        item({
          nombre: "GET /conductores/{id}/panel — Panel",
          metodo: "GET",
          base: "mid",
          ruta: ["conductores", "{{conductorId}}", "panel"],
          descripcion: "Ocupación y reputación del conductor `usr-12`. Si el perfil no existe responde 404; si reputación o CRUD fallan, 503.",
          headers: [SECRETO],
          tests: ['pm.test("Panel o error de negocio", () => pm.expect([200, 400, 401, 404, 503]).to.include(pm.response.code));'],
        }),
      ],
    },
    {
      name: "99. Comprobaciones",
      description: "Sin `X-Gateway-Secret`, ambos servicios deben rechazar la petición con 401.",
      item: [
        item({
          nombre: "GET /rutas sin X-Gateway-Secret — 401",
          metodo: "GET",
          base: "crud",
          ruta: ["rutas"],
          descripcion: "Comprueba que el CRUD exige el secreto del gateway.",
          tests: ['pm.test("CRUD rechaza sin secreto", () => pm.response.to.have.status(401));'],
        }),
        item({
          nombre: "GET /rutas/compatibles sin X-Gateway-Secret — 401",
          metodo: "GET",
          base: "mid",
          ruta: ["rutas", "compatibles"],
          descripcion: "Comprueba que el MID exige el secreto del gateway.",
          query: [
            { key: "origenLat", value: "4.6486" },
            { key: "origenLng", value: "-74.0645" },
            { key: "destinoLat", value: "4.7012" },
            { key: "destinoLng", value: "-74.0415" },
            { key: "desde", value: "{{manana}}" },
            { key: "hasta", value: "{{enUnaSemana}}" },
          ],
          tests: ['pm.test("MID rechaza sin secreto", () => pm.response.to.have.status(401));'],
        }),
      ],
    },
  ],
};

const entorno = {
  id: "d8b2e3f4-5061-4723-9cad-1e2f3a4b5c61",
  name: "Súbete — Rutas directas",
  values: [
    { key: "crudUrl", value: "http://127.0.0.1:8081", type: "default", enabled: true },
    { key: "midUrl", value: "http://127.0.0.1:8082", type: "default", enabled: true },
    { key: "clusterSecret", value: "CAMBIAR_POR_CLUSTER_SECRET", type: "secret", enabled: true },
    { key: "usuarioId", value: "usr-01", type: "default", enabled: true },
    { key: "conductorId", value: "usr-12", type: "default", enabled: true },
  ],
  _postman_variable_scope: "environment",
  _postman_exported_at: new Date().toISOString(),
  _postman_exported_using: "subete-infra/postman/generar-coleccion-rutas.mjs",
};

fs.mkdirSync(path.dirname(salida), { recursive: true });
fs.writeFileSync(salida, `${JSON.stringify(coleccion, null, 2)}\n`, "utf8");
fs.writeFileSync(entornoPath, `${JSON.stringify(entorno, null, 2)}\n`, "utf8");

const contar = (items) => items.reduce((n, i) => n + (i.item ? contar(i.item) : 1), 0);
console.log(`Colección: ${salida}`);
console.log(`Entorno: ${entornoPath}`);
console.log(`Peticiones: ${contar(coleccion.item)}`);
