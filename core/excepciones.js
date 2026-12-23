// Excepciones de configuración por despacho (organización de Books) mientras su instancia no las da en su perfil
// (/config-despacho). El perfil de la instancia siempre gana; esto solo cubre el dato que falta. Sin código de despacho:
// solo datos.
export const EXCEPCIONES_PERFIL = Object.freeze({
    // Ava Firm: login sin exigir (Carlos, 2026-12-23). Su instancia no tiene módulo de configuración (sin perfil).
    '897463505': Object.freeze({ entrar_con_zoho: 'apagado' }),
});
