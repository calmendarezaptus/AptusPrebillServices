// Perfil del despacho (docs/PERFIL_DESPACHO.md): lo que distingue a un despacho vive en la configuración de su
// instancia de ReportesSandbox (GET /config-despacho → `perfil`), no en el código de Catalyst. El código es uno solo
// para todos; las excepciones (país, moneda, "Entrar con Zoho", módulos de Books…) salen de aquí.
export const MODOS_AUTH = ['apagado', 'observar', 'exigir'];
export const PERFIL_VACIO = Object.freeze({
    pais: null, impuesto: null, moneda_base: null, monedas: [], entrar_con_zoho: null, modulos_books: {},
});

const codigo = v => {
    const c = typeof v === 'string' ? v.trim().toUpperCase() : '';
    return /^[A-Z]{3}$/.test(c) ? c : null;
};
const texto = (v, max = 40) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);

// Respuesta de /config-despacho → perfil limpio. Acepta `perfil` (formato acordado) y, por compatibilidad,
// `moneda_base`/`monedas` en el nivel superior. Lo desconocido o inválido queda en null (= sin dato).
export function normalizarPerfil(data) {
    const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
    const d = obj(data) ?? {};
    // `perfil` arriba (formato acordado) o dentro de `config` / `data`, según cómo responda cada instancia.
    const p = obj(d.perfil) ?? obj(obj(d.config)?.perfil) ?? obj(obj(d.data)?.perfil) ?? obj(obj(obj(d.data)?.config)?.perfil) ?? {};
    const base = codigo(p.moneda_base ?? d.moneda_base);
    const lista = Array.isArray(p.monedas ?? d.monedas) ? (p.monedas ?? d.monedas).map(codigo).filter(Boolean) : [];
    const monedas = base ? [base, ...lista.filter((m, i) => m !== base && lista.indexOf(m) === i)] : [];
    const modulos = {};
    if (p.modulos_books && typeof p.modulos_books === 'object' && !Array.isArray(p.modulos_books)) {
        for (const [k, v] of Object.entries(p.modulos_books)) if (/^[a-z0-9_]{1,40}$/.test(k) && typeof v === 'boolean') modulos[k] = v;
    }
    const pais = texto(p.pais, 2) && /^[A-Za-z]{2}$/.test(p.pais.trim()) ? p.pais.trim().toUpperCase() : null;
    return {
        pais,
        impuesto: texto(p.impuesto),
        moneda_base: base,
        monedas,
        entrar_con_zoho: MODOS_AUTH.includes(p.entrar_con_zoho) ? p.entrar_con_zoho : null,
        modulos_books: modulos,
    };
}

// Fuente con caché por organización (5 min), una sola consulta a la vez por organización. Si la instancia no
// responde: la última copia buena; si nunca respondió, PERFIL_VACIO (y se reintenta en 1 min).
export function crearFuentePerfil({ cargar, ttlMs = 5 * 60 * 1000, reintentoMs = 60 * 1000, ahora = () => Date.now(), log = console.warn } = {}) {
    const cache = new Map();
    const enCurso = new Map();
    // req: la petición de Express; sin ella Catalyst no puede leer la conexión a la instancia (DbConfigService).
    return async function perfilDe(org, req = null) {
        const previo = cache.get(org);
        if (previo && ahora() < previo.vence) return previo.perfil;
        if (enCurso.has(org)) return enCurso.get(org);
        const p = (async () => {
            try {
                const perfil = normalizarPerfil(await cargar(org, req));
                cache.set(org, { perfil, vence: ahora() + ttlMs, bueno: true });
                return perfil;
            } catch (error) {
                log('[perfil] no se pudo leer la configuración de la instancia', { org, status: error?.provider_status ?? error?.status ?? null });
                const perfil = previo?.bueno ? previo.perfil : PERFIL_VACIO;
                cache.set(org, { perfil, vence: ahora() + reintentoMs, bueno: !!previo?.bueno });
                return perfil;
            } finally { enCurso.delete(org); }
        })();
        enCurso.set(org, p);
        return p;
    };
}

let fuentePorOmision = null;
// Perfil de la instancia del despacho (PrebillApiClient → /config-despacho), con la caché de arriba.
export async function perfilPorOmision(org, req = null) {
    fuentePorOmision ??= crearFuentePerfil({
        cargar: async (o, req) => {
            const { default: PrebillApiClient } = await import('./PrebillApiClient.js');
            return new PrebillApiClient(o, { req }).request('get', '/config-despacho', { timeout: 5000, stage: 'perfil' });
        },
    });
    return fuentePorOmision(org, req);
}
