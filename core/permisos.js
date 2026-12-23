// Permisos por rol de Books (docs/PERMISOS_CLAVES.md). Las claves de pantallas y acciones son las mismas que usa el
// Panel de Aptus del servidor (/reportes/admin, data/permisos.json), que las sirve en GET /api/permisos.
// Este archivo no importa nada del núcleo: pase.js le pasa cómo leer la consulta de cada instancia.

export const NIVELES = ['no', 'lectura', 'modificar'];
export const PANTALLAS = [
    'tiempo', 'cal-tiempos', 'gasto', 'cal-gastos', 'reembolsos', 'fijo', 'cal-fijos', 'cal-general', 'liberaciones', 'proyecto',
    'abogados', 'tarifas', 'despacho', 'prebills', 'wip', 'ingresos', 'cobranza', 'cfdi-pendientes', 'cfdi-emitidos', 'cfdi-pagos',
];
export const ACCIONES = ['reembolsos', 'generar_igualas', 'facturar_prebills', 'timbrar_cfdi', 'cancelar_cfdi', 'registrar_pagos', 'configurar_despacho'];

const L = 'lectura', M = 'modificar';
const cat = (...nombres) => new RegExp(`^/(${nombres.join('|')})/?$`);
const r = texto => new RegExp(`^${texto.replace(/:id/g, '[^/]+')}/?$`);
const CFDI = ['cfdi-pendientes', 'cfdi-emitidos', 'cfdi-pagos'];
const TIEMPOS = ['tiempo', 'cal-tiempos'], GASTOS = ['gasto', 'cal-gastos'], FIJOS = ['fijo', 'cal-fijos'];
const CONFIG = ['abogados', 'tarifas', 'despacho'], REPORTES = ['wip', 'ingresos', 'cobranza'];

