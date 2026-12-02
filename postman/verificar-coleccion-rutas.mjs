/*
 * Verifica que la colección directa de Rutas cubra todas las operaciones de
 * rutas-crud.yml y rutas-mid.yml, sin rutas de gateway de otros servicios.
 *
 * Uso: node verificar-coleccion-rutas.mjs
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
const coleccionPath = path.resolve(arg("--coleccion", path.join(AQUI, "trip-forge-rutas.postman_collection.json")));
const metodos = ["get", "post", "put", "patch", "delete"];
const normalizar = (p) => p.replace(/\{\{[^}]+\}\}/g, "{}").replace(/\{[^}]+\}/g, "{}");
const clave = (metodo, ruta) => `${metodo.toUpperCase()} ${normalizar(ruta)}`;

if (!fs.existsSync(contratosDir)) {
  console.error(`No existe la carpeta de contratos: ${contratosDir}`);
  process.exit(1);
}
if (!fs.existsSync(coleccionPath)) {
  console.error(`No existe la colección: ${coleccionPath}`);
  process.exit(1);
}

const esperadas = new Set();
for (const archivo of ["rutas-crud.yml", "rutas-mid.yml"]) {
  const servicio = archivo.startsWith("rutas-crud") ? "crud" : "mid";
  const doc = YAML.parse(fs.readFileSync(path.join(contratosDir, archivo), "utf8"));
  for (const [ruta, item] of Object.entries(doc.paths)) {
    for (const metodo of metodos.filter((m) => item[m])) {
      esperadas.add(`${servicio} ${clave(metodo, ruta)}`);
    }
  }
}

const coleccion = JSON.parse(fs.readFileSync(coleccionPath, "utf8"));
const encontradas = new Map();
let peticiones = 0;
let nombresDuplicados = 0;
const nombres = new Set();

function recorrer(items, enComprobaciones = false) {
  for (const item of items) {
    if (item.item) {
      recorrer(item.item, enComprobaciones || item.name?.startsWith("99."));
      continue;
    }
    if (!item.request) continue;
    if (nombres.has(item.name)) {
      console.error(`Nombre duplicado: ${item.name}`);
      nombresDuplicados++;
    }
    nombres.add(item.name);
    if (enComprobaciones) continue;
    const metodo = String(item.request.method || "GET").toUpperCase();
    const segmentos = item.request.url?.path || [];
    const ruta = `/${segmentos.map((s) => normalizar(String(s))).join("/")}`;
    const host = String(item.request.url?.host?.[0] || "");
    const servicio = host.includes("midUrl") ? "mid" : "crud";
    const k = `${servicio} ${metodo} ${ruta}`;
    encontradas.set(k, (encontradas.get(k) || 0) + 1);
    peticiones++;
  }
}
recorrer(coleccion.item || []);

const faltantes = [...esperadas].filter((r) => !encontradas.has(r)).sort();
const sobrantes = [...encontradas.keys()].filter((r) => !esperadas.has(r)).sort();
const duplicadas = [...encontradas.entries()].filter(([, n]) => n > 1).map(([r]) => r).sort();
const variablesDefinidas = new Set([
  ...(coleccion.variable || []).map((v) => v.key),
  "crudUrl",
  "midUrl",
  "clusterSecret",
  "usuarioId",
  "conductorId",
  "rutaId",
  "rutaIdPropia",
  "rutaIdCupos",
  "rutaIdListada",
  "manana",
  "enUnaSemana",
  "salidaRuta",
  "salidaRutaEditada",
]);
const variablesUsadas = new Set([...JSON.stringify(coleccion).matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1]).filter((v) => !v.startsWith("$")));
const variablesFaltantes = [...variablesUsadas].filter((v) => !variablesDefinidas.has(v)).sort();

console.log(`Rutas esperadas (CRUD + MID): ${esperadas.size}`);
console.log(`Peticiones de rutas: ${peticiones}`);
console.log(`Rutas únicas en la colección: ${encontradas.size}`);
console.log(`Variables sin definir: ${variablesFaltantes.length ? variablesFaltantes.join(", ") : "ninguna"}`);

if (faltantes.length) {
  console.error("\nFaltan:");
  for (const r of faltantes) console.error(`  - ${r}`);
  process.exitCode = 1;
}
if (sobrantes.length) {
  console.error("\nSobran (no son rutas de estos contratos):");
  for (const r of sobrantes) console.error(`  - ${r}`);
  process.exitCode = 1;
}
if (variablesFaltantes.length) process.exitCode = 1;
if (nombresDuplicados) process.exitCode = 1;

if (duplicadas.length) {
  console.warn("\nVariantes de creación:");
  for (const r of duplicadas) console.warn(`  - ${r} (se esperaba: trazado manual + generarTrazado)`);
}

if (process.exitCode) {
  console.error("\nLa colección de Rutas NO coincide con los contratos.");
} else {
  console.log("\nOK: la colección cubre todo el CRUD y todo el MID de Rutas, sin sobrantes.");
}
