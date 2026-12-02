/*
 * Genera la colección Postman del gateway del clúster Súbete a partir de los
 * contratos OpenAPI y de las mismas reglas que usa gateway/generar-config.js.
 *
 * Uso:
 *   node generar-coleccion.mjs
 *   CONTRATOS_DIR=../Cluster-Subete-viajes-compartidos/contratos node generar-coleccion.mjs
 *
 * La colección incluye:
 *   - POST /token (cliente demo) y POST /token (cliente de servicio).
 *   - GET /__health, la sonda propia de KrakenD.
 *   - Una petición por cada operación de cada contrato con el prefijo del gateway.
 *   - Los alias sin prefijo que agrega el modo --runtime (compose local).
 *   - Comprobaciones negativas de 401 y 404 del gateway.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (nombre, defecto) => {
  const i = args.indexOf(nombre);
  return i >= 0 && args[i + 1] ? args[i + 1] : defecto;
};

const contratosDir = path.resolve(
  arg("--contratos", process.env.CONTRATOS_DIR || path.join(AQUI, "..", "..", "Cluster-Subete-viajes-compartidos", "contratos")),
);
const salida = path.resolve(arg("--salida", path.join(AQUI, "trip-forge-gateway.postman_collection.json")));
const entornoPath = path.resolve(arg("--entorno", path.join(AQUI, "trip-forge-gateway-local.postman_environment.json")));
const inventario = path.resolve(arg("--inventario", path.join(AQUI, "RUTAS.md")));
const incluirAlias = !args.includes("--sin-alias");

const METODOS = ["get", "post", "put", "patch", "delete"];
const ORDEN_METODO = { GET: 0, POST: 1, PUT: 2, PATCH: 3, DELETE: 4 };
const TITULOS = {
  "rutas-crud": "Rutas CRUD",
  "rutas-mid": "Rutas MID",
  "perfiles-y-calificaciones": "Perfiles y calificaciones",
  "puntaje-y-calificaciones": "Puntaje y calificaciones",
  "reservas-crud": "Reservas CRUD",
  "reservas-mid": "Reservas MID",
};
const ORDEN_SERVICIOS = [
  "rutas-crud",
  "rutas-mid",
  "perfiles-y-calificaciones",
  "puntaje-y-calificaciones",
  "reservas-crud",
  "reservas-mid",
];

const esObjeto = (valor) => valor !== null && typeof valor === "object" && !Array.isArray(valor);

function resolver(doc, objeto) {
  let actual = objeto;
  let vueltas = 0;
  while (actual && actual.$ref && vueltas < 20) {
    const ruta = actual.$ref.replace(/^#\//, "").split("/");
    actual = ruta.reduce((nodo, parte) => nodo?.[parte], doc);
    vueltas += 1;
  }
  return actual;
}

function limpiarTexto(texto) {
  return String(texto || "")
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function recortar(texto, maximo) {
  const limpio = limpiarTexto(texto);
  if (limpio.length <= maximo) return limpio;
  const corte = limpio.lastIndexOf(" ", maximo - 1);
  const punto = corte > maximo * 0.6 ? corte : maximo - 1;
  return `${limpio.slice(0, punto).trimEnd()}…`;
}

function valorDeEjemplo(doc, schema, nombre) {
  const s = resolver(doc, schema);
  if (!s) return "texto";
  if (s.example !== undefined) return s.example;
  if (Array.isArray(s.examples) && s.examples.length > 0) return s.examples[0];
  if (s.default !== undefined) return s.default;
  if (Array.isArray(s.enum) && s.enum.length > 0) return s.enum[0];
  if (s.allOf) {
    return s.allOf.reduce((acumulado, parte) => {
      const valor = valorDeEjemplo(doc, parte, nombre);
      return esObjeto(valor) ? { ...acumulado, ...valor } : acumulado;
    }, {});
  }
  if (s.type === "object" || s.properties) {
    const objeto = {};
    const requeridos = s.required || Object.keys(s.properties || {});
    for (const clave of requeridos) {
      objeto[clave] = valorDeEjemplo(doc, s.properties?.[clave], clave);
    }
    return objeto;
  }
  if (s.type === "array") return [valorDeEjemplo(doc, s.items, nombre)];
  if (s.type === "integer") return 1;
  if (s.type === "number") return 1;
  if (s.type === "boolean") return true;
  if (s.format === "uuid") return "{{idOperacion}}";
  if (s.format === "date-time") return "{{manana}}";
  if (s.format === "email") return "postman@ejemplo.edu.co";
  if (s.pattern?.includes("usr-")) return "usr-01";
  if (nombre === "estado") return "abierta";
  return "texto";
}

function scopesDe(doc, servicio, ruta, metodo, op) {
  const seguridad = op.security ?? doc.security;
  if (!seguridad || seguridad.length === 0) return [];
  const primero = seguridad[0];
  const scopes = Object.values(primero || {})[0] || [];
  // Reservas documenta bearerAuth sin alcances; el gateway --runtime agrega
  // reservas:leer para GET y reservas:escribir para el resto.
  if (servicio.startsWith("reservas-") && scopes.length === 0 && ruta !== "/health") {
    return [metodo === "get" ? "reservas:leer" : "reservas:escribir"];
  }
  return scopes;
}

function parametrosDe(doc, item, op) {
  return [...(item.parameters || []), ...(op.parameters || [])]
    .map((parametro) => resolver(doc, parametro))
    .filter(Boolean);
}

function variableDePath(servicio, operacionId, nombre) {
  if (nombre === "idOperacion") return "idOperacion";
  if (nombre !== "id") return nombre;
  if (servicio === "perfiles-y-calificaciones" || servicio === "puntaje-y-calificaciones") return "perfilId";
  if (servicio === "rutas-crud") {
    return operacionId === "actualizarRuta" || operacionId === "cerrarRuta" ? "rutaIdPropia" : "rutaId";
  }
  if (servicio === "rutas-mid") return "conductorId";
  if (servicio === "reservas-crud" || servicio === "reservas-mid") return "reservaId";
  return "id";
}

function valorDeQuery(parametro, operacionId) {
  const schema = resolver(parametro.doc, parametro.schema) || {};
  if (parametro.name === "desde") {
    return operacionId === "buscarRutasCompatibles" ? "{{manana}}" : "{{manana}}";
  }
  if (parametro.name === "hasta") {
    return operacionId === "buscarRutasCompatibles" ? "{{enUnaSemana}}" : "{{enUnaSemana}}";
  }
  if (parametro.example !== undefined) return parametro.example;
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];
  if (schema.format === "date-time") return "{{manana}}";
  if (schema.type === "boolean") return "true";
  if (schema.type === "integer") return "1";
  if (schema.type === "number") return "4.6486";
  return "texto";
}

const CUERPOS = {
  crearRuta: {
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
  crearRutaAutomatica: {
    conductorId: "{{usuarioId}}",
    origen: { nombre: "Chapinero", punto: { type: "Point", coordinates: [-74.0645, 4.6486] } },
    destino: { nombre: "Universidad", punto: { type: "Point", coordinates: [-74.0415, 4.7012] } },
    generarTrazado: true,
    salida: "{{salidaRuta}}",
    cuposTotales: 3,
    precioTotal: 12000,
  },
  actualizarRuta: {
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
  ajustarCupos: { delta: 1 },
  crearPerfil: {
    nombre: "Perfil Postman {{$randomInt}}",
    correo: "postman-{{$randomInt}}@ejemplo.edu.co",
    rol: "pasajero",
  },
  actualizarPerfil: {
    nombre: "Perfil Postman {{$randomInt}}",
    correo: "postman-{{$randomInt}}@ejemplo.edu.co",
    rol: "pasajero",
  },
  crearCalificacion: {
    reservaId: "{{reservaId}}",
    dePerfilId: "{{usuarioId}}",
    paraPerfilId: "{{conductorId}}",
    estrellas: 5,
    comentario: "Puntual y muy amable.",
  },
  calificarViajeValidada: {
    reservaId: "{{reservaId}}",
    deId: "{{usuarioId}}",
    paraId: "{{conductorId}}",
    estrellas: 5,
    comentario: "Viaje puntual y amable",
  },
  crearReservaPendiente: {
    ruta_id: "{{rutaId}}",
    pasajero_id: "{{usuarioId}}",
    conductor_id: "{{conductorId}}",
    cupos: 1,
    abordaje: "Chapinero",
    descenso: "Universidad",
    costo: 4000,
  },
  confirmarReservaInterna: {
    ruta_id: "{{rutaId}}",
    pasajero_id: "{{usuarioId}}",
    conductor_id: "{{conductorId}}",
    cupos: 1,
    abordaje: "Chapinero",
    descenso: "Universidad",
    costo: 4000,
    idOperacion: "{{idOperacion}}",
  },
  actualizarEstadoReserva: { estado: "confirmada" },
  cancelarReservaInterna: { idOperacion: "{{idOperacion}}", penalizacion: 0 },
  reservarCuposEnRuta: {
    rutaId: "{{rutaId}}",
    pasajeroId: "{{usuarioId}}",
    cupos: 1,
    abordaje: "Chapinero",
    descenso: "Universidad",
  },
  generarTrazadoVial: {
    origen: { type: "Point", coordinates: [-74.0645, 4.6486] },
    destino: { type: "Point", coordinates: [-74.0415, 4.7012] },
  },
};

function cuerpoDe(doc, op, operacionId) {
  if (CUERPOS[operacionId]) return CUERPOS[operacionId];
  const requestBody = resolver(doc, op.requestBody);
  if (!requestBody) return null;
  const media = requestBody.content?.["application/json"];
  if (!media) return null;
  if (media.example !== undefined) return media.example;
  const schema = resolver(doc, media.schema);
  if (schema?.example !== undefined) return schema.example;
  return valorDeEjemplo(doc, schema, operacionId);
}

function scriptDeToken(variable) {
  return [
    "if (pm.response.code === 200) {",
    "  const b = pm.response.json();",
    `  pm.collectionVariables.set("${variable}", b.access_token);`,
    `  pm.collectionVariables.set("${variable === "token" ? "tokenExpiraEn" : "tokenTrazadosExpiraEn"}", String(Date.now() + (b.expires_in || 300) * 1000));`,
    `  pm.collectionVariables.set("${variable === "token" ? "tokenScope" : "tokenTrazadosScope"}", b.scope || "");`,
    "}",
    `pm.test("Token recibido", () => pm.response.to.have.status(200));`,
  ];
}

function scriptDeCaptura(operacionId) {
  switch (operacionId) {
    case "crearRuta":
      return [
        "if (pm.response.code === 201) {",
        "  const b = pm.response.json();",
        "  if (b.id) {",
        '    pm.collectionVariables.set("rutaId", b.id);',
        '    pm.collectionVariables.set("rutaIdPropia", b.id);',
        "  }",
        "}",
      ];
    case "crearPerfil":
      return [
        "if (pm.response.code === 201) {",
        "  const b = pm.response.json();",
        '  if (b.id) pm.collectionVariables.set("perfilId", b.id);',
        "}",
      ];
    case "crearCalificacion":
    case "calificarViajeValidada":
      return [
        "if (pm.response.code === 201) {",
        "  const b = pm.response.json();",
        '  if (b.id) pm.collectionVariables.set("calificacionId", b.id);',
        "}",
      ];
    case "crearReservaPendiente":
      return [
        "if (pm.response.code === 201) {",
        "  const b = pm.response.json();",
        '  if (b.id) pm.collectionVariables.set("reservaId", b.id);',
        '  if (b.idOperacion) pm.collectionVariables.set("idOperacion", b.idOperacion);',
        "}",
      ];
    case "reservarCuposEnRuta":
      return [
        "if (pm.response.code === 201) {",
        "  const b = pm.response.json();",
        "  const r = b.reserva || b;",
        '  if (r.id) pm.collectionVariables.set("reservaId", r.id);',
        '  if (r.idOperacion) pm.collectionVariables.set("idOperacion", r.idOperacion);',
        '  if (b.idOperacion) pm.collectionVariables.set("idOperacion", b.idOperacion);',
        "}",
      ];
    case "confirmarReservaInterna":
    case "cancelarReservaInterna":
      return [
        "if (pm.response.code === 200 || pm.response.code === 201) {",
        "  const b = pm.response.json();",
        '  if (b.id) pm.collectionVariables.set("reservaId", b.id);',
        '  if (b.idOperacion) pm.collectionVariables.set("idOperacion", b.idOperacion);',
        "}",
      ];
    case "listarRutas":
      return [
        "if (pm.response.code === 200) {",
        "  const b = pm.response.json();",
        '  const id = b.items?.[0]?.id;',
        '  if (id) pm.collectionVariables.set("rutaIdListada", id);',
        "}",
      ];
    case "listarReservas":
      return [
        "if (pm.response.code === 200) {",
        "  const b = pm.response.json();",
        '  const id = b.data?.[0]?.id;',
        '  if (id) pm.collectionVariables.set("reservaIdListada", id);',
        "}",
      ];
    case "listarPerfiles":
      return [
        "if (pm.response.code === 200) {",
        "  const b = pm.response.json();",
        '  const id = b.datos?.[0]?.id;',
        '  if (id) pm.collectionVariables.set("perfilIdListado", id);',
        "}",
      ];
    case "buscarRutasCompatibles":
      return [
        "if (pm.response.code === 200) {",
        "  const b = pm.response.json();",
        '  const id = b.items?.[0]?.ruta?.id || b.items?.[0]?.id;',
        '  if (id) pm.collectionVariables.set("rutaCompatibleId", id);',
        "}",
      ];
    default:
      return [];
  }
}

function descripcionDeRuta(ruta) {
  const { servicio, rutaContrato, metodo, op, tipo, sintetica } = ruta;
  const operacionId = op.operationId || `${metodo}-${rutaContrato}`;
  const scopes = ruta.scopes || [];
  const lineas = [];
  lineas.push(`**Ruta del gateway:** \`${metodo.toUpperCase()} ${ruta.url}\``);
  lineas.push(`**Servicio:** \`${servicio}\` · **Operación:** \`${operacionId}\``);
  lineas.push(`**Alcance:** ${rutaContrato.startsWith("/interno/") ? "token de servicio (`rutas:trazados`)" : scopes.length ? scopes.map((s) => `\`${s}\``).join(", ") : "pública (sin token)"}`);
  if (tipo === "alias") {
    lineas.push("");
    lineas.push(`Alias sin prefijo de \`${metodo.toUpperCase()} /${servicio}${rutaContrato}\`. Solo existe si el gateway se generó en modo local (\`--runtime\` o \`configurar-local.js\`); en la configuración base hay que usar la ruta prefijada.`);
  }
  if (sintetica) {
    lineas.push("");
    lineas.push("Ruta de salud agregada por el generador del gateway para los contratos de Reservas, que no la declaran en `paths`.");
  }
  if (rutaContrato.startsWith("/interno/")) {
    lineas.push("");
    lineas.push("Operación interna para el CRUD. El cliente `rutas-crud` pide el alcance `rutas:trazados` al emisor; en el flujo normal el CRUD obtiene ese token por su cuenta cuando se publica una ruta con `generarTrazado: true`. La carpeta **98** permite probar la operación por separado con un token de servicio.");
  }
  if (op.summary) {
    lineas.push("");
    lineas.push(`**${limpiarTexto(op.summary)}**`);
  }
  if (op.description) {
    lineas.push("");
    lineas.push(recortar(op.description, 900));
  }
  const respuestas = Object.keys(op.responses || {}).sort();
  if (respuestas.length) {
    lineas.push("");
    lineas.push(`**Respuestas documentadas:** ${respuestas.map((codigo) => `\`${codigo}\``).join(", ")}`);
  }
  if (rutaContrato.includes("{")) {
    lineas.push("");
    lineas.push("Las variables de ruta (`{{rutaId}}`, `{{perfilId}}`, etc.) se pueden cambiar en el entorno o capturar ejecutando antes las peticiones de creación.");
  }
  return lineas.join("\n");
}

// Las dos formas de publicar una ruta: con el trazado que dibuja el cliente o
// dejando que el CRUD lo pida al MID con generarTrazado.
function descripcionCrearRuta(ruta, automatica) {
  const scopes = ruta.scopes || [];
  const lineas = [
    `**Ruta del gateway:** \`POST ${ruta.url}\``,
    `**Servicio:** \`${ruta.servicio}\` · **Operación:** \`crearRuta\``,
    `**Alcance:** ${scopes.length ? scopes.map((s) => `\`${s}\``).join(", ") : "pública (sin token)"}`,
  ];
  if (ruta.tipo === "alias") {
    lineas.push("");
    lineas.push(`Alias sin prefijo de \`POST /${ruta.servicio}${ruta.rutaContrato}\`. Solo existe si el gateway se generó en modo local (\`--runtime\` o \`configurar-local.js\`); en la configuración base hay que usar la ruta prefijada.`);
  }
  lineas.push("");
  lineas.push(automatica
    ? "**Publica una ruta y deja que el CRUD genere el trazado**"
    : "**Publica una ruta con el trazado que envía el cliente**");
  lineas.push("");
  lineas.push(automatica
    ? "Envía `generarTrazado: true` y omite `trazado`. El CRUD valida el resto, pide un token por `client_credentials` al emisor con `MID_CLIENT_ID=rutas-crud` y `MID_CLIENT_SECRET=RUTAS_CRUD_SECRET` (alcance `rutas:trazados`) y llama a `POST /rutas-mid/interno/trazados` a través de KrakenD. Sin `ORS_API_KEY` en el MID, o si el CRUD no logra autenticarse, responde `503`; un trayecto imposible responde `422`. Si falla, el cliente puede reintentar con la variante de trazado manual."
    : "Envía un `LineString` en `trazado` y omite `generarTrazado` (o envíalo en `false`). Esta variante no consume openrouteservice ni el alcance `rutas:trazados`, así que funciona sin `ORS_API_KEY`. La otra petición de la carpeta publica la misma ruta sin `trazado` y con `generarTrazado: true`.");
  lineas.push("");
  lineas.push("La colección documenta **las dos formas de publicar**: con un `trazado` propio o con `generarTrazado: true` para que el CRUD lo genere automáticamente.");
  if (ruta.op.description) {
    lineas.push("");
    lineas.push("**Reglas del contrato**");
    lineas.push("");
    lineas.push(recortar(ruta.op.description, 900));
  }
  const respuestas = Object.keys(ruta.op.responses || {}).sort();
  if (respuestas.length) {
    lineas.push("");
    lineas.push(`**Respuestas documentadas:** ${respuestas.map((codigo) => `\`${codigo}\``).join(", ")}`);
  }
  return lineas.join("\n");
}


function itemDeRuta(ruta) {
  const { doc, metodo, op, url, rutaContrato, servicio, scopes } = ruta;
  const operacionId = op.operationId || `${metodo}-${rutaContrato}`;
  const metodoMayus = metodo.toUpperCase();
  const segmentos = url
    .split("/")
    .filter(Boolean)
    .map((segmento) => segmento.replace(/^\{([^}]+)\}$/, (_, nombre) => `{{${variableDePath(servicio, operacionId, nombre)}}}`));

  const parametros = ruta.parametros || [];
  const query = parametros
    .filter((parametro) => parametro.in === "query")
    .map((parametro) => {
      const deshabilitados = new Set({
        listarRutas: ["conductorId", "estado", "desde", "hasta"],
        listarPerfiles: ["rol"],
        listarCalificaciones: ["paraPerfilId", "dePerfilId"],
        listarReservas: ["usuarioId", "rutaId", "estado", "activa"],
      }[operacionId] || []);
      const item = {
        key: parametro.name,
        value: String(valorDeQuery({ ...parametro, doc }, operacionId)),
      };
      if (parametro.description) item.description = limpiarTexto(parametro.description);
      if (!parametro.required && deshabilitados.has(parametro.name)) item.disabled = true;
      return item;
    });

  const headers = [];
  const body = cuerpoDe(doc, op, operacionId);
  if (body !== null) {
    headers.push({ key: "Content-Type", value: "application/json", type: "text" });
  }
  for (const parametro of parametros.filter((p) => p.in === "header")) {
    headers.push({
      key: parametro.name,
      value: parametro.name === "X-Usuario-Id" ? "{{usuarioId}}" : `{{${parametro.name}}}`,
      type: "text",
    });
  }

  const queryHabilitada = query.filter((q) => !q.disabled);
  const raw = `{{gatewayUrl}}/${segmentos.join("/")}` +
    (queryHabilitada.length
      ? `?${queryHabilitada.map((q) => `${encodeURIComponent(q.key)}=${q.value}`).join("&")}`
      : "");

  const request = {
    method: metodoMayus,
    header: headers,
    url: {
      raw,
      host: ["{{gatewayUrl}}"],
      path: segmentos,
      query,
    },
    description: operacionId === "crearRuta" ? descripcionCrearRuta(ruta, false) : descripcionDeRuta(ruta),
  };

  if (body !== null) {
    request.body = {
      mode: "raw",
      raw: JSON.stringify(body, null, 2),
      options: { raw: { language: "json" } },
    };
  }

  if (ruta.publica) {
    request.auth = { type: "noauth" };
  } else if (rutaContrato.startsWith("/interno/")) {
    request.auth = {
      type: "bearer",
      bearer: [{ key: "token", value: "{{tokenTrazados}}", type: "string" }],
    };
  }

  const script = [];
  const capturas = scriptDeCaptura(operacionId);
  if (capturas.length) script.push(...capturas);
  if (metodo === "get" && rutaContrato === "/health") {
    script.push('pm.test("Servicio activo", () => pm.response.to.have.status(200));');
  }
  if (rutaContrato.startsWith("/interno/")) {
    script.push(
      'pm.test("Trazados: respuesta del MID tras autorizar el token de servicio", () => pm.expect([200, 422, 503]).to.include(pm.response.code));',
    );
  }
  const evento = script.length
    ? [{ listen: "test", script: { type: "text/javascript", exec: script } }]
    : undefined;

  const resumen = operacionId === "crearRuta" ? "Publica una ruta con trazado manual" : recortar(op.summary || operacionId, 64);
  const nombre = `${metodoMayus} ${url} — ${resumen}${ruta.tipo === "alias" ? " (alias)" : ""}`;
  return {
    name: nombre,
    ...(evento ? { event: evento } : {}),
    request,
  };
}

// Segunda petición de POST /rutas: la publicación automática. Reutiliza el
// ítem de la operación y cambia solo nombre, cuerpo, pruebas y descripción.
function itemDeCrearRutaAutomatica(ruta) {
  const base = itemDeRuta(ruta);
  const script = [
    ...scriptDeCaptura("crearRuta"),
    'pm.test("Ruta creada o dependencia vial no disponible", () => pm.expect([201, 400, 401, 403, 422, 503]).to.include(pm.response.code));',
  ];
  return {
    ...base,
    name: `POST ${ruta.url} — Publica una ruta con trazado automático${ruta.tipo === "alias" ? " (alias)" : ""}`,
    event: [{ listen: "test", script: { type: "text/javascript", exec: script } }],
    request: {
      ...base.request,
      description: descripcionCrearRuta(ruta, true),
      body: {
        mode: "raw",
        raw: JSON.stringify(CUERPOS.crearRutaAutomatica, null, 2),
        options: { raw: { language: "json" } },
      },
    },
  };
}

function itemsDeRuta(rutas) {
  return rutas.flatMap((ruta) => {
    if (ruta.metodo === "post" && ruta.op.operationId === "crearRuta") {
      return [itemDeRuta(ruta), itemDeCrearRutaAutomatica(ruta)];
    }
    return [itemDeRuta(ruta)];
  });
}


function rutaBase(doc, servicio, rutaContrato, metodo, op, tipo, sintetica = false) {
  const scopes = sintetica ? [] : scopesDe(doc, servicio, rutaContrato, metodo, op);
  return {
    doc,
    servicio,
    rutaContrato,
    metodo,
    op,
    tipo,
    sintetica,
    scopes,
    publica: scopes.length === 0,
    url: tipo === "prefijada" ? `/${servicio}${rutaContrato}` : rutaContrato,
    parametros: sintetica ? [] : parametrosDe(doc, doc.paths[rutaContrato] || {}, op),
  };
}

function itemDeToken(nombre, variable, clientId, clientSecret, scope = "") {
  const body = {
    mode: "urlencoded",
    urlencoded: [
      { key: "grant_type", value: "client_credentials", type: "text" },
      { key: "client_id", value: `{{${clientId}}}`, type: "text" },
      { key: "client_secret", value: `{{${clientSecret}}}`, type: "text" },
    ],
  };
  const script = scriptDeToken(variable);
  if (scope) {
    body.urlencoded.push({ key: "scope", value: scope, type: "text" });
    script.unshift(
      `pm.collectionVariables.unset("${variable}");`,
      `pm.collectionVariables.unset("${variable}ExpiraEn");`,
      `pm.collectionVariables.unset("${variable}Scope");`,
    );
  }
  return {
    name: nombre,
    event: [
      {
        listen: "test",
        script: { type: "text/javascript", exec: script },
      },
    ],
    request: {
      method: "POST",
      header: [{ key: "Content-Type", value: "application/x-www-form-urlencoded", type: "text" }],
      body,
      url: {
        raw: "{{gatewayUrl}}/token",
        host: ["{{gatewayUrl}}"],
        path: ["token"],
      },
      description: [
        "Pide un JWT con el flujo **Client Credentials** (`grant_type=client_credentials`).",
        "",
        `Al responder 200, el script guarda \`access_token\` en \`{{${variable}}}\`` +
          (variable === "token" ? " y el vencimiento en `{{tokenExpiraEn}}`." : " para las operaciones internas."),
        "",
        variable === "token"
          ? "Usa las credenciales del cliente demo (`clientId=usr-01`, `clientSecret` = `DEMO_SECRET`)."
          : "Usa las credenciales del cliente de servicio `rutas-crud` (`rutasCrudClientSecret` = `RUTAS_CRUD_SECRET`). Solo hace falta para probar `POST /rutas-mid/interno/trazados` por separado: al publicar con `generarTrazado: true`, el CRUD obtiene su propio token.",
        "",
        ...(scope ? ["**Alcance solicitado:** " + scope + ".", ""] : []),
        "**Respuestas documentadas:** `200`, `400` (`invalid_scope`), `401` (`invalid_client`).",
      ].join("\n"),
      auth: { type: "noauth" },
    },
  };
}

function itemDeHealthGateway() {
  return {
    name: "GET /__health — Salud del gateway",
    event: [
      {
        listen: "test",
        script: {
          type: "text/javascript",
          exec: ['pm.test("KrakenD responde", () => pm.response.to.have.status(200));'],
        },
      },
    ],
    request: {
      method: "GET",
      header: [],
      url: {
        raw: "{{gatewayUrl}}/__health",
        host: ["{{gatewayUrl}}"],
        path: ["__health"],
      },
      description: [
        "Sonda propia de KrakenD. No pasa por ningún servicio y sirve para comprobar que el gateway está vivo.",
        "",
        "**Respuesta esperada:** `200`.",
      ].join("\n"),
      auth: { type: "noauth" },
    },
  };
}

function itemNegativoSinToken() {
  return {
    name: "GET /rutas-crud/rutas sin token — 401",
    event: [
      {
        listen: "test",
        script: {
          type: "text/javascript",
          exec: ['pm.test("El gateway rechaza sin token", () => pm.response.to.have.status(401));'],
        },
      },
    ],
    request: {
      method: "GET",
      header: [],
      url: {
        raw: "{{gatewayUrl}}/rutas-crud/rutas",
        host: ["{{gatewayUrl}}"],
        path: ["rutas-crud", "rutas"],
      },
      description: "Comprueba que una ruta protegida no se puede consultar sin `Authorization`. El gateway responde 401.",
      auth: { type: "noauth" },
    },
  };
}

function itemNegativoTokenInvalido() {
  return {
    name: "POST /token credenciales inválidas — 401",
    event: [
      {
        listen: "test",
        script: {
          type: "text/javascript",
          exec: ['pm.test("El emisor rechaza credenciales inválidas", () => pm.response.to.have.status(401));'],
        },
      },
    ],
    request: {
      method: "POST",
      header: [{ key: "Content-Type", value: "application/x-www-form-urlencoded", type: "text" }],
      body: {
        mode: "urlencoded",
        urlencoded: [
          { key: "grant_type", value: "client_credentials", type: "text" },
          { key: "client_id", value: "cliente-inexistente", type: "text" },
          { key: "client_secret", value: "secreto-inexistente", type: "text" },
        ],
      },
      url: {
        raw: "{{gatewayUrl}}/token",
        host: ["{{gatewayUrl}}"],
        path: ["token"],
      },
      description: "Comprueba el rechazo del emisor con `401 invalid_client`. No depende de las credenciales del entorno.",
      auth: { type: "noauth" },
    },
  };
}

function itemNegativoRutaInexistente() {
  return {
    name: "GET /ruta-inexistente — 404 del gateway",
    event: [
      {
        listen: "test",
        script: {
          type: "text/javascript",
          exec: [
            'pm.test("KrakenD no conoce la ruta", () => pm.response.to.have.status(404));',
            'pm.test("El 404 es el de KrakenD", () => pm.expect((pm.response.text() || "").trim()).to.include("404 page not found"));',
          ],
        },
      },
    ],
    request: {
      method: "GET",
      header: [],
      url: {
        raw: "{{gatewayUrl}}/ruta-inexistente",
        host: ["{{gatewayUrl}}"],
        path: ["ruta-inexistente"],
      },
      description: "Comprueba el 404 propio de KrakenD cuando ninguna ruta coincide. Es un 404 sin cuerpo JSON, distinto del 404 de negocio de los servicios.",
      auth: { type: "noauth" },
    },
  };
}

// ---------------------------------------------------------------------------
// Lectura de contratos y armado de rutas
// ---------------------------------------------------------------------------

if (!fs.existsSync(contratosDir)) {
  console.error(`No existe la carpeta de contratos: ${contratosDir}`);
  console.error("Pasa --contratos <ruta> o define CONTRATOS_DIR.");
  process.exit(1);
}

const archivos = fs.readdirSync(contratosDir).filter((archivo) => /\.ya?ml$/.test(archivo)).sort();
if (archivos.length === 0) {
  console.error(`No hay contratos .yaml/.yml en ${contratosDir}`);
  process.exit(1);
}

const servicios = archivos
  .map((archivo) => {
    const nombre = path.basename(archivo, path.extname(archivo));
    const doc = YAML.parse(fs.readFileSync(path.join(contratosDir, archivo), "utf8"));
    return { nombre, archivo, doc };
  })
  .sort((a, b) => {
    const ia = ORDEN_SERVICIOS.indexOf(a.nombre);
    const ib = ORDEN_SERVICIOS.indexOf(b.nombre);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return a.nombre.localeCompare(b.nombre);
  });

const prefijadas = new Map();
const alias = new Map();
const internas = [];
for (const servicio of servicios) {
  prefijadas.set(servicio.nombre, []);
  alias.set(servicio.nombre, []);
}

for (const servicio of servicios) {
  for (const [rutaContrato, item] of Object.entries(servicio.doc.paths)) {
    for (const metodo of METODOS.filter((m) => item[m])) {
      const op = item[metodo];
      const interna = rutaContrato.startsWith("/interno/");
      if (interna) {
        // La solicitud de trazados usa un JWT de servicio y se cuenta aparte.
        // despliegues cuyo gateway sí la expone.
        if (servicio.nombre === "rutas-mid" && rutaContrato === "/interno/trazados" && metodo === "post") {
          internas.push(rutaBase(servicio.doc, servicio.nombre, rutaContrato, metodo, op, "prefijada"));
        }
        continue;
      }
      prefijadas.get(servicio.nombre).push(rutaBase(servicio.doc, servicio.nombre, rutaContrato, metodo, op, "prefijada"));
      if (incluirAlias && rutaContrato !== "/health") {
        alias.get(servicio.nombre).push(rutaBase(servicio.doc, servicio.nombre, rutaContrato, metodo, op, "alias"));
      }
    }
  }

  // Los contratos de Reservas documentan /health fuera de paths; el generador
  // del gateway lo agrega igual para los dos servicios.
  if (servicio.nombre.startsWith("reservas-") && !servicio.doc.paths["/health"]) {
    const op = {
      operationId: "health",
      summary: "Comprueba que el servicio responde",
      responses: { 200: { description: "Servicio activo" } },
    };
    prefijadas.get(servicio.nombre).push(rutaBase(servicio.doc, servicio.nombre, "/health", "get", op, "prefijada", true));
  }
}

const ordenar = (rutas) =>
  rutas.sort((a, b) => {
    if (a.rutaContrato === "/health" && b.rutaContrato !== "/health") return -1;
    if (b.rutaContrato === "/health" && a.rutaContrato !== "/health") return 1;
    if (a.rutaContrato !== b.rutaContrato) return a.rutaContrato.localeCompare(b.rutaContrato);
    return ORDEN_METODO[a.metodo.toUpperCase()] - ORDEN_METODO[b.metodo.toUpperCase()];
  });

for (const rutas of prefijadas.values()) ordenar(rutas);
for (const rutas of alias.values()) ordenar(rutas);
ordenar(internas);

const totalPrefijadas = [...prefijadas.values()].reduce((n, rutas) => n + rutas.length, 0);
const totalAlias = [...alias.values()].reduce((n, rutas) => n + rutas.length, 0);
const totalInternas = internas.length;
const totalRutasLocales = totalPrefijadas + totalAlias + 2;
// POST /rutas se repite en la carpeta prefijada y en los alias para mostrar
// las dos formas de publicar: trazado manual y generación automática.
const variantesCreacion = incluirAlias ? 2 : 1;
const totalPeticionesPrincipales = totalRutasLocales + 3 + variantesCreacion;
const totalPeticiones = totalPeticionesPrincipales + 1 + totalInternas;

// ---------------------------------------------------------------------------
// Colección
// ---------------------------------------------------------------------------

const carpetasServicio = [...prefijadas.entries()].map(([nombre, rutas], indice) => {
  const peticiones = rutas.length + (rutas.some((r) => r.metodo === "post" && r.op.operationId === "crearRuta") ? 1 : 0);
  const nota = nombre === "rutas-crud"
    ? " `POST /rutas` aparece dos veces para documentar la publicación con `trazado` manual y con `generarTrazado: true`."
    : "";
  return {
    name: `${String(indice + 1).padStart(2, "0")}. ${TITULOS[nombre] || nombre}`,
    description: `Rutas con prefijo \`/${nombre}\` del gateway. ${peticiones} peticiones.${nota}`,
    item: itemsDeRuta(rutas),
  };
});

const carpetasAlias = [...alias.entries()]
  .filter(([, rutas]) => rutas.length > 0)
  .map(([nombre, rutas]) => {
    const peticiones = rutas.length + (rutas.some((r) => r.metodo === "post" && r.op.operationId === "crearRuta") ? 1 : 0);
    const description = nombre === "rutas-crud"
      ? `${rutas.length} rutas sin prefijo en ${peticiones} peticiones. Solo existen con la configuración local del gateway (\`--runtime\`). \`POST /rutas\` también tiene las dos variantes de creación.`
      : `${rutas.length} alias sin prefijo. Solo existen con la configuración local del gateway (\`--runtime\`).`;
    return {
      name: TITULOS[nombre] || nombre,
      description,
      item: itemsDeRuta(rutas),
    };
  });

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
  "if (!pm.collectionVariables.get('token')) {",
  "  console.warn('Sin token todavía: ejecuta primero POST /token en 00. Gateway y autenticación.');",
  "}",
];

const testCollection = [
  "// Distingue el 404 propio de KrakenD (ruta desconocida) del 404 de un",
  "// servicio. El de KrakenD es texto plano con '404 page not found'; un",
  "// servicio puede devolver JSON o incluso su propio HTML.",
  "const codigo = pm.response.code;",
  "const cuerpo = (pm.response.text() || '').trim();",
  "const esInterna = (pm.info.requestName || '').includes('/interno/trazados');",
  "const esRutaInexistente = (pm.info.requestName || '').includes('ruta-inexistente');",
  "const es404KrakenD = codigo === 404 && cuerpo.startsWith('404 page not found');",
  "pm.test('El gateway resolvió la ruta (no es un 404 de KrakenD)', function () {",
  "  if (!esInterna && !esRutaInexistente && es404KrakenD) {",
  "    pm.expect.fail('KrakenD no conoce esta ruta. Revisa el prefijo o el alias.');",
  "  } else {",
  "    pm.expect(true).to.be.true;",
  "  }",
  "});",
  "pm.test('La respuesta llegó en menos de 10 s', function () {",
  "  pm.expect(pm.response.responseTime).to.be.below(10000);",
  "});",
];

const coleccion = {
  info: {
    _postman_id: "b9f4f6a1-5a7e-4f4e-9d1a-6f5c3b2a1d10",
    name: "Súbete — Gateway del clúster",
    description: [
      "Colección para recorrer **todas las rutas posibles del gateway** del clúster Súbete (KrakenD).",
      "",
      `Cubre ${totalPrefijadas} rutas prefijadas (${servicios.length} contratos, más las dos rutas de salud de Reservas; la operación de trazados se cuenta aparte en la carpeta 98), ${totalAlias} alias locales del modo \`--runtime\`, \`POST /token\` y \`GET /__health\`: **${totalRutasLocales} rutas únicas** (más la interna de la carpeta 98). La colección tiene ${totalPeticionesPrincipales} peticiones principales (las ${totalRutasLocales} rutas, ${variantesCreacion} variantes de creación y 3 comprobaciones negativas) y 2 peticiones opcionales en la carpeta 98: **${totalPeticiones} peticiones** en total.`,
      "",
      "### Publicar una ruta: dos modos",
      "- **Con trazado propio:** envía `trazado` (un `LineString`) y omite `generarTrazado`, o envíalo en `false`.",
      "- **Con trazado automático:** omite `trazado` y envía `generarTrazado: true`. El CRUD pide un token de servicio al emisor (`rutas-crud`, alcance `rutas:trazados`) y llama al MID por KrakenD; el MID genera el `LineString` con openrouteservice.",
      "- Cada carpeta de Rutas incluye las dos variantes de `POST /rutas` (prefijada y alias). Sin `ORS_API_KEY` el modo automático responde `503`; un trayecto imposible responde `422`.",
      "",
      "### Cómo usarla",
      "1. Importa `trip-forge-gateway.postman_collection.json` y `trip-forge-gateway-local.postman_environment.json`.",
      "2. Selecciona el entorno **Súbete — Gateway local** y cambia `clientSecret` por el valor de `DEMO_SECRET` de tu `.env.cluster`.",
      "3. Ejecuta **00. Gateway y autenticación → POST /token**. El script guarda el JWT en `{{token}}`.",
      "4. Recorre las carpetas de servicios. Las peticiones de creación capturan `{{rutaId}}`, `{{perfilId}}`, `{{reservaId}}` e `{{idOperacion}}` para las siguientes.",
      "",
      "### Convenciones",
      "- `{{gatewayUrl}}` por defecto es `http://127.0.0.1:8080`; cámbialo si usas Azure u otro host.",
      "- Las rutas protegidas usan `Authorization: Bearer {{token}}`; las públicas están en `noauth`.",
      "- Los alias de **07. Alias directos** solo existen con la configuración local del gateway (`--runtime` o `configurar-local.js`). En la configuración base usa la ruta prefijada equivalente.",
      "- `POST /rutas-mid/interno/trazados` es la operación interna: el CRUD pide el alcance `rutas:trazados` al emisor y la usa al publicar con `generarTrazado: true`; la carpeta 98 permite probarla por separado con el cliente `rutas-crud` (`RUTAS_CRUD_SECRET`).",
      "- El `404` propio de KrakenD es texto plano (`404 page not found`); el de un servicio puede traer JSON o su propio HTML.",
      "",
      "La colección se genera desde los contratos con `npm run generar` en esta carpeta; `npm run verificar` comprueba la cobertura contra los mismos contratos.",
    ].join("\n"),
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  },
  auth: {
    type: "bearer",
    bearer: [{ key: "token", value: "{{token}}", type: "string" }],
  },
  event: [
    { listen: "prerequest", script: { type: "text/javascript", exec: preRequest } },
    { listen: "test", script: { type: "text/javascript", exec: testCollection } },
  ],
  variable: [
    { key: "gatewayUrl", value: "http://127.0.0.1:8080", type: "string" },
    { key: "token", value: "", type: "string" },
    { key: "tokenExpiraEn", value: "0", type: "string" },
    { key: "tokenTrazados", value: "", type: "string" },
    { key: "tokenTrazadosExpiraEn", value: "0", type: "string" },
    { key: "manana", value: "", type: "string" },
    { key: "enUnaSemana", value: "", type: "string" },
    { key: "salidaRuta", value: "", type: "string" },
    { key: "salidaRutaEditada", value: "", type: "string" },
    { key: "perfilId", value: "usr-12", type: "string" },
    { key: "rutaId", value: "ruta-0001", type: "string" },
    { key: "rutaIdPropia", value: "ruta-0013", type: "string" },
    { key: "reservaId", value: "res-0001", type: "string" },
    { key: "idOperacion", value: "00000000-0000-4000-8000-000000000001", type: "string" },
  ],
  item: [
    {
      name: "00. Gateway y autenticación",
      description: "Sonda del gateway y emisión de JWT. Ejecuta primero `POST /token` para llenar `{{token}}`.",
      item: [
        itemDeToken("POST /token — Obtener JWT (cliente demo)", "token", "clientId", "clientSecret"),
        itemDeHealthGateway(),
      ],
    },
    ...carpetasServicio,
    {
      name: "07. Alias directos (gateway --runtime)",
      description: [
        "Alias sin prefijo que agrega la configuración local del gateway (`configurar-local.js` o `generar-config.js --runtime`).",
        "",
        "Cada alias apunta al mismo backend que su ruta prefijada. Si usas la configuración base (sin `--runtime`), estas rutas responden 404 y debes usar las de las carpetas 01 a 06.",
      ].join("\n"),
      item: carpetasAlias,
    },
    {
      name: "98. Trazados con token de servicio",
      description: [
        "Operación interna de trazados. El cliente `rutas-crud` pide el alcance `rutas:trazados` al emisor y la llama con ese token.",
        "",
        "No hace falta ejecutar esta carpeta para el flujo normal: al publicar una ruta con `generarTrazado: true`, el CRUD pide su propio token al emisor y llama a esta operación por KrakenD. Úsala para probar el trazado aislado. En el compose local la ruta se publica y el cliente `rutas-crud` se registra con `RUTAS_CRUD_SECRET`; sin `ORS_API_KEY` la respuesta es `503`.",
      ].join("\n"),
      item: [
        itemDeToken("POST /token — Token de servicio (rutas:trazados)", "tokenTrazados", "rutasCrudClientId", "rutasCrudClientSecret", "rutas:trazados"),
        ...internas.map(itemDeRuta),
      ],
    },
    {
      name: "99. Comprobaciones",
      description: "Casos negativos para distinguir un 401/404 del gateway de un error de negocio.",
      item: [itemNegativoSinToken(), itemNegativoTokenInvalido(), itemNegativoRutaInexistente()],
    },
  ],
};

// ---------------------------------------------------------------------------
// Entorno local
// ---------------------------------------------------------------------------

const entorno = {
  id: "e2b3c4d5-6f70-4812-9a3b-4c5d6e7f8091",
  name: "Súbete — Gateway local",
  values: [
    { key: "gatewayUrl", value: "http://127.0.0.1:8080", type: "default", enabled: true },
    { key: "clientId", value: "usr-01", type: "default", enabled: true },
    { key: "clientSecret", value: "CAMBIAR_POR_DEMO_SECRET", type: "secret", enabled: true },
    { key: "rutasCrudClientId", value: "rutas-crud", type: "default", enabled: true },
    { key: "rutasCrudClientSecret", value: "CAMBIAR_POR_RUTAS_CRUD_SECRET", type: "secret", enabled: true },
    { key: "usuarioId", value: "usr-01", type: "default", enabled: true },
    { key: "conductorId", value: "usr-12", type: "default", enabled: true },
  ],
  _postman_variable_scope: "environment",
  _postman_exported_at: new Date().toISOString(),
  _postman_exported_using: "subete-infra/postman/generar-coleccion.mjs",
};

// ---------------------------------------------------------------------------
// Inventario
// ---------------------------------------------------------------------------

function fila(ruta) {
  const metodo = ruta.metodo.toUpperCase();
  const alcance = ruta.scopes.length
    ? ruta.scopes.map((s) => `\`${s}\``).join(", ")
    : ruta.rutaContrato.startsWith("/interno/")
      ? "token de servicio"
      : "pública";
  return `| \`${metodo}\` | \`${ruta.url}\` | ${alcance} |`;
}

const lineasInventario = [
  "# Rutas del gateway",
  "",
  `Generado desde \`${(path.relative(process.cwd(), contratosDir) || contratosDir).split(path.sep).join("/")}\` con las reglas de \`configurar-local.js\` (rutas prefijadas y alias). La operación interna se lista aparte: la configuración local la publica y \`generar-config.js --runtime\` la omite.`,
  "",
  `- **${totalPrefijadas}** rutas prefijadas (incluye las dos rutas de salud de Reservas que agrega el generador; la operación de trazados se cuenta aparte en la carpeta 98).`,
  `- **${totalAlias}** alias sin prefijo del modo local.`,
  "- **2** rutas propias del gateway: `POST /token` y `GET /__health`.",
  `- **${totalRutasLocales} rutas locales principales** en total (sin la interna).`,
  `- **${totalInternas}** ruta interna (\`/interno/\`), publicada por la configuración local y omitida por \`generar-config.js --runtime\`.`,
  "",
  "La colección repite `POST /rutas-crud/rutas` y `POST /rutas` (alias) para documentar las dos formas de publicar: con `trazado` manual o con `generarTrazado: true` para que lo genere el CRUD. El inventario cuenta rutas únicas, no peticiones.",
  "",
  "## Rutas prefijadas",
  "",
  "| Método | Ruta | Alcance |",
  "| --- | --- | --- |",
  ...[...prefijadas.values()].flat().map(fila),
  "",
  "## Alias directos (solo configuración local)",
  "",
  "El gateway base (sin `--runtime`) no expone estos alias. Cada uno equivale a la ruta prefijada del mismo método y operación.",
  "",
  "| Método | Ruta | Alcance |",
  "| --- | --- | --- |",
  ...[...alias.values()].flat().map(fila),
  "",
  "## Rutas propias del gateway",
  "",
  "| Método | Ruta | Alcance |",
  "| --- | --- | --- |",
  "| `POST` | `/token` | pública |",
  "| `GET` | `/__health` | pública |",
  "",
  "## Ruta interna (opcional)",
  "",
  "KrakenD publica solo `POST /rutas-mid/interno/trazados` entre las operaciones internas. El cliente `rutas-crud` pide el alcance `rutas:trazados` al emisor y llama a la operación con ese token. La configuración local (`configurar-local.js`) la registra y el emisor local incluye al cliente `rutas-crud` con `RUTAS_CRUD_SECRET`. La configuración de despliegue con `--runtime` la omite: si el CRUD del clúster usa `GATEWAY_URL`, el gateway debe publicarla para que `generarTrazado` funcione. La colección la deja en la carpeta **98. Trazados con token de servicio**.",
  "",
  "| Método | Ruta | Alcance |",
  "| --- | --- | --- |",
  ...[...internas].map(fila),
  "",
];

// ---------------------------------------------------------------------------
// Escritura
// ---------------------------------------------------------------------------

fs.mkdirSync(path.dirname(salida), { recursive: true });
fs.writeFileSync(salida, `${JSON.stringify(coleccion, null, 2)}\n`, "utf8");
fs.writeFileSync(entornoPath, `${JSON.stringify(entorno, null, 2)}\n`, "utf8");
fs.writeFileSync(inventario, `${lineasInventario.join("\n")}\n`, "utf8");

console.log(`Colección: ${salida}`);
console.log(`Entorno: ${entornoPath}`);
console.log(`Inventario: ${inventario}`);
console.log(`Rutas prefijadas: ${totalPrefijadas}`);
console.log(`Alias: ${totalAlias}`);
console.log(`Rutas locales únicas: ${totalRutasLocales}`);
console.log(`Rutas internas opcionales: ${totalInternas}`);
console.log(`Peticiones en la colección: ${totalPeticiones}`);
