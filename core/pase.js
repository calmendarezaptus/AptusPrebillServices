import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import axios from 'axios';
import AuthService from './AuthService.js';
import { isValidOrganizationId, sendError } from './http.js';
import { crearFuentePermisos, esAdministrador, pantallasVisibles, permisosDelRol, rutaPermitida, TABLA_FIJA } from './permisos.js';
import { perfilPorOmision } from './perfil.js';
import { EXCEPCIONES_PERFIL } from './excepciones.js';

// "Entrar con Zoho" (docs/DISENO_AUTH_ZOHO.md). El pase lo firma solo aptus_settings_services (/auth/callback)
// con su llave privada Ed25519; aquí solo están las llaves públicas, así que ninguna función puede fabricar pases.
// Formato: base64url(JSON del payload) + '.' + base64url(firma Ed25519 del primer segmento).
export const LLAVES_PUBLICAS = {
    k1: 'MCowBQYDK2VwAyEAgz7n7ZVUbwsYeT6ySbAKqc6pxqsLuyxwUDLSZEiO8Ig=',
};
export const VIGENCIA_PASE_S = 8 * 3600;
export const ENCABEZADO_PASE = 'x-aptus-pase';
const PERTENENCIA_MS = 10 * 60 * 1000;
const MODOS = new Set(['apagado', 'observar', 'exigir']);
export const MODO_POR_OMISION = 'exigir';
// Modo de "Entrar con Zoho" de cada despacho: sale del perfil de su instancia (perfil.entrar_con_zoho, en
// /config-despacho; src/perfil.js). Sin dato (o si el perfil no responde), exigir: el estándar para todos los
// despachos es entrar con Zoho (Carlos, 2026-12-23); el perfil solo pone excepciones. Si el perfil no trae el dato,
// se usa src/excepciones.js (datos, no código). Ningún despacho está escrito en el código.
//   APTUS_AUTH_MODO=apagado: interruptor general, apaga todos.
//   APTUS_AUTH_ORGS (si la función lo define): reemplaza al perfil con el esquema anterior: esas organizaciones en
//   APTUS_AUTH_MODO (observar por omisión) y exigir solo en APTUS_AUTH_EXIGIR_ORGS. Sirve para pruebas o emergencias.
const lista = v => String(v ?? '').split(',').map(x => x.trim()).filter(Boolean);
const conLista = orgs => lista(orgs).length > 0;
export function modoDe(org, { modo = process.env.APTUS_AUTH_MODO, orgs = process.env.APTUS_AUTH_ORGS, perfil = null, excepciones = EXCEPCIONES_PERFIL } = {}) {
    if (modo === 'apagado') return 'apagado';
    if (conLista(orgs)) {
        const activas = lista(orgs);
        if (!activas.includes('*') && !activas.includes(org)) return 'apagado';
        return MODOS.has(modo) ? modo : 'observar';
    }
    if (MODOS.has(perfil?.entrar_con_zoho)) return perfil.entrar_con_zoho;
    const excepcion = excepciones?.[org]?.entrar_con_zoho;
    return MODOS.has(excepcion) ? excepcion : MODO_POR_OMISION;
}
// Igual, leyendo el perfil de la instancia (con caché). Si no hay lista en el entorno, consulta el perfil.
export async function modoDeOrg(org, { modo = process.env.APTUS_AUTH_MODO, orgs = process.env.APTUS_AUTH_ORGS, perfil: perfilDe = perfilPorOmision, req = null } = {}) {
    const perfil = conLista(orgs) || modo === 'apagado' ? null : await perfilDe(org, req).catch(() => null);
    return modoDe(org, { modo, orgs, perfil });
}

const b64url = buffer => Buffer.from(buffer).toString('base64url');
const llavePublica = kid => LLAVES_PUBLICAS[kid]
    ? crypto.createPublicKey({ key: Buffer.from(LLAVES_PUBLICAS[kid], 'base64'), format: 'der', type: 'spki' })
    : null;

// Solo la usa /auth/callback. `privada`: PKCS8 DER en base64 (APTUS_PASE_PRIVADA).
export function firmarPase(datos, { privada, kid, ahora = Date.now() }) {
    const iat = Math.floor(ahora / 1000);
    const payload = { v: 1, kid, ...datos, iat, exp: iat + VIGENCIA_PASE_S, jti: crypto.randomBytes(9).toString('base64url') };
    const cuerpo = b64url(JSON.stringify(payload));
    const llave = crypto.createPrivateKey({ key: Buffer.from(privada, 'base64'), format: 'der', type: 'pkcs8' });
    return `${cuerpo}.${b64url(crypto.sign(null, Buffer.from(cuerpo), llave))}`;
}

