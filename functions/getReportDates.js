import {
    checkRateLimit,
    isAllowedClanTag,
    jsonResponse,
    normalizeTag,
    optionsResponse,
    rejectDisallowedMethod,
    rejectDisallowedOrigin
} from '../modules/core/edge/edge-utils.js';

export async function onRequest(context) {
    if (context.request.method === 'OPTIONS') {
        return optionsResponse(context.request);
    }

    const methodError = rejectDisallowedMethod(context.request);
    if (methodError) return methodError;

    const originError = rejectDisallowedOrigin(context.request);
    if (originError) return originError;

    const rateLimitError = checkRateLimit(context.request, { key: 'getReportDates', limit: 30, windowMs: 60000 });
    if (rateLimitError) return rateLimitError;

    if (!context.env.DB) {
        console.error('Database not bound');
        return jsonResponse({ error: 'Servicio no disponible temporalmente' }, { status: 500, request: context.request });
    }

    const url = new URL(context.request.url);
    const rawTag = url.searchParams.get('tag');

    try {
        let rows;
        if (rawTag) {
            const clanTag = normalizeTag(rawTag, { withHash: true });
            if (!clanTag) {
                return jsonResponse({ error: 'Tag de clan inválido' }, { status: 400, request: context.request });
            }
            if (!isAllowedClanTag(clanTag)) {
                return jsonResponse({ error: 'Clan no autorizado' }, { status: 403, request: context.request });
            }
            const query = `
                SELECT DISTINCT substr(recorded_at, 1, 10) as record_date
                FROM clan_history
                WHERE clan_tag = ?
                ORDER BY record_date DESC
            `;
            const { results } = await context.env.DB.prepare(query).bind(clanTag).all();
            rows = results;
        } else {
            const query = `
                SELECT DISTINCT substr(recorded_at, 1, 10) as record_date
                FROM clan_history
                ORDER BY record_date DESC
            `;
            const { results } = await context.env.DB.prepare(query).all();
            rows = results;
        }

        return jsonResponse(rows || [], {
            status: 200,
            request: context.request,
            cacheControl: 'public, max-age=300'
        });
    } catch (e) {
        console.error('getReportDates error:', e);
        return jsonResponse({ error: 'Error interno al consultar fechas de reporte' }, { status: 500, request: context.request });
    }
}
