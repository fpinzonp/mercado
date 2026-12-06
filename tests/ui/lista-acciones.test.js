import 'fake-indexeddb/auto';
import { test, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { abrirDB } from '../../src/datos/db.js';
import { pintarLista } from '../../src/ui/vista-lista.js';

const hoy = '2026-12-05';
let n = 0;
const botones = (nodo, texto) => [...nodo.querySelectorAll('button')].filter((b) => b.textContent === texto);

afterEach(() => document.querySelectorAll('.hoja-fondo').forEach((f) => f.remove()));

async function listaLarga(cuantos = 30) {
  const repo = await abrirDB(`ui-lista-acciones-${n++}`);
  await repo.guardarMercado({ nombre: 'D1', orden: 0 });
  for (let i = 0; i < cuantos; i++) {
    const p = await repo.guardarProducto({ nombre: `Producto ${i + 1}` });
    await repo.guardarItem({ productoId: p.id });
  }
  const ctx = { repo, hoy: () => hoy, ir: vi.fn(), refrescar: vi.fn() };
  const raiz = document.createElement('main');
  document.body.append(raiz);
  await pintarLista(raiz, ctx);
  return { repo, ctx, raiz };
}

test('con 30 productos, "Nueva lista" está arriba, antes de los productos', async () => {
  const { raiz } = await listaLarga();
  const [nueva] = botones(raiz, 'Nueva lista');
  expect(nueva).toBeTruthy();
  expect(nueva.closest('.cabeza-lista')).toBeTruthy();
  const items = raiz.querySelector('ul.items');
  expect(nueva.compareDocumentPosition(items) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  raiz.remove();
});

test('con 30 productos hay un solo "Agregar producto", en la barra fija, y lleva a Agregar', async () => {
  const { raiz, ctx } = await listaLarga();
  const agregar = botones(raiz, 'Agregar producto');
  expect(agregar).toHaveLength(1);
  expect(agregar[0].closest('.agregar-fijo')).toBeTruthy();
  agregar[0].click();
  expect(ctx.ir).toHaveBeenCalledWith('#/agregar');
  raiz.remove();
});

test('"Nueva lista" de arriba pide confirmación y no borra nada hasta elegir', async () => {
  const { raiz, repo } = await listaLarga(3);
  botones(raiz, 'Nueva lista')[0].click();
  const hoja = document.querySelector('.hoja');
  expect(hoja.textContent).toContain('Vaciar la lista');
  expect(await repo.listarItems()).toHaveLength(3);
  botones(hoja, 'Vaciar la lista')[0].click();
  await vi.waitFor(async () => expect(await repo.listarItems()).toHaveLength(0));
  raiz.remove();
});

test('la barra de Agregar se queda pegada abajo sin tapar el último producto ni la barra de navegación', () => {
  const css = readFileSync('src/ui/estilos.css', 'utf8');
  const regla = css.match(/\.agregar-fijo\s*\{([^}]*)\}/)?.[1] ?? '';
  // sticky (no fixed): ocupa su lugar al final, así el último producto siempre se puede ver completo
  expect(regla).toMatch(/position:\s*sticky/);
  expect(regla).toMatch(/bottom:\s*calc\(56px \+ env\(safe-area-inset-bottom\)\)/);
  // el aviso de "Deshacer" no debe quedar encima de la barra
  expect(css).toMatch(/body\[data-vista='lista'\] \.toast\s*\{[^}]*bottom:/);
});