// { ok: true, pase } o { ok: false, motivo }. Nunca lanza.
export function leerPase(texto, { ahora = Date.now() } = {}) {
    if (typeof texto !== 'string' || texto.length > 2048) return { ok: false, motivo: 'formato' };
    const partes = texto.split('.');
    if (partes.length !== 2) return { ok: false, motivo: 'formato' };
    let pase;
    try { pase = JSON.parse(Buffer.from(partes[0], 'base64url').toString('utf8')); } catch { return { ok: false, motivo: 'formato' }; }
    if (!pase || typeof pase !== 'object' || pase.v !== 1) return { ok: false, motivo: 'formato' };
    const llave = llavePublica(pase.kid);
    if (!llave) return { ok: false, motivo: 'llave' };
    let valida = false;
    try { valida = crypto.verify(null, Buffer.from(partes[0]), llave, Buffer.from(partes[1], 'base64url')); } catch { valida = false; }
    if (!valida) return { ok: false, motivo: 'firma' };
    if (!isValidOrganizationId(pase.org) || typeof pase.uid !== 'string' || !/^\d{1,25}$/.test(pase.uid)) return { ok: false, motivo: 'formato' };
    if (!Number.isFinite(pase.exp) || pase.exp * 1000 <= ahora) return { ok: false, motivo: 'vencido' };
    return { ok: true, pase };
}

// ── Usuario de la llamada en curso (lo leen PrebillApiClient y /auth/yo) ──
const contexto = new AsyncLocalStorage();
export const usuarioActual = () => contexto.getStore()?.usuario ?? null;
export function encabezadosUsuario(usuario = usuarioActual()) {
    if (!usuario) return {};
    return {
        'X-Aptus-Usuario-Id': usuario.uid,
        'X-Aptus-Usuario-Email': encodeURIComponent(usuario.email ?? ''),
        'X-Aptus-Usuario-Nombre': encodeURIComponent(usuario.nombre ?? ''),
        'X-Aptus-Usuario-Rol': encodeURIComponent(usuario.rol ?? ''),
        'X-Aptus-Usuario-Rol-Id': String(usuario.rol_id ?? ''),
    };
}

// ¿El usuario sigue activo en el Books de la organización? Lee /users/{uid} con el token de Donatello y lo
// recuerda 10 min en la instancia. Si Books falla se usa el último resultado; sin ninguno, error 503.
const memoria = new Map();
export async function revisarPertenencia(org, uid, { http = axios, auth = new AuthService(org), ahora = Date.now() } = {}) {
    const llave = `${org}_${uid}`;
    const previo = memoria.get(llave);
    if (previo && ahora - previo.en < PERTENENCIA_MS) return previo.activo;
    try {
        const user = await auth.withToken(async token => {
            try {
                const r = await http.get(`https://www.zohoapis.com/books/v3/users/${uid}?organization_id=${org}`, { headers: { Authorization: `Zoho-oauthtoken ${token}` }, timeout: 15000 });
                return r.data?.user ?? null;
            } catch (error) {
                if (error.response?.status === 404) return null;
                throw error;
            }
        });
        const activo = !!user && String(user.user_id) === uid && user.status === 'active';
        memoria.set(llave, { activo, en: ahora });
        return activo;
    } catch {
        if (previo) return previo.activo;
        const error = new Error('No se pudo confirmar tu usuario con Zoho Books. Intenta de nuevo en un momento.');
        error.status = 503; error.stage = 'auth'; error.outcome_unknown = false;
        throw error;
    }
}
export const _olvidarPertenencias = () => memoria.clear();

// ── Permisos por rol de Books (src/permisos.js; claves en docs/PERMISOS_CLAVES.md) ──
// La tabla sale de GET /api/permisos de cada instancia (Panel de Aptus del servidor), en caché 5 min; si no responde,
// la última copia; si nunca respondió o no tiene roles, TABLA_FIJA. El administrador de Books siempre ve todo.
export { normalizarRol, TABLA_FIJA } from './permisos.js';
let fuentePorOmision = null;
async function permisosPorOmision(org) {
    fuentePorOmision ??= crearFuentePermisos({
        cargar: async o => {
            const { default: PrebillApiClient } = await import('./PrebillApiClient.js');
            return new PrebillApiClient(o).request('get', '/permisos', { timeout: 5000, stage: 'permisos' });
        },
    });
    return fuentePorOmision(org);
}
export const permisosActuales = () => contexto.getStore()?.permisos ?? null;

// ¿Se exige el pase en esta organización? Con el perfil: si su modo es exigir. Con APTUS_AUTH_ORGS (esquema
// anterior): modo exigir y la organización en APTUS_AUTH_EXIGIR_ORGS.
export function exigeEn(org, { modo, orgs, exigirOrgs, perfil = null } = {}) {
    const o = orgs ?? process.env.APTUS_AUTH_ORGS;
    if (modoDe(org, { modo: modo ?? process.env.APTUS_AUTH_MODO, orgs: o, perfil }) !== 'exigir') return false;
    if (!conLista(o)) return true;
    const exigidas = lista(exigirOrgs ?? process.env.APTUS_AUTH_EXIGIR_ORGS);
    return exigidas.includes('*') || exigidas.includes(org);
}

