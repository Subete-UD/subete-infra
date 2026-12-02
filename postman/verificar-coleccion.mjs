/*
 * Comprueba que la colección contiene exactamente las rutas que genera el
 * gateway para los contratos del clúster.
 *
 * Uso: node verificar-coleccion.mjs [--contratos <dir>] [--coleccion <archivo>]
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
const coleccionPath = path.resolve(arg("--coleccion", path.join(AQUI, "trip-forge-gateway.postman_collection.json")));

if (!fs.existsSync(coleccionPath)) {
  console.error(`No existe la colección: ${coleccionPath}`);
  process.exit(1);
}
if (!fs.existsSync(contratosDir)) {
  console.error(`No existe la carpeta de contratos: ${contratosDir}`);
  process.exit(1);
}

const METODOS = ["get", "post", "put", "patch", "delete"];
const normalizarPath = (p) => p.replace(/\{\{[^}]+\}\}/g, "{}").replace(/\{[^}]+\}/g, "{}");
const rutas = (metodo, ruta) => `${metodo.toUpperCase()} ${normalizarPath(ruta)}`;

// 1. Rutas esperadas: las mismas reglas que configurar-local.js (compose local).
//    Las rutas /interno/ no se exponen; la operación de trazados se valida aparte
//    en la carpeta opcional 98.
const esperadas = new Set();
const internas = new Set();
const archivos = fs.readdirSync(contratosDir).filter((archivo) => /\.ya?ml$/.test(archivo)).sort();
for (const archivo of archivos) {
  const servicio = path.basename(archivo, path.extname(archivo));
  const doc = YAML.parse(fs.readFileSync(path.join(contratosDir, archivo), "utf8"));
  for (const [ruta, item] of Object.entries(doc.paths)) {
    for (const metodo of METODOS.filter((m) => item[m])) {
      if (ruta.startsWith("/interno/")) {
        if (servicio === "rutas-mid" && ruta === "/interno/trazados" && metodo === "post") {
          internas.add(rutas(metodo, `/${servicio}${ruta}`));
        }
        continue;
      }
      esperadas.add(rutas(metodo, `/${servicio}${ruta}`));
      if (ruta !== "/health") esperadas.add(rutas(metodo, ruta));
    }
  }
  if (servicio.startsWith("reservas-") && !doc.paths["/health"]) {
    esperadas.add(rutas("get", `/${servicio}/health`));
  }
}
esperadas.add(rutas("post", "/token"));
esperadas.add(rutas("get", "/__health"));

// 2. Rutas de la colección. Las carpetas 98 y 99 no son rutas locales:
//    98 es la operación interna opcional y 99 son comprobaciones negativas.
const coleccion = JSON.parse(fs.readFileSync(coleccionPath, "utf8"));
const encontradas = new Map();
const encontradasOpcionales = new Set();
const variantesCreacion = new Map();
const nombres = new Set();
let peticionesCubiertas = 0;

function leerCuerpo(item) {
  try {
    return JSON.parse(item.request.body?.raw || "null");
  } catch {
    return null;
  }
}

function recorrer(items, dentroDeComprobaciones = false, dentroDeOpcionales = false) {
  for (const item of items) {
    if (Array.isArray(item.item)) {
      const esComprobaciones = item.name?.startsWith("99.");
      const esOpcional = item.name?.startsWith("98.");
      recorrer(item.item, dentroDeComprobaciones || esComprobaciones, dentroDeOpcionales || esOpcional);
      continue;
    }
    if (!item.request) continue;
    if (nombres.has(item.name)) {
      console.error(`Nombre duplicado en la colección: ${item.name}`);
      process.exitCode = 1;
    }
    nombres.add(item.name);
    if (dentroDeComprobaciones) continue;
    const metodo = String(item.request.method || "GET").toUpperCase();
    const segmentos = item.request.url?.path || [];
    const ruta = `/${segmentos.map((s) => normalizarPath(String(s))).join("/")}`;
    const clave = `${metodo} ${ruta}`;
    if (dentroDeOpcionales) {
      encontradasOpcionales.add(clave);
      continue;
    }
    encontradas.set(clave, (encontradas.get(clave) || 0) + 1);
    if (metodo === "POST" && (ruta === "/rutas-crud/rutas" || ruta === "/rutas")) {
      const cuerpo = leerCuerpo(item);
      const variantes = variantesCreacion.get(clave) || { manual: false, automatica: false };
      if (cuerpo?.generarTrazado === true && cuerpo.trazado === undefined) variantes.automatica = true;
      else if (cuerpo?.trazado) variantes.manual = true;
      variantesCreacion.set(clave, variantes);
    }
    peticionesCubiertas += 1;
  }
}
recorrer(coleccion.item || []);

const faltantes = [...esperadas].filter((ruta) => !encontradas.has(ruta)).sort();
const sobrantes = [...encontradas.keys()].filter((ruta) => !esperadas.has(ruta)).sort();
const duplicadasEsperadas = new Set(["POST /rutas-crud/rutas", "POST /rutas"]);
const duplicadas = [...encontradas.entries()].filter(([, n]) => n > 1);
const duplicadasInesperadas = duplicadas.filter(([ruta]) => !duplicadasEsperadas.has(ruta));
const crearConVariantes = [...encontradas.keys()].filter((ruta) => duplicadasEsperadas.has(ruta));
const variantesFaltantes = crearConVariantes
  .map((ruta) => ({ ruta, variantes: variantesCreacion.get(ruta) || {} }))
  .filter(({ variantes }) => !variantes.manual || !variantes.automatica);
const internasFaltantes = [...internas].filter((ruta) => !encontradasOpcionales.has(ruta)).sort();

console.log(`Contratos: ${archivos.length}`);
console.log(`Rutas locales esperadas: ${esperadas.size}`);
console.log(`Peticiones locales cubiertas: ${peticionesCubiertas}`);
console.log(`Rutas locales únicas en la colección: ${encontradas.size}`);
console.log(`Rutas internas opcionales: ${internas.size}`);
for (const [ruta, v] of variantesCreacion) {
  console.log(`Variantes de ${ruta}: manual=${v.manual ? "sí" : "no"}, automática=${v.automatica ? "sí" : "no"}`);
}

if (faltantes.length) {
  console.error("\nFaltan en la colección:");
  for (const ruta of faltantes) console.error(`  - ${ruta}`);
  process.exitCode = 1;
}
if (sobrantes.length) {
  console.error("\nSobran en la colección (no existen en el gateway):");
  for (const ruta of sobrantes) console.error(`  - ${ruta}`);
  process.exitCode = 1;
}
if (duplicadas.length) {
  console.warn("\nPeticiones repetidas:");
  for (const [ruta, n] of duplicadas) {
    const esperada = duplicadasEsperadas.has(ruta);
    console.warn(`  - ${ruta} (${n})${esperada ? " — variantes de creación" : ""}`);
  }
}
if (duplicadasInesperadas.length) {
  console.error("\nRutas repetidas sin ser las dos variantes de creación:");
  for (const [ruta] of duplicadasInesperadas) console.error(`  - ${ruta}`);
  process.exitCode = 1;
}
if (variantesFaltantes.length) {
  console.error("\nFaltan variantes de creación (con trazado manual y con generarTrazado):");
  for (const { ruta, variantes } of variantesFaltantes) {
    const tiene = [variantes.manual ? "manual" : null, variantes.automatica ? "automática" : null].filter(Boolean);
    console.error(`  - ${ruta}: ${tiene.length ? `solo ${tiene.join(" y ")}` : "ninguna"}`);
  }
  process.exitCode = 1;
}
if (internasFaltantes.length) {
  console.error("\nFaltan rutas internas en la carpeta opcional 98:");
  for (const ruta of internasFaltantes) console.error(`  - ${ruta}`);
  process.exitCode = 1;
}

if (process.exitCode) {
  console.error("\nLa colección NO coincide con los contratos.");
} else {
  console.log("\nOK: la colección cubre todas las rutas del gateway y no sobra ninguna.");
}
