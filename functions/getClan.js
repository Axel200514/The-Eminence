import {
    checkRateLimit,
    isAllowedClanTag,
    jsonResponse,
    normalizeTag,
    optionsResponse,
    parseJsonSafely,
    rejectDisallowedMethod,
    rejectDisallowedOrigin
} from '../modules/core/edge/edge-utils.js';

const SNAPSHOT_DEDUP_MODIFIER = '-2 hours';
const DEFAULT_CLAN_TAG = 'UPYY88GY';

export async function onRequest(context) {
    if (context.request.method === 'OPTIONS') {
        return optionsResponse(context.request);
    }

    const methodError = rejectDisallowedMethod(context.request);
    if (methodError) return methodError;

    const originError = rejectDisallowedOrigin(context.request);
    if (originError) return originError;

    const rateLimitError = checkRateLimit(context.request, { key: 'getClan', limit: 30, windowMs: 60000 });
    if (rateLimitError) return rateLimitError;

    const url = new URL(context.request.url);
    const rawTag = url.searchParams.get('tag') || DEFAULT_CLAN_TAG;
    const cleanTag = normalizeTag(rawTag, { withHash: false });
    if (!cleanTag) {
        return jsonResponse({ error: 'Tag de clan inválido' }, { status: 400, request: context.request });
    }
    if (!isAllowedClanTag(cleanTag)) {
        return jsonResponse({ error: 'Clan no autorizado' }, { status: 403, request: context.request });
    }

    const formattedTag = `%23${cleanTag}`;
    const apiKey = context.env.BRAWL_API_KEY;

    if (!apiKey) {
        console.error('Missing BRAWL_API_KEY');
        return jsonResponse({ error: 'Servicio no disponible temporalmente' }, { status: 500, request: context.request });
    }

    try {
        const response = await fetch(`https://bsproxy.royaleapi.dev/v1/clubs/${formattedTag}`, {
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Accept': 'application/json'
            },
            cf: {
                cacheTtlByStatus: {
                    '200-299': 7200,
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
                { error: response.status === 404 ? 'Clan no encontrado' : 'No se pudo obtener la información del clan' },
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
                    const recent = await context.env.DB.prepare(
                        `SELECT 1 FROM clan_history WHERE clan_tag = ? AND recorded_at >= datetime('now', ?) LIMIT 1`
                    ).bind(data.tag, SNAPSHOT_DEDUP_MODIFIER).first();

                    if (recent) {
                        return;
                    }

                    await context.env.DB.prepare(
                        `INSERT INTO clan_history (clan_tag, clan_name, total_trophies, member_count, required_trophies) VALUES (?, ?, ?, ?, ?)`
                    ).bind(
                        data.tag,
                        data.name,
                        data.trophies,
                        Array.isArray(data.members) ? data.members.length : 0,
                        data.requiredTrophies || 0
                    ).run();

                    if (Array.isArray(data.members) && data.members.length > 0) {
                        const stmts = data.members.map((m) =>
                            context.env.DB.prepare(
                                `INSERT INTO player_history (player_tag, player_name, trophies) VALUES (?, ?, ?)`
                            ).bind(m.tag, m.name, m.trophies)
                        );
                        await context.env.DB.batch(stmts);
                    }
                } catch (e) {
                    console.error('D1 Error:', e);
                }
            })());
        }

        return jsonResponse(data, {
            status: response.status,
            request: context.request,
            cacheControl: 'public, max-age=7200, s-maxage=7200, stale-while-revalidate=3600'
        });
    } catch (error) {
        console.error('getClan error:', error);
        return jsonResponse(
            { error: 'Error interno al consultar clan' },
            { status: 500, request: context.request, cacheControl: 'no-store' }
        );
    }
}
