export const APP_VERSION = '2.2.0';

export const APP_CONFIG = {
    APP_NAME: 'The Eminence',
    VERSION: APP_VERSION,
    DEFAULT_CLAN_KEY: 'clan1',
    DEFAULT_CLAN_TAG: 'UPYY88GY',
    CLANS: {
        clan1: {
            key: 'clan1',
            queryValue: '1',
            tag: 'UPYY88GY',
            name: 'TeamRoyale',
            shortLabel: 'TeamRoyale',
            description: 'Estadísticas en vivo de TeamRoyale en The Eminence, tracker independiente de Brawl Stars. Consulta copas, miembros, progreso histórico y podio semanal.'
        },
        clan2: {
            key: 'clan2',
            queryValue: '2',
            tag: '82YP0QURC',
            name: 'Team Royale 2',
            shortLabel: 'Team Royale 2',
            description: 'Estadísticas en vivo de Team Royale 2 en The Eminence, tracker independiente de Brawl Stars. Consulta copas, miembros, progreso histórico y podio semanal.'
        },
        clan3: {
            key: 'clan3',
            queryValue: '3',
            tag: '889V0L9Y9',
            name: 'Team Royale 3',
            shortLabel: 'Team Royale 3',
            description: 'Estadísticas en vivo de Team Royale 3 en The Eminence, tracker independiente de Brawl Stars. Consulta copas, miembros, progreso histórico y podio semanal.'
        }
    },
    ORBIT_FEATURED_PLAYER: {
        tag: '#YPLYVQVLL',
        name: '🪷アレックス🪷',
        iconId: 28000889
    },
    API_ENDPOINTS: {
        CLAN: '/getClan',
        PLAYER: '/getPlayer',
        HISTORY: '/getHistory',
        PODIUM: '/getPodium',
        REPORT: '/getReport',
        REPORT_DATES: '/getReportDates'
    },
    LIVE_SERVER_PORTS: ['5500', '5501', '5502'],
    PRODUCTION_ORIGIN: 'https://the-eminence.pages.dev',
    EXTERNAL_LIBS: {
        HTML2CANVAS: {
            src: 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
            integrity: 'sha384-ZZ1pncU3bQe8y31yfZdMFdSpttDoPmOZg2wguVK9almUodir1PghgT0eY7Mrty8H'
        },
        JSPDF: {
            src: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/4.2.1/jspdf.umd.min.js',
            integrity: 'sha512-plOdviVmws4Y3JAvbnpfKb2hVxKM1lCwsi3vmElYRj+tiDLffZ4FVUj5a8vyKJ9pIgl8JCAHEJ4D1iUKBecswg=='
        }
    }
};

export function resolveClanKey(search = '', hash = '') {
    const clans = Object.values(APP_CONFIG.CLANS);
    const params = new URLSearchParams(search || '');
    const clanParam = (params.get('clan') || '').trim().replace(/^#/, '').toLowerCase();

    if (clanParam) {
        const matchedByParam = clans.find((clan) =>
            clanParam === clan.queryValue.toLowerCase() ||
            clanParam === clan.key.toLowerCase() ||
            clanParam === clan.tag.toLowerCase()
        );
        if (matchedByParam) return matchedByParam.key;
    }

    const cleanHash = (hash || '').trim().toLowerCase();
    if (cleanHash) {
        const matchedByHash = clans.find((clan) =>
            cleanHash === `#${clan.key.toLowerCase()}` ||
            cleanHash === `#clan=${clan.queryValue.toLowerCase()}` ||
            cleanHash === `#${clan.queryValue.toLowerCase()}` ||
            cleanHash === `#${clan.tag.toLowerCase()}`
        );
        if (matchedByHash) return matchedByHash.key;
    }

    return APP_CONFIG.DEFAULT_CLAN_KEY;
}

const LOCAL_HOST_PATTERN = /^(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|[a-z0-9-]+\.local)$/i;

export function resolveApiBase(loc = (typeof window !== 'undefined' ? window.location : null)) {
    if (!loc) return '';
    const isLocalHost = LOCAL_HOST_PATTERN.test(loc.hostname || '');
    if (isLocalHost && APP_CONFIG.LIVE_SERVER_PORTS.includes(String(loc.port))) {
        return APP_CONFIG.PRODUCTION_ORIGIN;
    }
    return '';
}

export function buildApiUrl(endpoint, loc) {
    return `${resolveApiBase(loc)}${endpoint}`;
}
