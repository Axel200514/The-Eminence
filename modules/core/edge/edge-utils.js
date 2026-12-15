const ALLOWED_DAYS = new Set([7, 30, 9999]);
const ALLOWED_CLAN_TAGS = new Set(['UPYY88GY', '82YP0QURC', '889V0L9Y9']);
const ALLOWED_ORIGINS = [
    'https://the-eminence.pages.dev',
    /^https:\/\/[a-z0-9-]+\.the-eminence\.pages\.dev$/i,
    /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|[a-z0-9-]+\.local):(5500|5501|5502)$/i
];
const BLOCKED_UA_PATTERN = /\b(curl|wget|python-requests|python-urllib|aiohttp|httpx|scrapy|go-http-client|libwww-perl|node-fetch|axios|undici|postmanruntime|insomnia|headlesschrome|phantomjs|slimerjs|selenium|puppeteer|playwright)\b|^java\/|^php\//i;
const MAX_URL_LENGTH = 2048;
const API_SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"
};
const RATE_LIMIT_BUCKETS = new Map();
const RATE_LIMIT_MAX_KEYS = 2000;
const GLOBAL_RATE_LIMIT = 150;
const GLOBAL_WINDOW_MS = 60000;
const PENALTY_STRIKE_THRESHOLD = 3;
const PENALTY_WINDOW_MS = 5 * 60 * 1000;

export function isAllowedClanTag(rawTag) {
    const clean = normalizeTag(rawTag, { withHash: false });
    return Boolean(clean && ALLOWED_CLAN_TAGS.has(clean));
}

export function isOriginAllowed(origin) {
    if (!origin) return false;
    return ALLOWED_ORIGINS.some((rule) =>
        typeof rule === 'string' ? rule === origin : rule.test(origin)
    );
}

function extractRefererOrigin(referer) {
    if (!referer) return '';
    try {
        return new URL(referer).origin;
    } catch {
        return '';
    }
}

export function getCorsHeaders(request) {
    const origin = request?.headers?.get('Origin');
    const headers = {
        'Vary': 'Origin',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Max-Age': '86400'
    };

    if (origin && isOriginAllowed(origin)) {
        headers['Access-Control-Allow-Origin'] = origin;
    }

    return headers;
}

export function jsonResponse(data, { status = 200, request = null, cacheControl = 'no-store', extraHeaders = {} } = {}) {
    const cors = getCorsHeaders(request);
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json',
            'Cache-Control': cacheControl,
            ...API_SECURITY_HEADERS,
            ...cors,
            ...extraHeaders
        }
    });
}

export function optionsResponse(request) {
    const origin = request?.headers?.get('Origin');
    if (!origin || !isOriginAllowed(origin)) {
        return new Response(null, { status: 403, headers: { 'Vary': 'Origin', ...API_SECURITY_HEADERS } });
    }
    return new Response(null, {
        status: 204,
        headers: {
            ...API_SECURITY_HEADERS,
            ...getCorsHeaders(request)
        }
    });
}

export function rejectDisallowedMethod(request) {
    const method = request?.method || 'GET';
    if (method !== 'GET' && method !== 'OPTIONS') {
        return jsonResponse(
            { error: 'Método no permitido' },
            { status: 405, request, extraHeaders: { 'Allow': 'GET, OPTIONS' } }
        );
    }
    if ((request?.url || '').length > MAX_URL_LENGTH) {
        return jsonResponse({ error: 'Solicitud demasiado larga' }, { status: 414, request });
    }
    return null;
}

export function rejectDisallowedOrigin(request) {
    const ua = (request?.headers?.get('User-Agent') || '').trim();
    if (!ua || BLOCKED_UA_PATTERN.test(ua)) {
        return jsonResponse({ error: 'Acceso no autorizado' }, { status: 403, request });
    }

    const fetchMode = (request?.headers?.get('Sec-Fetch-Mode') || '').toLowerCase();
    const fetchDest = (request?.headers?.get('Sec-Fetch-Dest') || '').toLowerCase();
    if (fetchMode === 'navigate' || fetchDest === 'document') {
        return jsonResponse({ error: 'Acceso no autorizado' }, { status: 403, request });
    }

    const origin = request?.headers?.get('Origin');
    if (origin) {
        if (!isOriginAllowed(origin)) {
            return jsonResponse({ error: 'Origen no autorizado' }, { status: 403, request });
        }
        return null;
    }

    const referer = request?.headers?.get('Referer');
    if (referer) {
        const refererOrigin = extractRefererOrigin(referer);
        if (!refererOrigin || !isOriginAllowed(refererOrigin)) {
            return jsonResponse({ error: 'Origen no autorizado' }, { status: 403, request });
        }
        return null;
    }

    const fetchSite = (request?.headers?.get('Sec-Fetch-Site') || '').toLowerCase();
    if (fetchSite === 'same-origin') {
        return null;
    }

    return jsonResponse({ error: 'Origen no autorizado' }, { status: 403, request });
}

