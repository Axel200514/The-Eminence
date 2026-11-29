import {
    MONTH_SHORT_NAMES,
    formatNumber,
    getLocalDateString,
    parseUtcDate
} from '../../shared/utils/formatters.js?v=2.2.0';

export const PERIOD_CONFIG = {
    week: {
        label: 'Semana',
        avgLabel: 'Promedio / DÃ­a',
        avgUnit: 'dÃ­a',
        bestLabel: 'Mejor DÃ­a',
        worstLabel: 'Peor DÃ­a',
        bucketBy: 'day'
    },
    month: {
        label: 'Mensual',
        avgLabel: 'Promedio / Semana',
        avgUnit: 'sem',
        bestLabel: 'Mejor Semana',
        worstLabel: 'Peor Semana',
        bucketBy: 'week'
    },
    all: {
        label: 'HistÃ³rico',
        avgLabel: 'Promedio / Mes',
        avgUnit: 'mes',
        bestLabel: 'Mejor Mes',
        worstLabel: 'Peor Mes',
        bucketBy: 'month'
    }
};

export const MODE_TITLES = {
    line: 'EVOLUCIÃ“N DE COPAS',
    bars: 'SUBIDA DIARIA DE COPAS'
};

export function getGainClass(value) {
    if (value > 0) return 'gain-good';
    if (value < 0) return 'gain-risk';
    return 'gain-neutral';
}

export function daysToPeriodType(days) {
    const num = Number(days);
    if (num === 30) return 'month';
    if (num === 9999) return 'all';
    return 'week';
}

export function getThuWeekStart(date) {
    const dayOfWeek = date.getDay();
    const daysSinceThu = (dayOfWeek - 4 + 7) % 7;
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysSinceThu);
}

function formatWeekLabel(weekStart) {
    const weekEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6);
    const startMonth = MONTH_SHORT_NAMES[weekStart.getMonth()];
    const endMonth = MONTH_SHORT_NAMES[weekEnd.getMonth()];
    return weekStart.getMonth() === weekEnd.getMonth()
        ? `${weekStart.getDate()}-${weekEnd.getDate()} ${startMonth}`
        : `${weekStart.getDate()} ${startMonth} - ${weekEnd.getDate()} ${endMonth}`;
}

function getBucketDescriptor(entry, bucketBy) {
    if (bucketBy === 'month') {
        const [yearStr, monthStr] = entry.dateKey.split('-');
        const monthIdx = Math.max(0, Number.parseInt(monthStr, 10) - 1);
        return {
            key: entry.monthKey,
            label: `${MONTH_SHORT_NAMES[monthIdx]} ${yearStr}`
        };
    }

    if (bucketBy === 'week') {
        return {
            key: entry.weekKey,
            label: entry.weekLabel
        };
    }

    return {
        key: entry.dateKey,
        label: entry.shortLabel
    };
}

export function buildPeriodStats(dailyEntries, startTrophies, netGain, periodConfig) {
    const bucketMap = new Map();

    dailyEntries.forEach((entry) => {
        const descriptor = getBucketDescriptor(entry, periodConfig.bucketBy);
        if (!bucketMap.has(descriptor.key)) {
            bucketMap.set(descriptor.key, { label: descriptor.label, items: [] });
        }
        bucketMap.get(descriptor.key).items.push(entry);
    });

    const buckets = [];
    let prevEnd = startTrophies;

    bucketMap.forEach((bucket) => {
        const last = bucket.items[bucket.items.length - 1];
        const delta = last.endTrophies - prevEnd;
        prevEnd = last.endTrophies;
        buckets.push({
            label: bucket.label,
            delta,
            dayCount: bucket.items.length
        });
    });

    const multiDayBuckets = periodConfig.bucketBy === 'day'
        ? buckets
        : buckets.filter((b) => b.dayCount >= 2);
    const statPool = multiDayBuckets.length >= 2 ? multiDayBuckets : buckets;

    let bestBucket = statPool[0] || null;
    let worstBucket = statPool[0] || null;
    let poolSum = 0;

    statPool.forEach((b) => {
        poolSum += b.delta;
        if (bestBucket && b.delta > bestBucket.delta) bestBucket = b;
        if (worstBucket && b.delta < worstBucket.delta) worstBucket = b;
    });

    const avgValue = periodConfig.bucketBy === 'day'
        ? Math.round(netGain / Math.max(1, buckets.length))
        : Math.round(poolSum / Math.max(1, statPool.length));

    return { avgValue, bestBucket, worstBucket };
}