// Por función: [método, ruta (sin /:org), pantallas, nivel, acciones, condición(body)]. Gana la primera que coincide.
// Una ruta que usan varias pantallas se permite con el nivel en cualquiera de ellas. Ruta no listada: solo para
// roles sin restricción. Las vistas previas en POST cuentan como lectura.
export const RUTAS = {
    time_entry_services: [
        ['GET', cat('clientes', 'proyectos', 'abogados', 'tareas-estandar', 'tiempos'), TIEMPOS, L],
        ['GET', r('/tiempos/:id'), TIEMPOS, L],
        ['GET', r('/plantillas'), TIEMPOS, L],
        ['POST', r('/tiempos'), TIEMPOS, M],
        ['PATCH', r('/tiempos/:id'), TIEMPOS, M],
        ['DELETE', r('/tiempos/:id'), TIEMPOS, M],
        ['POST', r('/plantillas'), TIEMPOS, M],
    ],
    expense_services: [
        ['GET', cat('clientes', 'proyectos', 'abogados', 'categorias-gasto', 'gastos'), [...GASTOS, 'reembolsos'], L],
        ['GET', cat('reembolsos'), ['reembolsos'], L],
        ['GET', r('/gastos/:id'), [...GASTOS, 'reembolsos'], L],
        ['POST', r('/gastos/:id/reembolso'), ['reembolsos'], M, ['reembolsos']],
        ['DELETE', r('/gastos/:id/reembolso'), ['reembolsos'], M, ['reembolsos']],
        ['POST', r('/gastos'), GASTOS, M],
        ['PATCH', r('/gastos/:id'), GASTOS, M],
        ['DELETE', r('/gastos/:id'), GASTOS, M],
    ],
    fixed_fee_services: [
        ['GET', cat('clientes', 'proyectos', 'abogados', 'cargos-fijos'), FIJOS, L],
        ['GET', r('/cargos-fijos/:id'), FIJOS, L],
        ['POST', r('/igualas/generar'), FIJOS, M, ['generar_igualas']],
        ['POST', r('/cargos-fijos'), FIJOS, M],
        ['PATCH', r('/cargos-fijos/:id'), FIJOS, M],
        ['DELETE', r('/cargos-fijos/:id'), FIJOS, M],
    ],
    aptus_overview_services: [
        ['GET', cat('clientes', 'proyectos', 'abogados', 'tipos-abogado', 'tiempos', 'gastos', 'cargos-fijos'), ['cal-general', 'liberaciones', 'proyecto'], L],
        ['GET', cat('liberado-disponible'), ['liberaciones'], L],
        ['POST', r('/liberaciones'), ['liberaciones'], M],
        ['GET', cat('tarifas', 'responsables'), ['proyecto'], L],
        ['GET', r('/proyectos/:id'), ['proyecto'], L],
        ['GET', r('/tarifas/resolver'), ['proyecto'], L],
        ['GET', r('/responsables/resolver'), ['proyecto'], L],
        ['GET', r('/abogados-responsables'), ['proyecto'], L],
        ['GET', r('/impuestos'), ['proyecto'], L],
        ['GET', r('/clientes/:id/config'), ['proyecto'], L],
        ['PATCH', r('/proyectos/:id'), ['proyecto'], M],
        ['POST', r('/tarifas'), ['proyecto'], M],
        ['PATCH', r('/tarifas/:id'), ['proyecto'], M],
        ['DELETE', r('/tarifas/:id'), ['proyecto'], M],
        ['POST', r('/responsables'), ['proyecto'], M],
        ['DELETE', r('/responsables/:id'), ['proyecto'], M],
    ],
    aptus_settings_services: [
        ['GET', cat('abogados', 'tipos-abogado', 'responsables', 'tareas-estandar', 'categorias-gasto', 'clientes', 'tarifas'), CONFIG, L],
        ['GET', r('/usuarios-books'), ['abogados'], L],
        ['GET', r('/abogados/:id'), ['abogados'], L],
        ['PATCH', r('/abogados/:id'), ['abogados'], M],
        ['POST', r('/abogados/:id/sincronizar-books'), ['abogados'], M],
        // Moneda y perfil del despacho: los piden casi todas las pantallas (sin datos bancarios ni configuración).
        ['GET', r('/monedas'), PANTALLAS, L],
        ['GET', r('/perfil'), PANTALLAS, L],
        ['GET', r('/config-despacho'), ['despacho'], L],
        ['GET', r('/conceptos-factura'), ['despacho'], L],
        ['GET', r('/conceptos-factura/faltantes'), ['despacho'], L],
        ['GET', r('/articulos-books'), ['despacho'], L],
        ['PATCH', r('/config-despacho'), ['despacho'], M, ['configurar_despacho']],
        ['POST', r('/config-despacho/restablecer'), ['despacho'], M, ['configurar_despacho']],
        ['PATCH', r('/conceptos-factura/:id'), ['despacho'], M, ['configurar_despacho']],
        ['GET', r('/tarifas/cobertura'), ['tarifas'], L],
        ['GET', r('/impuestos'), ['tarifas'], L],
        ['GET', r('/clientes/:id/config'), ['tarifas'], L],
        ['GET', r('/clientes/:id/razones-sociales'), ['tarifas'], L],
        ['GET', r('/razones-sociales'), ['tarifas'], L],
        ['POST', r('/tarifas'), ['tarifas'], M],
        ['PATCH', r('/tarifas/:id'), ['tarifas'], M],
        ['DELETE', r('/tarifas/:id'), ['tarifas'], M],
        ['PATCH', r('/clientes/:id/config'), ['tarifas'], M],
        ['POST', r('/clientes/:id/razones-sociales'), ['tarifas'], M],
        ['PATCH', r('/razones-sociales/:id'), ['tarifas'], M],
        ['DELETE', r('/razones-sociales/:id'), ['tarifas'], M],
    ],
    prebill_services: [
        ['GET', cat('prebills', 'clientes', 'proyectos', 'abogados', 'liberado-disponible', 'tiempos', 'gastos', 'cargos-fijos'), ['prebills'], L],
        ['GET', r('/prebills/generar/vista-previa'), ['prebills'], L],
        ['GET', r('/prebills/:id'), ['prebills'], L],
        ['GET', r('/prebills/:id/formato'), ['prebills'], L],
        ['POST', r('/prebills/:id/estado'), ['prebills'], M, ['facturar_prebills'], body => body?.nuevo_estado === 'facturada'],
        ['POST', r('/prebills/:id/estado'), ['prebills'], M],
        ['POST', r('/prebills/:id/deshacer-factura'), ['prebills'], M, ['facturar_prebills']],
        ['POST', r('/prebills/generar'), ['prebills'], M],
        ['POST', r('/prebills'), ['prebills'], M],
        ['PATCH', r('/prebills/:id/lineas'), ['prebills'], M],
        ['PATCH', r('/prebills/:id/descuento-ajuste'), ['prebills'], M],
        ['PATCH', r('/prebills/:id/idioma'), ['prebills'], M],
        ['PATCH', r('/prebills/:id/tipo-cambio'), ['prebills'], M],
        ['DELETE', r('/prebills/:id'), ['prebills'], M],
    ],
    aptus_report_services: [
        ['GET', r('/wip'), ['wip'], L],
        ['GET', r('/ingresos'), ['ingresos'], L],
        ['GET', r('/estado-cuenta'), ['cobranza'], L],
        ['GET', r('/ledes/:id'), ['cobranza'], L],
        ['GET', cat('facturas-cfdi'), ['cobranza'], L],
        ['GET', r('/reportes'), REPORTES, L],
        ['GET', cat('clientes'), REPORTES, L],
    ],
    aptus_cfdi_services: [
        ['GET', r('/cfdi/proveedor'), CFDI, L],
        ['GET', r('/cfdi/catalogos-fiscales'), CFDI, L],
        ['GET', r('/clientes/:id/razones-sociales'), CFDI, L],
        // CFDI por timbrar
        ['GET', r('/cfdi/pendientes'), ['cfdi-pendientes'], L],
        ['GET', r('/cfdi/preparar/:id'), ['cfdi-pendientes'], L],
        ['GET', r('/cfdi/preparar/:id/borrador'), ['cfdi-pendientes'], L],
        ['POST', r('/cfdi/preparar-division'), ['cfdi-pendientes'], L],
        ['POST', r('/cfdi/preparar-agrupado'), ['cfdi-pendientes'], L],
        ['POST', r('/cfdi/preparar-division/borrador'), ['cfdi-pendientes'], L],
        ['POST', r('/cfdi/preparar-agrupado/borrador'), ['cfdi-pendientes'], L],
        ['POST', r('/cfdi/timbrar'), ['cfdi-pendientes'], M, ['timbrar_cfdi']],
        // Complementos de pago
        ['GET', r('/pagos-por-complementar'), ['cfdi-pagos'], L],
        ['GET', r('/cfdi/complemento/preparar/:id'), ['cfdi-pagos'], L],
        ['GET', r('/cfdi/complemento/preparar/:id/borrador'), ['cfdi-pagos'], L],
        ['POST', r('/cfdi/complemento/preparar/:id'), ['cfdi-pagos'], L],
        ['POST', r('/cfdi/complemento/preparar/:id/borrador'), ['cfdi-pagos'], L],
        ['POST', r('/cfdi/complemento'), ['cfdi-pagos'], M, ['timbrar_cfdi']],
        ['GET', r('/pagos/opciones'), ['cfdi-pagos'], L],
        ['GET', r('/pagos/operacion/:id'), ['cfdi-pagos'], L],
        ['GET', r('/pagos/tipo-cambio'), ['cfdi-pagos'], L],
        ['GET', r('/pagos/operaciones'), ['cfdi-pagos'], L],
        ['POST', r('/pagos/preparar'), ['cfdi-pagos'], L],
        ['POST', r('/pagos/preparar/borrador'), ['cfdi-pagos'], L],
        ['POST', r('/pagos/registrar'), ['cfdi-pagos'], M, ['registrar_pagos']],
        ['POST', r('/pagos/operacion/:id/:id'), ['cfdi-pagos'], M, ['registrar_pagos']],
        // CFDI emitidos
        ['GET', r('/cfdi'), ['cfdi-emitidos'], L],
        ['GET', r('/cfdi/adjuntos-pendientes'), ['cfdi-emitidos'], L],
        ['POST', r('/cfdi/:id/sustituir'), ['cfdi-emitidos'], M, ['timbrar_cfdi', 'cancelar_cfdi']],
        ['POST', r('/cfdi/:id/cancelar'), ['cfdi-emitidos'], M, ['cancelar_cfdi']],
        ['POST', r('/cfdi/:id/quitar-prueba'), ['cfdi-emitidos'], M, ['cancelar_cfdi']],
        ['POST', r('/cfdi/:id/adjuntar'), ['cfdi-emitidos'], M],
        ['DELETE', r('/cfdi/:id/adjuntos'), ['cfdi-emitidos'], M],
        ['GET', r('/cfdi/:id'), ['cfdi-emitidos'], L],
        ['GET', r('/cfdi/:id/:id'), ['cfdi-emitidos'], L],
    ],
};