function pruneRateLimitBuckets(now) {
    if (RATE_LIMIT_BUCKETS.size < RATE_LIMIT_MAX_KEYS) return;
    for (const [storedKey, entry] of RATE_LIMIT_BUCKETS.entries()) {
        if (entry.resetAt <= now && (!entry.blockedUntil || entry.blockedUntil <= now)) {
            RATE_LIMIT_BUCKETS.delete(storedKey);
        }
    }
    if (RATE_LIMIT_BUCKETS.size >= RATE_LIMIT_MAX_KEYS) {
        const toEvict = Math.ceil(RATE_LIMIT_MAX_KEYS * 0.2);
        let removed = 0;
        for (const storedKey of RATE_LIMIT_BUCKETS.keys()) {
            RATE_LIMIT_BUCKETS.delete(storedKey);
            removed += 1;
            if (removed >= toEvict) break;
        }
    }
}

function evaluateBucket(bucketKey, limit, windowMs, now) {
    let entry = RATE_LIMIT_BUCKETS.get(bucketKey);

    if (entry?.blockedUntil && entry.blockedUntil > now) {
        return Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000));
    }

    if (!entry || entry.resetAt <= now) {
        entry = { count: 0, resetAt: now + windowMs, strikes: 0, blockedUntil: 0 };
        RATE_LIMIT_BUCKETS.set(bucketKey, entry);
    }

    entry.count += 1;
    if (entry.count > limit) {
        entry.strikes += 1;
        if (entry.strikes >= PENALTY_STRIKE_THRESHOLD) {
            entry.blockedUntil = now + PENALTY_WINDOW_MS;
            return Math.ceil(PENALTY_WINDOW_MS / 1000);
        }
        return Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    }

    return 0;
}

export function checkRateLimit(request, { key = 'api', limit = 60, windowMs = 60000 } = {}) {
    const forwardedFor = request?.headers?.get('X-Forwarded-For');
    const clientIp = request?.headers?.get('CF-Connecting-IP')
        || (forwardedFor ? forwardedFor.split(',')[0].trim() : '')
        || 'local';
    const now = Date.now();

    pruneRateLimitBuckets(now);

    const globalRetry = evaluateBucket(`__global__:${clientIp}`, GLOBAL_RATE_LIMIT, GLOBAL_WINDOW_MS, now);
    const endpointRetry = globalRetry > 0 ? 0 : evaluateBucket(`${key}:${clientIp}`, limit, windowMs, now);
    const retryAfterSeconds = globalRetry || endpointRetry;

    if (retryAfterSeconds > 0) {
        return jsonResponse(
            { error: 'Demasiadas solicitudes. Intenta nuevamente en unos segundos.' },
            {
                status: 429,
                request,
                cacheControl: 'no-store',
                extraHeaders: { 'Retry-After': String(retryAfterSeconds) }
            }
        );
    }

    return null;
}

export async function parseJsonSafely(response) {
    const rawText = await response.text();
    if (!rawText) {
        return { ok: false, data: null, rawText: '' };
    }
    try {
        return { ok: true, data: JSON.parse(rawText), rawText };
    } catch {
        return { ok: false, data: null, rawText };
    }
}

export function validateDays(rawDays, defaultValue = 7) {
    if (rawDays === null || rawDays === undefined || rawDays === '') {
        return { valid: true, value: defaultValue };
    }
    if (!/^\d+$/.test(String(rawDays).trim())) {
        return { valid: false, error: 'Parámetro days inválido. Valores permitidos: 7, 30, 9999.' };
    }
    const parsed = Number.parseInt(String(rawDays).trim(), 10);
    if (!ALLOWED_DAYS.has(parsed)) {
        return { valid: false, error: 'Parámetro days inválido. Valores permitidos: 7, 30, 9999.' };
    }
    return { valid: true, value: parsed };
}

export function normalizeTag(rawTag, { withHash = true } = {}) {
    if (typeof rawTag !== 'string') return '';
    const cleaned = rawTag.trim().replace(/^%23/i, '').replace(/^#/, '').toUpperCase();
    if (!cleaned || !/^[A-Z0-9]+$/.test(cleaned)) return '';
    return withHash ? `#${cleaned}` : cleaned;
}

export function chunkArray(items, chunkSize = 80) {
    const chunks = [];
    for (let i = 0; i < items.length; i += chunkSize) {
        chunks.push(items.slice(i, i + chunkSize));
    }
    return chunks;
}
