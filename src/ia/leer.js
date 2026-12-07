import { leerEtiquetaGemini, leerTagGemini } from './gemini.js';
import { leerTextoLocal } from './ocr.js';
import { detectarTamano } from '../logica/tamano.js';
import { interpretarTag, normalizarTag } from '../logica/tag.js';
import { hoyLocal } from '../logica/fechas.js';

const AVISOS = {
  limite: 'Se acabó el cupo gratis de la IA por ahora (límite de uso); usé la lectura del teléfono.',
  no_configurado: 'La lectura con IA todavía no está activada en el servidor; usé la lectura del teléfono.',
  sin_sesion: 'La lectura con IA no aceptó tu sesión (revisa en Supabase la función leer-foto: apaga «Verify JWT»); usé la lectura del teléfono.',
  respuesta_invalida: 'La IA no entendió la foto; usé la lectura del teléfono.',
  demora: 'La IA se demoró demasiado en responder; usé la lectura del teléfono. Inténtalo de nuevo en un rato.',
  sin_red: 'No hay conexión para usar la IA; usé la lectura del teléfono.',
};
const SIN_DATOS = 'La IA no encontró datos en la foto; probé con la lectura del teléfono.';
const algoLeido = (r) => Boolean(r.nombre || r.precioNormal || r.precioDescuento || r.porcentaje || r.tamano);
const avisoDe = (e) => {
  if (e?.codigo === 'respuesta_invalida' && / 50[03]$/.test(e.message)) {
    return 'Gemini está saturado en este momento; usé la lectura del teléfono. Inténtalo de nuevo en un rato.';
  }
  if (e?.codigo === 'respuesta_invalida' && /\d{3}/.test(e.message)) return `La lectura con IA falló (${e.message}); usé la lectura del teléfono.`;
  return AVISOS[e?.codigo];
};

/**
 * Gemini primero; si falla, Tesseract en el teléfono; si eso falla, manual.
 * @returns {Promise<{fuente:'gemini'|'ocr'|'manual', nombre?, tamano?, unidad?, palabras?, aviso?}>}
 */
export async function leerProducto(blob, { token } = {}, deps = {}) {
  const gemini = deps.gemini ?? leerEtiquetaGemini;
  const ocr = deps.ocr ?? leerTextoLocal;

  let aviso;
  try {
    const r = await gemini(blob, { token });
    return { fuente: 'gemini', ...r };
  } catch (e) {
    aviso = avisoDe(e);
  }

  try {
    const { texto, palabras } = await ocr(blob);
    const t = detectarTamano(texto);
    const r = { fuente: 'ocr', palabras, ...(t ?? {}) };
    if (aviso) r.aviso = aviso;
    return r;
  } catch {
    return { fuente: 'manual', aviso: 'No pude leer la etiqueta; escribe el nombre.' };
  }
}

/**
 * Lee el tag de precio del estante: Gemini, luego el teléfono, luego manual.
 * @returns {Promise<{fuente, precioNormal, precioDescuento, porcentaje, detalle, hasta, tamano, unidad, aviso?}>}
 */
export async function leerTag(blob, { token, hoy = hoyLocal() } = {}, deps = {}) {
  const gemini = deps.gemini ?? leerTagGemini;
  const ocr = deps.ocr ?? leerTextoLocal;

  let aviso;
  try {
    const r = normalizarTag(await gemini(blob, { token }), hoy);
    if (algoLeido(r)) return { fuente: 'gemini', ...r };
    aviso = SIN_DATOS;
  } catch (e) {
    aviso = avisoDe(e);
  }
  try {
    const { texto } = await ocr(blob);
    return { fuente: 'ocr', ...interpretarTag(texto, hoy), ...(aviso ? { aviso } : {}) };
  } catch {
    return { fuente: 'manual', ...normalizarTag(null, hoy), aviso: 'No pude leer el tag; escribe el precio.' };
  }
}
