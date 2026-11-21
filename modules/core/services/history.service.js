import { HttpService } from './http.service.js?v=2.1.0';
import { APP_CONFIG, buildApiUrl } from '../../../app/app.config.js?v=2.1.0';

const cachedDatesByKey = new Map();
const pendingDatesByKey = new Map();

export class HistoryService {
    static async getAvailableDates(clanTag = null) {
        const cleanTag = clanTag ? String(clanTag).trim().replace(/^#/, '').toUpperCase() : '';
        const cacheKey = cleanTag || '__all__';

        const cached = cachedDatesByKey.get(cacheKey);
        if (cached && cached.length > 0) return cached;

        if (pendingDatesByKey.has(cacheKey)) {
            return await pendingDatesByKey.get(cacheKey);
        }

        const promise = (async () => {
            try {
                const query = cleanTag ? `?tag=${encodeURIComponent(cleanTag)}` : '';
                const data = await HttpService.get(buildApiUrl(`${APP_CONFIG.API_ENDPOINTS.REPORT_DATES}${query}`));
                const dates = (data || []).map((d) => d.record_date).filter(Boolean).sort();
                cachedDatesByKey.set(cacheKey, dates);
                return dates;
            } catch (e) {
                console.warn('No se pudieron cargar fechas para el reporte:', e);
                return [];
            } finally {
                pendingDatesByKey.delete(cacheKey);
            }
        })();

        pendingDatesByKey.set(cacheKey, promise);
        return await promise;
    }

    static clearDatesCache() {
        cachedDatesByKey.clear();
    }

    static async getHistory(type, tag, days = 7, options = {}) {
        const cleanTag = String(tag).trim().replace(/^#/, '');
        const url = buildApiUrl(`${APP_CONFIG.API_ENDPOINTS.HISTORY}?type=${encodeURIComponent(type)}&tag=${encodeURIComponent(cleanTag)}&days=${encodeURIComponent(days)}`);
        return await HttpService.get(url, options);
    }

    static async getReport(start, end, tags = []) {
        const cleanTags = [...new Set(tags.map((t) => String(t).trim().replace(/^#/, '')).filter(Boolean))];
        if (cleanTags.length === 0) return [];

        const chunks = [];
        for (let i = 0; i < cleanTags.length; i += 40) {
            chunks.push(cleanTags.slice(i, i + 40));
        }

        const promises = chunks.map((chunk) => {
            const url = buildApiUrl(`${APP_CONFIG.API_ENDPOINTS.REPORT}?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&tags=${encodeURIComponent(chunk.join(','))}`);
            return HttpService.get(url);
        });

        return (await Promise.all(promises)).flat();
    }

    static async getPodium(tags, days = 7, period = 'current', clanTag = null) {
        const cleanTags = [...new Set(tags.map((t) => String(t).trim().replace(/^#/, '').toUpperCase()).filter(Boolean))];
        if (cleanTags.length === 0) return [];

        const tzOffset = new Date().getTimezoneOffset();
        const chunks = [];
        for (let i = 0; i < cleanTags.length; i += 60) {
            chunks.push(cleanTags.slice(i, i + 60));
        }

        const promises = chunks.map((chunk) => {
            const url = buildApiUrl(
                `${APP_CONFIG.API_ENDPOINTS.PODIUM}?tags=${encodeURIComponent(chunk.join(','))}&days=${encodeURIComponent(days)}&period=${encodeURIComponent(period)}&tzOffset=${encodeURIComponent(tzOffset)}`
            );
            return HttpService.get(url);
        });

        const rows = (await Promise.all(promises)).flat();
        return rows.map((row) => {
            const rawTag = String(row?.player_tag || '').trim();
            const normalizedTag = rawTag.startsWith('#') ? rawTag : `#${rawTag}`;
            return {
                ...row,
                player_tag: normalizedTag
            };
        });
    }
}