function falla(status, message) {
    const error = new Error(message);
    error.status = status; error.stage = 'auth'; error.outcome_unknown = false;
    return error;
}
const MENSAJE_401 = 'Entra con Zoho para continuar.';
const MENSAJE_403 = 'Tu usuario de Zoho no pertenece a esta organización.';
export const MENSAJE_ROL = 'Tu rol no tiene acceso a esta pantalla.';

// Middleware para todas las rutas /:organizationId/…
//   Modo por despacho: perfil.entrar_con_zoho de su instancia (apagado | observar | exigir); sin dato, apagado.
//   APTUS_AUTH_MODO=apagado apaga todos; APTUS_AUTH_ORGS (+ APTUS_AUTH_MODO, APTUS_AUTH_EXIGIR_ORGS) reemplaza al perfil.
// funcion: nombre de la función (time_entry_services, …) para los permisos por rol. Con un pase válido, el rol se
// aplica en observar y en exigir: quien entró con un rol restringido no ve lo que su rol no permite.
// permisos(org): tabla de permisos de la organización (por omisión, la consulta de la instancia con caché).
// perfil(org): perfil del despacho (por omisión, /config-despacho de la instancia con caché).
export function verificarPase({ modo, orgs, exigirOrgs, funcion, pertenencia = revisarPertenencia, permisos: permisosDe = permisosPorOmision, perfil: perfilDe = perfilPorOmision, log = console.log } = {}) {
    return async (req, res, next) => {
        const org = req.path.split('/')[1];
        if (req.method === 'OPTIONS' || !isValidOrganizationId(org)) return next();
        const m = modo ?? process.env.APTUS_AUTH_MODO, o = orgs ?? process.env.APTUS_AUTH_ORGS;
        const perfil = conLista(o) || m === 'apagado' ? null : await perfilDe(org, req).catch(() => null);
        const modoActual = modoDe(org, { modo: m, orgs: o, perfil });
        const exigir = exigeEn(org, { modo: m, orgs: o, exigirOrgs, perfil });
        if (modoActual === 'apagado' && !req.get(ENCABEZADO_PASE)) return next();

        const texto = req.get(ENCABEZADO_PASE);
        let r = texto ? leerPase(texto) : { ok: false, motivo: 'sin_pase' };
        if (r.ok && r.pase.org !== org) r = { ok: false, motivo: 'otra_org' };

        if (!r.ok) {
            if (exigir) return sendError(res, r.motivo === 'otra_org' ? falla(403, MENSAJE_403) : falla(401, MENSAJE_401), MENSAJE_401);
            if (modoActual === 'observar') log('[pase] sin pase válido', { org, metodo: req.method, motivo: r.motivo });
            return next();
        }
        if (exigir) {
            try {
                if (!await pertenencia(org, r.pase.uid)) return sendError(res, falla(403, MENSAJE_403), MENSAJE_403);
            } catch (error) {
                return sendError(res, error.status ? error : falla(503, 'No se pudo confirmar tu usuario.'), 'Error confirmando el usuario.');
            }
        }
        const { uid, email, nombre, rol, exp } = r.pase;
        const rol_id = typeof r.pase.rol_id === 'string' ? r.pase.rol_id : '';
        const ruta = req.path.slice(org.length + 1) || '/';
        let permisos = null;
        if (!esAdministrador(rol)) {
            let tabla;
            try { tabla = await permisosDe(org); } catch { tabla = TABLA_FIJA; }
            permisos = permisosDelRol(tabla, { rol, rol_id });
        }
        if (!rutaPermitida(permisos, funcion, req.method, ruta, req.body)) {
            log('[pase] rol sin acceso', { org, rol, funcion: funcion ?? null, metodo: req.method, ruta });
            return sendError(res, falla(403, MENSAJE_ROL), MENSAJE_ROL);
        }
        return contexto.run({ usuario: { uid, email, nombre, rol, rol_id, exp }, permisos }, next);
    };
}

// Monta el verificador y GET /:organizationId/auth/yo. Va justo después de express.json(), antes de las rutas.
export function usarPase(app, opciones) {
    app.use(verificarPase(opciones));
    // { usuario, modo, exige, pantallas, permisos }: pantallas = claves del menú que ve (null = todas); permisos =
    // { pantallas: {clave: nivel}, acciones: {clave: bool} } o null si no tiene restricción.
    app.get('/:organizationId/auth/yo', async (req, res) => {
        const org = req.params.organizationId;
        const usuario = usuarioActual();
        res.set('Cache-Control', 'no-store');
        const permisos = usuario ? permisosActuales() : null;
        const m = opciones?.modo ?? process.env.APTUS_AUTH_MODO, o = opciones?.orgs ?? process.env.APTUS_AUTH_ORGS;
        const perfil = conLista(o) || m === 'apagado' ? null : await (opciones?.perfil ?? perfilPorOmision)(org, req).catch(() => null);
        res.json({ usuario, modo: modoDe(org, { modo: m, orgs: o, perfil }), exige: exigeEn(org, { ...opciones, modo: m, orgs: o, perfil }), pantallas: pantallasVisibles(permisos), permisos });
    });
}
