import { createClient } from '@supabase/supabase-js';

import { SUPABASE_URL, SUPABASE_CLAVE, APP_URL } from './config.js';

export { SUPABASE_URL, SUPABASE_CLAVE };

const SOLAPE_MS = 60_000; // se vuelve a bajar el último minuto por si algo se guardó al mismo tiempo
const PAGINA = 1000;

const errorDe = (e) => Object.assign(new Error(e?.message ?? 'Error de Supabase'), {
  codigo: e?.code,
  sinRed: /fetch|network/i.test(e?.message ?? ''),
  // El esquema del servidor todavía no tiene esa tabla (falta correr supabase/esquema.sql actualizado).
  tablaFalta: e?.code === 'PGRST205' || e?.code === '42P01' || /could not find the table|does not exist/i.test(e?.message ?? ''),
});

/** Nube para sync.js, más el inicio de sesión con código por correo. */
export function crearNube(sb = createClient(SUPABASE_URL, SUPABASE_CLAVE, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'mercado-sesion' },
})) {
  const usuario = async () => (await sb.auth.getSession()).data.session?.user ?? null;
  const carpeta = async () => {
    const u = await usuario();
    if (!u) throw errorDe({ message: 'Sin sesión' });
    return u.id;
  };

  return {
    // Cuenta
    async cuenta() {
      const u = await usuario();
      return u ? { email: u.email } : null;
    },
    async conectado() { return Boolean(await usuario()); },
    async entrar(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw errorDe(error);
    },
    /** Si el proyecto pide confirmar el correo, no hay sesión hasta que se toque el enlace. */
    async crearCuenta(email, password) {
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: APP_URL } });
      if (error) throw errorDe(error);
      return { necesitaConfirmar: !data.session };
    },
    async salir() { await sb.auth.signOut(); },
    /** Token de la sesión para llamar a la función que lee fotos. */
    async token() { return (await sb.auth.getSession()).data.session?.access_token ?? null; },

    // Datos
    async subir(tabla, filas) {
      const { error } = await sb.from(tabla).upsert(filas, { onConflict: 'id' });
      if (!error) return { rechazados: [] };
      if (error.code !== '23505') throw errorDe(error);
      // Algún producto repetido: se sube uno por uno y se dejan los rechazados para después de unirlos.
      const rechazados = [];
      for (const f of filas) {
        const { error: e } = await sb.from(tabla).upsert(f, { onConflict: 'id' });
        if (e?.code === '23505') rechazados.push(f.id);
        else if (e) throw errorDe(e);
      }
      return { rechazados };
    },
    async bajar(tabla, desde) {
      const filas = [];
      const minimo = desde ? new Date(new Date(desde).getTime() - SOLAPE_MS).toISOString() : null;
      for (let i = 0; ; i += PAGINA) {
        let q = sb.from(tabla).select('id,datos,actualizado_en,borrado,modificado').order('modificado').order('id');
        if (minimo) q = q.gt('modificado', minimo);
        const { data, error } = await q.range(i, i + PAGINA - 1);
        if (error) throw errorDe(error);
        filas.push(...data);
        if (data.length < PAGINA) break;
      }
      const hasta = filas.reduce((m, f) => (!m || f.modificado > m ? f.modificado : m), desde ?? null);
      return { filas, hasta };
    },
    /** Borra todas las fotos de la carpeta del usuario (las versiones anteriores las subían). */
    async borrarFotos() {
      const dir = await carpeta();
      let total = 0;
      for (;;) {
        const { data, error } = await sb.storage.from('fotos').list(dir, { limit: 100 });
        if (error) throw errorDe(error);
        const rutas = (data ?? []).filter((f) => f.name && f.id !== null).map((f) => `${dir}/${f.name}`);
        if (!rutas.length) return total;
        const { data: borradas, error: e2 } = await sb.storage.from('fotos').remove(rutas);
        if (e2) throw errorDe(e2);
        // Sin permiso, Supabase no da error: solo no borra. Se corta para no quedar en un ciclo.
        if (!borradas?.length) throw new Error('No se pudieron borrar las fotos de la nube');
        total += borradas.length;
      }
    },
  };
}
