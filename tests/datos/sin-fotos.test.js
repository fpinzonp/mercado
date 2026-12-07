import 'fake-indexeddb/auto';
import { test, expect, vi } from 'vitest';
import { abrirDB } from '../../src/datos/db.js';
import { sincronizar } from '../../src/datos/sync.js';
import { exportarRespaldo, importarRespaldo } from '../../src/datos/respaldo.js';
import { pintarPrecio } from '../../src/ui/vista-precio.js';

const hoy = '2026-12-06';
let n = 0;

/** Teléfono con datos de la versión anterior: una oferta con foto guardada. */
async function conFotoVieja() {
  const repo = await abrirDB(`sin-fotos-${n++}`);
  const d1 = await repo.guardarMercado({ id: 'm-d1', nombre: 'D1' });
  const arroz = await repo.guardarProducto({ nombre: 'Arroz', tipoUnidad: 'g' });
  await repo.db.put('fotos', { id: 'f1', datos: new Uint8Array([1, 2]).buffer, tipo: 'image/jpeg' });
  const o = await repo.guardarOferta({ productoId: arroz.id, mercadoId: d1.id, nombreReal: 'Arroz Diana', tamano: 1000, precioNormal: 4500 }, hoy);
  await repo.db.put('ofertas', { ...o, fotoId: 'f1' });
  await repo.db.clear('pendientes');
  return { repo, d1, arroz };
}

function nubeVacia() {
  const tablas = {};
  return {
    borrarFotos: vi.fn(async () => 3),
    subirFoto: vi.fn(),
    bajarFoto: vi.fn(),
    async subir(tabla, filas) { (tablas[tabla] ??= []).push(...filas); return { rechazados: [] }; },
    async bajar() { return { filas: [], hasta: null }; },
    tablas,
  };
}

test('quitarFotos borra las fotos del teléfono y deja las ofertas sin foto, listas para sincronizar', async () => {
  const { repo } = await conFotoVieja();
  await repo.quitarFotos();
  expect(await repo.db.count('fotos')).toBe(0);
  const [o] = await repo.db.getAll('ofertas');
  expect(o.fotoId).toBeUndefined();
  expect(o.precioNormal).toBe(4500);
  expect((await repo.db.getAll('pendientes')).map((p) => p.clave)).toContain(`ofertas:${o.id}`);
});

test('guardar un precio nunca conserva una foto anterior', async () => {
  const { repo, d1, arroz } = await conFotoVieja();
  const o = await repo.guardarOferta({ productoId: arroz.id, mercadoId: d1.id, precioNormal: 4800 }, hoy);
  expect(o.fotoId).toBeUndefined();
  expect(await repo.db.count('fotos')).toBe(0);
});

test('sincronizar borra una vez las fotos de la nube y ya no sube ni baja fotos', async () => {
  const { repo } = await conFotoVieja();
  const nube = nubeVacia();
  expect((await sincronizar(repo, nube)).ok).toBe(true);
  expect(nube.borrarFotos).toHaveBeenCalledTimes(1);
  expect(nube.subirFoto).not.toHaveBeenCalled();
  expect(nube.bajarFoto).not.toHaveBeenCalled();
  expect(nube.tablas.ofertas[0].datos.fotoId).toBeUndefined();
  await sincronizar(repo, nube);
  expect(nube.borrarFotos).toHaveBeenCalledTimes(1);
});

test('si borrar las fotos de la nube falla, se reintenta en la próxima sincronización', async () => {
  const { repo } = await conFotoVieja();
  const nube = nubeVacia();
  nube.borrarFotos.mockRejectedValueOnce(new Error('falló'));
  await sincronizar(repo, nube);
  await sincronizar(repo, nube);
  expect(nube.borrarFotos).toHaveBeenCalledTimes(2);
});

test('el respaldo ya no lleva fotos, y uno viejo con fotos se importa sin ellas', async () => {
  const { repo } = await conFotoVieja();
  const datos = await exportarRespaldo(repo);
  expect(datos.fotos).toBeUndefined();
  expect(datos.ofertas[0].fotoId).toBeUndefined();

  const otro = await abrirDB(`sin-fotos-${n++}`);
  const viejo = { ...datos, ofertas: datos.ofertas.map((o) => ({ ...o, fotoId: 'f1' })), fotos: [{ id: 'f1', tipo: 'image/jpeg', base64: 'AQI=' }] };
  await importarRespaldo(otro, viejo);
  expect(await otro.db.count('fotos')).toBe(0);
  expect((await otro.db.getAll('ofertas'))[0].fotoId).toBeUndefined();
});

test('la foto del producto se lee pero no se guarda', async () => {
  const repo = await abrirDB(`sin-fotos-${n++}`);
  await repo.guardarMercado({ nombre: 'D1', orden: 0 });
  const p = await repo.guardarProducto({ nombre: 'Arroz' });
  const ctx = {
    repo, hoy: () => hoy, ir: vi.fn(), rutaAnterior: '#/lista', reducirImagen: async (f) => f,
    leerProducto: vi.fn(async () => ({ fuente: 'gemini', nombre: 'Arroz Diana', tamano: 500, unidad: 'g' })),
  };
  const raiz = document.createElement('div');
  await pintarPrecio(raiz, ctx, [p.id]);
  const input = raiz.querySelector('#foto');
  Object.defineProperty(input, 'files', { value: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(raiz.querySelector('#nombre').value).toBe('Arroz Diana'));
  const precio = raiz.querySelector('#precio');
  precio.value = '4500';
  precio.dispatchEvent(new Event('input'));
  raiz.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
  await vi.waitFor(() => expect(ctx.ir).toHaveBeenCalled());
  expect(await repo.db.count('fotos')).toBe(0);
  expect((await repo.db.getAll('ofertas'))[0].fotoId).toBeUndefined();
  expect(raiz.querySelector('img')).toBeNull();
});
