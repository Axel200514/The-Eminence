import {
    checkRateLimit,
    isAllowedClanTag,
    jsonResponse,
    normalizeTag,
    optionsResponse,
    rejectDisallowedMethod,
    rejectDisallowedOrigin,
    validateDays
} from '../modules/core/edge/edge-utils.js';

export async function onRequest(context) {
    if (context.request.method === 'OPTIONS') {
        return optionsResponse(context.request);
    }

    const methodError = rejectDisallowedMethod(context.request);
    if (methodError) return methodError;

    const originError = rejectDisallowedOrigin(context.request);
    if (originError) return originError;

    const rateLimitError = checkRateLimit(context.request, { key: 'getHistory', limit: 60, windowMs: 60000 });
    if (rateLimitError) return rateLimitError;

    const url = new URL(context.request.url);
    const type = url.searchParams.get('type');
    const rawTag = url.searchParams.get('tag');
    const daysCheck = validateDays(url.searchParams.get('days'), 7);

    if (!context.env.DB) {
        console.error('Database not bound');
        return jsonResponse({ error: 'Servicio no disponible temporalmente' }, { status: 500, request: context.request });
    }
    if (!type || !rawTag) {
        return jsonResponse({ error: 'Missing type or tag' }, { status: 400, request: context.request });
    }
    if (type !== 'clan' && type !== 'player') {
        return jsonResponse({ error: 'Invalid type parameter' }, { status: 400, request: context.request });
    }
    if (!daysCheck.valid) {
        return jsonResponse({ error: daysCheck.error }, { status: 400, request: context.request });
    }

    const tag = normalizeTag(rawTag, { withHash: true });
    if (!tag) {
        return jsonResponse({ error: 'Invalid tag parameter' }, { status: 400, request: context.request });
    }
    if (type === 'clan' && !isAllowedClanTag(tag)) {
        return jsonResponse({ error: 'Clan no autorizado' }, { status: 403, request: context.request });
    }

    const dateModifier = daysCheck.value === 9999 ? '-100 years' : `-${daysCheck.value} days`;

    try {
        let results = [];
        if (type === 'clan') {
            const query = `
                SELECT total_trophies, member_count, recorded_at
                FROM clan_history
                WHERE clan_tag = ? AND recorded_at >= datetime('now', ?)
                ORDER BY recorded_at ASC
            `;
            const { results: rows } = await context.env.DB.prepare(query).bind(tag, dateModifier).all();
            results = rows || [];
        } else {
            const query = `
                SELECT trophies, highest_trophies, victories_3v3, victories_solo, victories_duo, recorded_at
                FROM player_history
                WHERE player_tag = ? AND recorded_at >= datetime('now', ?)
                ORDER BY recorded_at ASC
            `;
            const { results: rows } = await context.env.DB.prepare(query).bind(tag, dateModifier).all();
            results = rows || [];
        }

        return jsonResponse(results, {
            status: 200,
            request: context.request,
            cacheControl: 'public, max-age=300'
        });
    } catch (e) {
        console.error('getHistory error:', e);
        return jsonResponse({ error: 'Error interno al consultar historial' }, { status: 500, request: context.request });
    }
}
