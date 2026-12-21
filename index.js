"use strict";
// Función del proyecto Prebills (Catalyst). Todo pasa por ReportesSandbox (core/PrebillApiClient).
// FASE 2: facturar, deshacer factura y editar con la factura en borrador ESCRIBEN EN BOOKS
// (aprobado por el usuario, 2026-11-13). Las reglas están en services/PrebillService.js.
import express from 'express';
import dotenv from 'dotenv';
import PrebillService from './services/PrebillService.js';
import FormatoService from './services/FormatoService.js';
import GeneracionService from './services/GeneracionService.js';
import { registerCatalogRoutes } from './core/catalogs.js';
import { sendError } from './core/http.js';
import { usarPase } from './core/pase.js';

dotenv.config();

const app = express();
app.use(express.json());
// "Entrar con Zoho": verifica el pase (X-Aptus-Pase) y expone GET /:org/auth/yo. Modo por APTUS_AUTH_MODO (observar por omisión).
usarPase(app, { funcion: 'prebill_services' });

// Cada ruta crea su servicio dentro del try: una organización inválida responde 400 en JSON.
const route = (internalMessage, handler, status = 200) => async (req, res) => {
    try { return res.status(status).json(await handler(req)); }
    catch (error) { return sendError(res, error, internalMessage); }
};
const prebills = req => new PrebillService(req.params.organizationId, { req });
const id = req => req.params.prebillId;

// ── Generación masiva (antes de /prebills/:prebillId para que "generar" no se tome como un ID) ──
const generacion = req => new GeneracionService(req.params.organizationId, { req });
app.get('/:organizationId/prebills/generar/vista-previa', route('Error interno armando la vista previa.', req => generacion(req).vistaPrevia(req.query)));
app.post('/:organizationId/prebills/generar', route('Error interno generando las Prebills.', req => generacion(req).generar(req.body)));

// ── Lecturas de una Prebill ──────────────────────────────────────────────────
app.get('/:organizationId/prebills/:prebillId', route('Error interno consultando la Prebill.', req => prebills(req).get(id(req))));
for (const what of ['disponible', 'movimientos', 'vista-factura', 'edicion']) {
    app.get(`/:organizationId/prebills/:prebillId/${what}`, route(`Error interno consultando ${what}.`, req => prebills(req).read(id(req), what)));
}

// Formato imprimible (PDF o HTML), solo lectura. Binario: no pasa por route() (que responde JSON).
app.get('/:organizationId/prebills/:prebillId/formato', async (req, res) => {
    try {
        const f = await new FormatoService(req.params.organizationId, { req }).prebill(id(req), req.query);
        res.set({ 'Content-Type': f.contentType, 'Content-Disposition': f.disposition, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        return res.send(f.body);
    } catch (error) { return sendError(res, error, 'Error interno generando el formato.'); }
});

// ── Escrituras (solo ReportesSandbox) ────────────────────────────────────────
app.post('/:organizationId/prebills', route('Error interno creando la Prebill.', req => prebills(req).create(req.body), 201));
app.patch('/:organizationId/prebills/:prebillId/lineas', route('Error interno cambiando las líneas.', req => prebills(req).lineas(id(req), req.body)));
app.patch('/:organizationId/prebills/:prebillId/descuento-ajuste', route('Error interno guardando el descuento.', req => prebills(req).descuentoAjuste(id(req), req.body)));
app.patch('/:organizationId/prebills/:prebillId/idioma', route('Error interno guardando el idioma.', req => prebills(req).idioma(id(req), req.body)));
app.patch('/:organizationId/prebills/:prebillId/tipo-cambio', route('Error interno guardando el tipo de cambio.', req => prebills(req).tipoCambio(id(req), req.body)));
app.post('/:organizationId/prebills/:prebillId/estado', route('Error interno cambiando el estado.', req => prebills(req).estado(id(req), req.body)));
app.post('/:organizationId/prebills/:prebillId/deshacer-factura', route('Error interno deshaciendo la factura.', req => prebills(req).deshacerFactura(id(req))));
app.delete('/:organizationId/prebills/:prebillId', route('Error interno eliminando la Prebill.', req => prebills(req).remove(id(req))));

// ── Lecturas permitidas (GET /:organizationId/<catalogo>) y filtros que se reenvían ──
export const CATALOGS = {
    prebills: [],
    clientes: [],
    proyectos: [],
    abogados: [],
    'liberado-disponible': ['cliente_id', 'moneda'],
    // Para saber qué clientes tienen algo listo para Prebill (liberado, sin facturar ni asignar).
    tiempos: ['liberado', 'facturado'],
    gastos: ['liberado', 'facturado'],
    'cargos-fijos': ['liberado', 'facturado'],
};
registerCatalogRoutes(app, CATALOGS);

// Sin `stage` a propósito: un 404 con `stage` significa "el registro ya no existe".
app.use((req, res) => res.status(404).json({ error: 'Ruta no encontrada en prebill_services.' }));

export default app;