// Alcance de las capturas (tiempos, gastos y honorarios fijos): 'propio' = solo a nombre del abogado enlazado al
// usuario (salvo la captura para varios abogados); 'todos' = a nombre de cualquier abogado. Sin dato, 'todos'.
export const ALCANCES = ['propio', 'todos'];

// Tabla fija, general para todos los despachos: se usa si la instancia no tiene permisos configurados o nunca
// respondió la consulta. Roles (Carlos, 2026-12-21 y 2026-12-22):
//   Timekeeper: capturas y calendarios de tiempos, gastos y honorarios fijos, solo a su nombre; calendario general en lectura.
//   Capturista: lo mismo a nombre de cualquier abogado; revisa y corrige las capturas de todos.
//   Admin / Firm admin (y el administrador de Books): sin restricción (ver ADMINISTRADORES).
// alias: otros nombres del mismo rol en Books (p. ej. el rol de sistema timesheetstaff).
const CAPTURAS = { tiempo: M, 'cal-tiempos': M, gasto: M, 'cal-gastos': M, fijo: M, 'cal-fijos': M, 'cal-general': L };
export const TABLA_FIJA = Object.freeze({
    roles: [
        // Equivalencias con los roles reales de Books (Carlos, 2026-12-23): staff (Ríos Legal), Captura de Tiempos (EC Legal).
        { rol_id: '', rol_nombre: 'Timekeeper', alias: ['timesheetstaff', 'staff', 'Captura de Tiempos'], alcance: 'propio', pantallas: CAPTURAS, acciones: {} },
        { rol_id: '', rol_nombre: 'Capturista', alcance: 'todos', pantallas: CAPTURAS, acciones: {} },
        // Captura más WIP e Ingresos en lectura (EC Legal).
        { rol_id: '', rol_nombre: 'Reportes y Captura de Tiempos', alcance: 'propio', pantallas: { ...CAPTURAS, wip: L, ingresos: L }, acciones: {} },
    ],
});

