export const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const MONTH_SHORT_NAMES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export function formatNumber(num) {
    if (typeof num !== 'number' || Number.isNaN(num)) return '0';
    return new Intl.NumberFormat('es-NI').format(num);
}

export function formatSignedNumber(value) {
    const num = Number(value) || 0;
    const prefix = num > 0 ? '+' : '';
    return `${prefix}${formatNumber(num)}`;
}

export function normalizeTag(tag) {
    return String(tag || '').trim().replace(/^#/, '').toUpperCase();
}

export function sanitizeFilename(name, fallback = 'Archivo') {
    const cleaned = String(name || '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    return cleaned || fallback;
}

export function setAvatarImage(imgEl, url, { reveal = false } = {}) {
    if (!imgEl) return;
    imgEl.onerror = () => {
        imgEl.onerror = null;
        imgEl.src = getProfileIconUrl('28000000');
    };
    imgEl.src = url;
    if (reveal) {
        imgEl.classList.remove('hidden');
    }
}

export function formatRole(role) {
    const roles = {
        president: 'Presidente',
        vicePresident: 'Vicepresidente',
        senior: 'Veterano',
        member: 'Miembro'
    };
    return roles[role] || role;
}

export function getRoleBadgeClass(role) {
    const classes = {
        president: 'badge-president',
        vicePresident: 'badge-vp',
        senior: 'badge-senior',
        member: 'badge-member'
    };
    return classes[role] || 'badge-member';
}

export function getProfileIconUrl(iconId) {
    const defaultIcon = '28000000';
    const raw = String(iconId ?? '').trim();
    const id = /^\d+$/.test(raw) ? raw : defaultIcon;
    return `https://cdn.brawlify.com/profile-icons/regular/${id}.png`;
}

export function getBrawlerIconUrl(brawlerId) {
    const raw = String(brawlerId ?? '').trim();
    if (!/^\d+$/.test(raw)) return '';
    return `https://cdn.brawlify.com/brawlers/borderless/${raw}.png`;
}

export function getRankedIconUrl(rankName, basePath = 'styles/Icons/ranked/') {
    if (!rankName) return `${basePath}Bronze.png`;
    const league = rankName.split(' ')[0].toLowerCase();
    const map = {
        bronze: 'Bronze',
        silver: 'Silver',
        gold: 'Gold',
        diamond: 'Diamond',
        mythic: 'Mythic',
        legendary: 'Legendary',
        masters: 'Masters'
    };
    const name = map[league] || 'Bronze';
    return `${basePath}${name}.png`;
}

export function getFameIconUrl(fameTierName, basePath = 'styles/Icons/fame/') {
    if (!fameTierName) return `${basePath}global.png`;
    const tier = fameTierName.toLowerCase();
    if (tier.includes('starr') || tier.includes('force')) return `${basePath}starrforce.png`;
    if (tier.includes('alien')) return `${basePath}alien.png`;
    if (tier.includes('meteoric')) return `${basePath}meteoric.png`;
    if (tier.includes('solar')) return `${basePath}solar.png`;
    if (tier.includes('saturnian') || tier.includes('saturn')) return `${basePath}saturnian.png`;
    if (tier.includes('martian') || tier.includes('mars')) return `${basePath}martian.png`;
    if (tier.includes('lunar') || tier.includes('moon')) return `${basePath}lunar.png`;
    return `${basePath}global.png`;
}

export function parseUtcDate(dateStr) {
    if (!dateStr) return null;
    if (dateStr instanceof Date) {
        return Number.isNaN(dateStr.getTime()) ? null : dateStr;
    }
    const str = String(dateStr).trim();
    if (!str) return null;

    let normalized = str;
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        normalized = `${str}T00:00:00Z`;
    } else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(str) && !str.includes('T')) {
        normalized = str.replace(' ', 'T');
        if (!normalized.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(normalized)) {
            normalized += 'Z';
        }
    }

    const parsed = new Date(normalized);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function getLocalDateString(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

export function escapeCsvCell(value) {
    const raw = String(value ?? '');
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    const text = safe.replace(/"/g, '""');
    return `"${text}"`;
}

export function initDynamicYear() {
    const startYear = 2026;
    const currentYear = new Date().getFullYear();
    const yearText = currentYear > startYear ? `${startYear}-${currentYear}` : `${startYear}`;
    document.querySelectorAll('.copyright-year').forEach((el) => {
        el.textContent = yearText;
    });
}
