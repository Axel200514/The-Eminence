import {
    checkRateLimit,
    chunkArray,
    jsonResponse,
    normalizeTag,
    optionsResponse,
    rejectDisallowedMethod,
    rejectDisallowedOrigin,
    validateDays
} from '../modules/core/edge/edge-utils.js';

const MAX_TAGS = 200;
const CHUNK_SIZE = 60;
const MAX_BASELINE_LOOKBACK_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

function formatSqlDayEnd(clientDate, tzOffsetMinutes) {
    const utcEndMs = Date.UTC(
        clientDate.getUTCFullYear(),
        clientDate.getUTCMonth(),
        clientDate.getUTCDate(),
        23,
        59,
        59
    ) + (tzOffsetMinutes * 60 * 1000);
    const utcEnd = new Date(utcEndMs);
    const year = utcEnd.getUTCFullYear();
    const month = String(utcEnd.getUTCMonth() + 1).padStart(2, '0');
    const day = String(utcEnd.getUTCDate()).padStart(2, '0');
    const hours = String(utcEnd.getUTCHours()).padStart(2, '0');
    const minutes = String(utcEnd.getUTCMinutes()).padStart(2, '0');
    const seconds = String(utcEnd.getUTCSeconds()).padStart(2, '0');
    return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

export async function onRequest(context) {
    if (context.request.method === 'OPTIONS') {
        return optionsResponse(context.request);
    }

    const methodError = rejectDisallowedMethod(context.request);
    if (methodError) return methodError;

    const originError = rejectDisallowedOrigin(context.request);
    if (originError) return originError;

    const rateLimitError = checkRateLimit(context.request, { key: 'getPodium', limit: 30, windowMs: 60000 });
    if (rateLimitError) return rateLimitError;

    const url = new URL(context.request.url);
    const tagsParam = url.searchParams.get('tags');
    const daysCheck = validateDays(url.searchParams.get('days'), 7);
    const tzOffsetParam = url.searchParams.get('tzOffset');
    const period = url.searchParams.get('period') || 'current';

    if (!context.env.DB) {
        console.error('Database not bound');
        return jsonResponse({ error: 'Servicio no disponible temporalmente' }, { status: 500, request: context.request });
    }
    if (!tagsParam) {
        return jsonResponse({ error: 'Missing tags' }, { status: 400, request: context.request });
    }
    if (!daysCheck.valid) {
        return jsonResponse({ error: daysCheck.error }, { status: 400, request: context.request });
    }
    if (period !== 'current' && period !== 'previous') {
        return jsonResponse({ error: 'Invalid period parameter' }, { status: 400, request: context.request });
    }

    let tzOffset = 360;
    if (tzOffsetParam !== null && tzOffsetParam !== '') {
        if (!/^-?\d+$/.test(tzOffsetParam.trim())) {
            return jsonResponse({ error: 'Invalid tzOffset parameter' }, { status: 400, request: context.request });
        }
        tzOffset = Number.parseInt(tzOffsetParam.trim(), 10);
        if (tzOffset < -840 || tzOffset > 840) {
            return jsonResponse({ error: 'tzOffset out of range' }, { status: 400, request: context.request });
        }
    }

    const tags = [...new Set(
        tagsParam.split(',').map((t) => normalizeTag(t, { withHash: true })).filter(Boolean)
    )];
    if (tags.length === 0) {
        return jsonResponse([], { status: 200, request: context.request, cacheControl: 'public, max-age=300' });
    }
    if (tags.length > MAX_TAGS) {
        return jsonResponse(
            { error: `Se excedió el límite máximo de ${MAX_TAGS} tags por consulta` },
            { status: 400, request: context.request }
        );
    }

    const now = new Date();
    const clientTime = new Date(now.getTime() - (tzOffset * 60 * 1000));
    const clientDay = clientTime.getUTCDay();
    const daysSinceWed = (clientDay - 3 + 7) % 7;
    const tagChunks = chunkArray(tags, CHUNK_SIZE);

    try {
        const results = [];

        if (period === 'previous') {
            const daysToClosedWed = daysSinceWed === 0 ? 7 : daysSinceWed;
            const daysToPrevWed = daysToClosedWed + 7;

            const startCutoff = new Date(clientTime.getTime() - (daysToPrevWed * DAY_MS));
            const endCutoff = new Date(clientTime.getTime() - (daysToClosedWed * DAY_MS));
            const startFloor = new Date(startCutoff.getTime() - (MAX_BASELINE_LOOKBACK_DAYS * DAY_MS));

            const startFloorStr = formatSqlDayEnd(startFloor, tzOffset);
            const startStr = formatSqlDayEnd(startCutoff, tzOffset);
            const endStr = formatSqlDayEnd(endCutoff, tzOffset);

            for (const chunk of tagChunks) {
                const placeholders = chunk.map(() => '?').join(',');
                const query = `
                    SELECT player_tag,
                           old_trophies,
                           end_trophies,
                           (end_trophies - old_trophies) as gain,
                           oldest_record
                    FROM (
                        SELECT p.player_tag,
                               COALESCE(
                                   (SELECT trophies FROM player_history h WHERE h.player_tag = p.player_tag AND h.recorded_at > ? AND h.recorded_at <= ? ORDER BY h.recorded_at DESC LIMIT 1),
                                   (SELECT trophies FROM player_history h WHERE h.player_tag = p.player_tag AND h.recorded_at > ? AND h.recorded_at <= ? ORDER BY h.recorded_at ASC LIMIT 1)
                               ) as old_trophies,
                               (SELECT trophies FROM player_history h WHERE h.player_tag = p.player_tag AND h.recorded_at > ? AND h.recorded_at <= ? ORDER BY h.recorded_at DESC LIMIT 1) as end_trophies,
                               COALESCE(
                                   (SELECT recorded_at FROM player_history h WHERE h.player_tag = p.player_tag AND h.recorded_at > ? AND h.recorded_at <= ? ORDER BY h.recorded_at DESC LIMIT 1),
                                   (SELECT recorded_at FROM player_history h WHERE h.player_tag = p.player_tag AND h.recorded_at > ? AND h.recorded_at <= ? ORDER BY h.recorded_at ASC LIMIT 1)
                               ) as oldest_record
                        FROM (
                            SELECT DISTINCT player_tag
                            FROM player_history
                            WHERE player_tag IN (${placeholders}) AND recorded_at > ? AND recorded_at <= ?
                        ) p
                    )
                    WHERE old_trophies IS NOT NULL AND end_trophies IS NOT NULL
                `;

                const { results: rows } = await context.env.DB.prepare(query).bind(
                    startFloorStr,
                    startStr,
                    startStr,
                    endStr,
                    startStr,
                    endStr,
                    startFloorStr,
                    startStr,
                    startStr,
                    endStr,
                    ...chunk,
                    startFloorStr,
                    endStr
                ).all();
                if (Array.isArray(rows)) results.push(...rows);
            }
        } else if (daysCheck.value === 7) {
            const daysToSubtract = daysSinceWed === 0 ? 7 : daysSinceWed;
            const cutoffDate = new Date(clientTime.getTime() - (daysToSubtract * DAY_MS));
            const baselineFloor = new Date(cutoffDate.getTime() - (MAX_BASELINE_LOOKBACK_DAYS * DAY_MS));
            const baselineFloorStr = formatSqlDayEnd(baselineFloor, tzOffset);
            const cutoffStr = formatSqlDayEnd(cutoffDate, tzOffset);

            for (const chunk of tagChunks) {
                const placeholders = chunk.map(() => '?').join(',');
                const query = `
                    SELECT player_tag,
                           old_trophies,
                           oldest_record
                    FROM (
                        SELECT p.player_tag,
                               COALESCE(
                                   (SELECT trophies FROM player_history h WHERE h.player_tag = p.player_tag AND h.recorded_at > ? AND h.recorded_at <= ? ORDER BY h.recorded_at DESC LIMIT 1),
                                   (SELECT trophies FROM player_history h WHERE h.player_tag = p.player_tag AND h.recorded_at > ? ORDER BY h.recorded_at ASC LIMIT 1)
                               ) as old_trophies,
                               COALESCE(
                                   (SELECT recorded_at FROM player_history h WHERE h.player_tag = p.player_tag AND h.recorded_at > ? AND h.recorded_at <= ? ORDER BY h.recorded_at DESC LIMIT 1),
                                   (SELECT recorded_at FROM player_history h WHERE h.player_tag = p.player_tag AND h.recorded_at > ? ORDER BY h.recorded_at ASC LIMIT 1)
                               ) as oldest_record
                        FROM (
                            SELECT DISTINCT player_tag
                            FROM player_history
                            WHERE player_tag IN (${placeholders}) AND recorded_at > ?
                        ) p
                    )
                    WHERE old_trophies IS NOT NULL
                `;

                const { results: rows } = await context.env.DB.prepare(query).bind(
                    baselineFloorStr,
                    cutoffStr,
                    cutoffStr,
                    baselineFloorStr,
                    cutoffStr,
                    cutoffStr,
                    ...chunk,
                    baselineFloorStr
                ).all();
                if (Array.isArray(rows)) results.push(...rows);
            }
        } else {
            const dateModifier = daysCheck.value === 9999 ? '-100 years' : `-${daysCheck.value} days`;

            for (const chunk of tagChunks) {
                const placeholders = chunk.map(() => '?').join(',');
                const query = `
                    SELECT player_tag,
                           oldest_record,
                           old_trophies
                    FROM (
                        SELECT player_tag,
                               FIRST_VALUE(recorded_at) OVER (PARTITION BY player_tag ORDER BY recorded_at ASC) as oldest_record,
                               FIRST_VALUE(trophies) OVER (PARTITION BY player_tag ORDER BY recorded_at ASC) as old_trophies,
                               ROW_NUMBER() OVER (PARTITION BY player_tag ORDER BY recorded_at ASC) as rn
                        FROM player_history
                        WHERE player_tag IN (${placeholders}) AND recorded_at >= datetime('now', ?)
                    )
                    WHERE rn = 1
                `;

                const { results: rows } = await context.env.DB.prepare(query).bind(...chunk, dateModifier).all();
                if (Array.isArray(rows)) results.push(...rows);
            }
        }

        return jsonResponse(results, {
            status: 200,
            request: context.request,
            cacheControl: 'public, max-age=300'
        });
    } catch (e) {
        console.error('getPodium error:', e);
        return jsonResponse({ error: 'Error interno al consultar podio' }, { status: 500, request: context.request });
    }
}
