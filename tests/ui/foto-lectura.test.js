import 'fake-indexeddb/auto';
import { test, expect, vi } from 'vitest';
import { abrirDB } from '../../src/datos/db.js';
import { pintarPrecio } from '../../src/ui/vista-precio.js';

const hoy = '2026-12-06';
let n = 0;
const vacio = { nombre: null, precioNormal: null, precioDescuento: null, porcentaje: null, detalle: null, hasta: null, tamano: null, unidad: null };

function subir(raiz, sel) {
  const input = raiz.querySelector(sel);
  Object.defineProperty(input, 'files', { value: [new File(['x'], 'foto.jpg', { type: 'image/jpeg' })] });
  input.dispatchEvent(new Event('change'));
}

async function pantalla(extra = {}) {
  const repo = await abrirDB(`ui-foto-lectura-${n++}`);
  await repo.guardarMercado({ nombre: 'D1', orden: 0 });
  const p = await repo.guardarProducto({ nombre: 'Arroz' });
  const reducirImagen = vi.fn(async (f, lado) => new Blob([`lado-${lado ?? 800}`], { type: 'image/jpeg' }));
  const ctx = { repo, hoy: () => hoy, ir: vi.fn(), rutaAnterior: '#/lista', reducirImagen, ...extra };
  const raiz = document.createElement('div');
  await pintarPrecio(raiz, ctx, [p.id]);
  return { raiz, ctx, reducirImagen };
}

test('la foto del tag va a la IA en alta resolución (1600 px)', async () => {
  const leerTag = vi.fn(async () => ({ fuente: 'gemini', ...vacio, precioNormal: 4500 }));
  const { raiz, reducirImagen } = await pantalla({ leerTag });
  subir(raiz, '#foto-tag');
  await vi.waitFor(() => expect(leerTag).toHaveBeenCalled());
  expect(reducirImagen).toHaveBeenCalledWith(expect.anything(), 1600, expect.any(Number));
  expect(await leerTag.mock.calls[0][0].text()).toBe('lado-1600');
});

test('la foto del producto va a la IA en alta resolución y no se guarda', async () => {
  const leerProducto = vi.fn(async () => ({ fuente: 'gemini', nombre: 'Arroz Diana', tamano: 500, unidad: 'g' }));
  const { raiz, reducirImagen } = await pantalla({ leerProducto });
  subir(raiz, '#foto');
  await vi.waitFor(() => expect(leerProducto).toHaveBeenCalled());
  expect(await leerProducto.mock.calls[0][0].text()).toBe('lado-1600');
  expect(reducirImagen.mock.calls.every(([, lado]) => lado === 1600)).toBe(true);
});

test('si la foto del tag no dio ningún dato, lo dice claro y explica cómo tomarla', async () => {
  const leerTag = vi.fn(async () => ({ fuente: 'ocr', ...vacio, aviso: 'La IA no encontró datos en la foto; probé con la lectura del teléfono.' }));
  const { raiz } = await pantalla({ leerTag });
  subir(raiz, '#foto-tag');
  const estado = raiz.querySelector('.leyendo');
  await vi.waitFor(() => expect(estado.textContent).toMatch(/No pude leer datos/));
  expect(estado.textContent).toMatch(/IA no encontró/);
  expect(estado.textContent).toMatch(/acércate/i);
  expect(estado.classList.contains('alerta')).toBe(true);
});

test('cuando sí lee, dice quién lo leyó (IA o teléfono)', async () => {
  const leerTag = vi.fn(async () => ({ fuente: 'gemini', ...vacio, precioNormal: 4500, tamano: 500, unidad: 'g', nombre: 'Arroz Diana' }));
  const { raiz } = await pantalla({ leerTag });
  subir(raiz, '#foto-tag');
  await vi.waitFor(() => expect(raiz.querySelector('#precio').value).toBe('4.500'));
  expect(raiz.querySelector('.leyendo').textContent).toMatch(/Leído con IA/);
});

test('la ayuda sugiere acercarse al tag', async () => {
  const { raiz } = await pantalla();
  expect(raiz.textContent).toMatch(/que el tag llene la foto/);
});
