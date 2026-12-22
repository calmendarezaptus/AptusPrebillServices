import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import axios from 'axios';
import AuthService from './AuthService.js';
import { isValidOrganizationId, sendError } from './http.js';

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
// Organizaciones con "Entrar con Zoho" encendido (APTUS_AUTH_ORGS: IDs separados por coma, o *). En las demás
// el verificador queda apagado. Por omisión, Sandbox (decisión de Carlos, 2026-12-17) y RVA-MX (2026-12-21), en observar.
export const ORGS_AUTH_OMISION = '636939444,948741930';
const lista = v => String(v ?? '').split(',').map(x => x.trim()).filter(Boolean);
export function modoDe(org, { modo = process.env.APTUS_AUTH_MODO, orgs = process.env.APTUS_AUTH_ORGS } = {}) {
    const activas = lista(orgs ?? ORGS_AUTH_OMISION);
    if (!activas.includes('*') && !activas.includes(org)) return 'apagado';
    return MODOS.has(modo) ? modo : 'observar';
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

// ── Permisos por rol de Books (el rol viaja en el pase: user_role de Books) ──
// Solo se restringen los roles de esta tabla; cualquier otro rol conserva acceso completo. Es la única tabla: la usan
// las funciones para bloquear y el menú de Inicio (vía GET /:org/auth/yo) para mostrar solo lo permitido.
//   funciones: 'todo' | 'lectura' (solo GET) | { excepto: [[método, /ruta sin la organización/]] }. No listada: sin acceso.
//   pantallas: ids del menú de Inicio (UniversalAptusHome/src/lib/pantallas.ts) que el rol ve.
// GET /:org/auth/yo siempre se permite (la pantalla muestra quién entró).
const RUTA_REEMBOLSO = /^\/gastos\/[^/]+\/reembolso\/?$/;
export const PERMISOS_ROL = {
    // Timekeeper (Carlos, 2026-12-21): capturas y calendarios de tiempos, gastos y honorarios fijos, y el calendario general.
    timekeeper: {
        funciones: {
            time_entry_services: 'todo',
            expense_services: { excepto: [['POST', RUTA_REEMBOLSO], ['DELETE', RUTA_REEMBOLSO]] },
            fixed_fee_services: { excepto: [['POST', /^\/igualas\/generar\/?$/]] },
            aptus_overview_services: 'lectura',
        },
        pantallas: ['tiempo', 'gasto', 'fijo', 'cal-general', 'cal-tiempos', 'cal-gastos', 'cal-fijos'],
    },
};
export const normalizarRol = rol => String(rol ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
export function rolPermite(rol, funcion, metodo, ruta) {
    const reglas = PERMISOS_ROL[normalizarRol(rol)];
    if (!reglas) return true;
    if (metodo === 'GET' && /^\/auth\/yo\/?$/.test(ruta)) return true;
    const regla = funcion ? reglas.funciones[funcion] : null;
    if (!regla) return false;
    if (regla === 'todo') return true;
    if (regla === 'lectura') return metodo === 'GET' || metodo === 'HEAD';
    return !regla.excepto.some(([m, re]) => m === metodo && re.test(ruta));
}

// Pantallas del menú que ve el rol, o null si el rol no está restringido (ve todas).
export function pantallasDeRol(rol) {
    const reglas = PERMISOS_ROL[normalizarRol(rol)];
    return reglas ? [...reglas.pantallas] : null;
}

// ¿Se exige el pase en esta organización? (modo exigir y la organización en APTUS_AUTH_EXIGIR_ORGS)
export function exigeEn(org, { modo, orgs, exigirOrgs } = {}) {
    const modoActual = modoDe(org, { modo: modo ?? process.env.APTUS_AUTH_MODO, orgs: orgs ?? process.env.APTUS_AUTH_ORGS });
    const exigidas = lista(exigirOrgs ?? process.env.APTUS_AUTH_EXIGIR_ORGS);
    return modoActual === 'exigir' && (exigidas.includes('*') || exigidas.includes(org));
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
//   APTUS_AUTH_ORGS: organizaciones con el verificador encendido (por omisión solo Sandbox); las demás, apagado
//   APTUS_AUTH_MODO: apagado | observar (por omisión) | exigir
//   APTUS_AUTH_EXIGIR_ORGS: IDs separados por coma, o *; en modo exigir solo esas organizaciones se bloquean.
// funcion: nombre de la función (time_entry_services, …) para los permisos por rol. Con un pase válido, el rol se
// aplica en observar y en exigir: quien entró con un rol restringido no ve lo que su rol no permite.
export function verificarPase({ modo, orgs, exigirOrgs, funcion, pertenencia = revisarPertenencia, log = console.log } = {}) {
    return async (req, res, next) => {
        const org = req.path.split('/')[1];
        if (req.method === 'OPTIONS' || !isValidOrganizationId(org)) return next();
        const modoActual = modoDe(org, { modo: modo ?? process.env.APTUS_AUTH_MODO, orgs: orgs ?? process.env.APTUS_AUTH_ORGS });
        const exigir = exigeEn(org, { modo, orgs, exigirOrgs });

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
        const ruta = req.path.slice(org.length + 1) || '/';
        if (!rolPermite(rol, funcion, req.method, ruta)) {
            log('[pase] rol sin acceso', { org, rol, funcion: funcion ?? null, metodo: req.method, ruta });
            return sendError(res, falla(403, MENSAJE_ROL), MENSAJE_ROL);
        }
        return contexto.run({ usuario: { uid, email, nombre, rol, exp } }, next);
    };
}

// Monta el verificador y GET /:organizationId/auth/yo. Va justo después de express.json(), antes de las rutas.
export function usarPase(app, opciones) {
    app.use(verificarPase(opciones));
    // { usuario, modo, exige, pantallas }: pantallas = ids del menú permitidos al rol, o null si ve todas.
    app.get('/:organizationId/auth/yo', (req, res) => {
        const org = req.params.organizationId;
        const usuario = usuarioActual();
        res.set('Cache-Control', 'no-store');
        res.json({ usuario, modo: modoDe(org), exige: exigeEn(org, opciones), pantallas: usuario ? pantallasDeRol(usuario.rol) : null });
    });
}
