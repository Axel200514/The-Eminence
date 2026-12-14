import {
    checkRateLimit,
    jsonResponse,
    normalizeTag,
    optionsResponse,
    parseJsonSafely,
    rejectDisallowedMethod,
    rejectDisallowedOrigin
} from '../modules/core/edge/edge-utils.js';

const SNAPSHOT_DEDUP_MODIFIER = '-2 hours';

export async function onRequest(context) {
    if (context.request.method === 'OPTIONS') {
        return optionsResponse(context.request);
    }

    const methodError = rejectDisallowedMethod(context.request);
    if (methodError) return methodError;

    const originError = rejectDisallowedOrigin(context.request);
    if (originError) return originError;

    const rateLimitError = checkRateLimit(context.request, { key: 'getPlayer', limit: 60, windowMs: 60000 });
    if (rateLimitError) return rateLimitError;

    const url = new URL(context.request.url);
    const rawTag = url.searchParams.get('tag');

    if (!rawTag) {
        return jsonResponse({ error: 'Falta el tag del jugador' }, { status: 400, request: context.request });
    }

    const cleanTag = normalizeTag(rawTag, { withHash: false });
    if (!cleanTag) {
        return jsonResponse({ error: 'Tag de jugador inválido' }, { status: 400, request: context.request });
    }

    const formattedTag = `%23${cleanTag}`;
    const apiKey = context.env.BRAWL_API_KEY;

    if (!apiKey) {
        console.error('Missing BRAWL_API_KEY');
        return jsonResponse({ error: 'Servicio no disponible temporalmente' }, { status: 500, request: context.request });
    }

    try {
        const response = await fetch(`https://bsproxy.royaleapi.dev/v1/players/${formattedTag}`, {
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Accept': 'application/json'
            },
            cf: {
                cacheTtlByStatus: {
                    '200-299': 3600,
                    '404': 60,
                    '500-599': 0
                }
            }
        });

        const parsed = await parseJsonSafely(response);
        if (!parsed.ok) {
            const errorStatus = response.status >= 400 ? response.status : 502;
            return jsonResponse(
                { error: 'La API externa devolvió una respuesta no válida', status: response.status },
                { status: errorStatus, request: context.request, cacheControl: 'no-store' }
            );
        }

        const data = parsed.data;

        if (!response.ok) {
            return jsonResponse(
                { error: response.status === 404 ? 'Jugador no encontrado' : 'No se pudo obtener la información del jugador' },
                {
                    status: response.status,
                    request: context.request,
                    cacheControl: 'no-store'
                }
            );
        }

        if (context.env.DB && data && data.tag) {
            context.waitUntil((async () => {
                try {
                    await context.env.DB.prepare(
                        `INSERT INTO player_history (player_tag, player_name, trophies, highest_trophies, victories_3v3, victories_solo, victories_duo)
                         SELECT ?, ?, ?, ?, ?, ?, ?
                         WHERE NOT EXISTS (
                             SELECT 1 FROM player_history WHERE player_tag = ? AND recorded_at >= datetime('now', ?)
                         )`
                    ).bind(
                        data.tag,
                        data.name,
                        data.trophies,
                        data.highestTrophies || null,
                        data['3vs3Victories'] || 0,
                        data.soloVictories || 0,
                        data.duoVictories || 0,
                        data.tag,
                        SNAPSHOT_DEDUP_MODIFIER
                    ).run();
                } catch (e) {
                    console.error('D1 Error:', e);
                }
            })());
        }

        return jsonResponse(data, {
            status: response.status,
            request: context.request,
            cacheControl: 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=600'
        });
    } catch (error) {
        console.error('getPlayer error:', error);
        return jsonResponse(
            { error: 'Error interno al consultar jugador' },
            { status: 500, request: context.request, cacheControl: 'no-store' }
        );
    }
}
