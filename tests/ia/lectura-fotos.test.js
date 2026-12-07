import { test, expect } from 'vitest';
import { leerTag, leerProducto } from '../../src/ia/leer.js';
import { ErrorIA, leerTagGemini } from '../../src/ia/gemini.js';

const blob = () => new Blob(['x'], { type: 'image/jpeg' });
const ocrVacio = async () => ({ texto: '', palabras: [] });
const ocrPrecio = async () => ({ texto: 'ARROZ DIANA 500 g\n$ 4.500', palabras: ['ARROZ', 'DIANA'] });

test('si el servidor se demora, el error es "demora" (no "sin red")', async () => {
  const lento = (url, { signal }) => new Promise((_, rechazar) => {
    signal.addEventListener('abort', () => rechazar(new DOMException('abortado', 'AbortError')));
  });
  await expect(leerTagGemini(blob(), { token: 't', fetchImpl: lento, espera: 20 }))
    .rejects.toMatchObject({ codigo: 'demora' });
});

test('sin conexión real sigue siendo "sin_red"', async () => {
  const caido = async () => { throw new TypeError('Load failed'); };
  await expect(leerTagGemini(blob(), { token: 't', fetchImpl: caido }))
    .rejects.toMatchObject({ codigo: 'sin_red' });
});

test('la espera por defecto alcanza para los reintentos del servidor (más de 30 s)', async () => {
  let pedida;
  const espia = (url, { signal }) => { pedida = signal; return Promise.resolve({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{}' }] } }] }) }); };
  await leerTagGemini(blob(), { token: 't', fetchImpl: espia });
  expect(pedida).toBeTruthy();
  const fuente = (await import('node:fs')).readFileSync('src/ia/gemini.js', 'utf8');
  const ms = Number(fuente.match(/espera = (\d+)/)[1]);
  expect(ms).toBeGreaterThan(30000);
});

test('tag: si la IA se demora, avisa la causa y usa el teléfono', async () => {
  const r = await leerTag(blob(), { token: 't', hoy: '2026-12-06' }, {
    gemini: async () => { throw new ErrorIA('demora'); },
    ocr: ocrPrecio,
  });
  expect(r.fuente).toBe('ocr');
  expect(r.precioNormal).toBe(4500);
  expect(r.aviso).toMatch(/demoró/i);
});

test('tag: sin conexión, avisa la causa', async () => {
  const r = await leerTag(blob(), { token: 't', hoy: '2026-12-06' }, {
    gemini: async () => { throw new ErrorIA('sin_red'); },
    ocr: ocrVacio,
  });
  expect(r.aviso).toMatch(/conexión/i);
});

test('tag: si la IA responde sin ningún dato, prueba con el teléfono y lo dice', async () => {
  const r = await leerTag(blob(), { token: 't', hoy: '2026-12-06' }, {
    gemini: async () => ({ nombre: null, precioNormal: null, tamano: null }),
    ocr: ocrPrecio,
  });
  expect(r.fuente).toBe('ocr');
  expect(r.precioNormal).toBe(4500);
  expect(r.aviso).toMatch(/IA no encontró/i);
});

test('producto: si la IA se demora, avisa la causa', async () => {
  const r = await leerProducto(blob(), { token: 't' }, {
    gemini: async () => { throw new ErrorIA('demora'); },
    ocr: ocrVacio,
  });
  expect(r.aviso).toMatch(/demoró/i);
});

test('si todos los modelos se cuelgan en el servidor (504), avisa que Gemini está saturado', async () => {
  const r = await leerTag(blob(), { token: 't', hoy: '2026-12-06' }, {
    gemini: async () => { throw new ErrorIA('respuesta_invalida', 'Gemini respondió 504'); },
    ocr: ocrVacio,
  });
  expect(r.aviso).toMatch(/saturado/i);
});