export const normalizarRol = rol => String(rol ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
// Ven todo: admin, Administrator, Admin Firm, Firm Administrator (y variantes en español).
const ADMINISTRADORES = new Set(['admin', 'administrator', 'administrador', 'firmadmin', 'adminfirm', 'firmadministrator', 'administratorfirm', 'administradordeldespacho', 'administradordespacho']);
export const esAdministrador = rol => ADMINISTRADORES.has(normalizarRol(rol));

// Permisos del usuario { pantallas: {clave: nivel}, acciones: {clave: bool}, alcance }, o null si no tiene restricción
// (administrador). Busca por rol_id de Books y, si no, por nombre normalizado. Un rol que no está en la tabla no ve
// nada: por ahora solo hay tres niveles (Admin / Firm admin, Timekeeper y Capturista; Carlos, 2026-12-23).
export function permisosDelRol(tabla, { rol, rol_id } = {}) {
    if (esAdministrador(rol)) return null;
    const roles = Array.isArray(tabla?.roles) ? tabla.roles : [];
    const id = String(rol_id ?? '');
    const encontrado = (id && roles.find(x => String(x?.rol_id ?? '') === id))
        || roles.find(x => [x?.rol_nombre, ...(Array.isArray(x?.alias) ? x.alias : [])]
            .some(n => normalizarRol(n) && normalizarRol(n) === normalizarRol(rol)));
    const pantallas = {}, acciones = {};
    if (!encontrado) {
        for (const p of PANTALLAS) pantallas[p] = 'no';
        for (const a of ACCIONES) acciones[a] = false;
        return { pantallas, acciones, alcance: 'propio', sin_rol: true };
    }
    for (const p of PANTALLAS) pantallas[p] = NIVELES.includes(encontrado.pantallas?.[p]) ? encontrado.pantallas[p] : 'no';
    for (const a of ACCIONES) acciones[a] = encontrado.acciones?.[a] === true;
    return { pantallas, acciones, alcance: ALCANCES.includes(encontrado.alcance) ? encontrado.alcance : 'todos' };
}

// ¿Captura solo a su nombre? (rol con alcance 'propio'). Sin restricción, no.
export const soloPropio = permisos => permisos?.alcance === 'propio';

// Claves del menú que el usuario ve (nivel distinto de "no"), o null si ve todas.
export const pantallasVisibles = permisos => permisos ? PANTALLAS.filter(p => permisos.pantallas[p] !== 'no') : null;

const RANGO = { no: 0, lectura: 1, modificar: 2 };
// ¿Puede llamar esta ruta? Sin permisos (null) todo se permite. GET /auth/yo siempre.
export function rutaPermitida(permisos, funcion, metodo, ruta, body) {
    if (!permisos) return true;
    const m = metodo === 'HEAD' ? 'GET' : metodo;
    if (m === 'GET' && /^\/auth\/yo\/?$/.test(ruta)) return true;
    const regla = (RUTAS[funcion] ?? []).find(([rm, re, , , , cond]) => rm === m && re.test(ruta) && (!cond || cond(body)));
    if (!regla) return false;
    const [, , pantallas, nivel, acciones = []] = regla;
    return pantallas.some(p => RANGO[permisos.pantallas[p]] >= RANGO[nivel]) && acciones.every(a => permisos.acciones[a]);
}

// Fuente de permisos por organización: lee la consulta de la instancia (cargar(org) → { roles }) y la guarda
// ttlMs. Si falla, usa la última copia; si nunca la tuvo, o la instancia no tiene roles configurados, TABLA_FIJA.
// Tras una falla se reintenta en reintentoMs, no en cada llamada.
export function crearFuentePermisos({ cargar, ttlMs = 5 * 60 * 1000, reintentoMs = 60 * 1000, ahora = () => Date.now(), log = console.warn } = {}) {
    const cache = new Map();
    const enCurso = new Map();
    const usar = tabla => (Array.isArray(tabla?.roles) && tabla.roles.length ? tabla : TABLA_FIJA);
    return async function permisosDe(org) {
        const previo = cache.get(org);
        if (previo && ahora() < previo.vence) return usar(previo.tabla);
        if (enCurso.has(org)) return enCurso.get(org);
        const p = (async () => {
            try {
                const tabla = await cargar(org);
                if (!tabla || !Array.isArray(tabla.roles)) throw new Error('forma');
                cache.set(org, { tabla, vence: ahora() + ttlMs });
                return usar(tabla);
            } catch (error) {
                log('[permisos] no se pudo leer la consulta de la instancia', { org, status: error?.provider_status ?? error?.status ?? null });
                cache.set(org, { tabla: previo?.tabla ?? null, vence: ahora() + reintentoMs });
                return usar(previo?.tabla);
            } finally { enCurso.delete(org); }
        })();
        enCurso.set(org, p);
        return p;
    };
}
