const ALLOWED_DAYS = new Set([7, 30, 9999]);
const ALLOWED_CLAN_TAGS = new Set(['UPYY88GY', '82YP0QURC', '889V0L9Y9']);
const ALLOWED_ORIGINS = [
    'https://the-eminence.pages.dev',
    /^https:\/\/[a-z0-9-]+\.the-eminence\.pages\.dev$/i,
    /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|[a-z0-9-]+\.local)(:\d+)?$/i
];
const API_SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'"
};
const RATE_LIMIT_BUCKETS = new Map();
const RATE_LIMIT_MAX_KEYS = 1000;

export function isAllowedClanTag(rawTag) {
    const clean = normalizeTag(rawTag, { withHash: false });
    return Boolean(clean && ALLOWED_CLAN_TAGS.has(clean));
}

export function isOriginAllowed(origin) {
    if (!origin) return true;
    return ALLOWED_ORIGINS.some((rule) =>
        typeof rule === 'string' ? rule === origin : rule.test(origin)
    );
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
    if (origin && !isOriginAllowed(origin)) {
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
    return null;
}

export function rejectDisallowedOrigin(request) {
    const origin = request?.headers?.get('Origin');
    if (origin && !isOriginAllowed(origin)) {
        return jsonResponse({ error: 'Origen no autorizado' }, { status: 403, request });
    }
    return null;
}

export function checkRateLimit(request, { key = 'api', limit = 60, windowMs = 60000 } = {}) {
    const forwardedFor = request?.headers?.get('X-Forwarded-For');
    const clientIp = request?.headers?.get('CF-Connecting-IP')
        || (forwardedFor ? forwardedFor.split(',')[0].trim() : '')
        || 'local';
    const bucketKey = `${key}:${clientIp}`;
    const now = Date.now();

    if (RATE_LIMIT_BUCKETS.size >= RATE_LIMIT_MAX_KEYS) {
        for (const [storedKey, entry] of RATE_LIMIT_BUCKETS.entries()) {
            if (entry.resetAt <= now) {
                RATE_LIMIT_BUCKETS.delete(storedKey);
            }
        }
        if (RATE_LIMIT_BUCKETS.size >= RATE_LIMIT_MAX_KEYS) {
            RATE_LIMIT_BUCKETS.clear();
        }
    }

    let entry = RATE_LIMIT_BUCKETS.get(bucketKey);
    if (!entry || entry.resetAt <= now) {
        entry = { count: 0, resetAt: now + windowMs };
        RATE_LIMIT_BUCKETS.set(bucketKey, entry);
    }

    entry.count += 1;
    if (entry.count > limit) {
        const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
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
