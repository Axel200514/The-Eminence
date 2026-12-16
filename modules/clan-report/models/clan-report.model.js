import {
    MONTH_SHORT_NAMES,
    getLocalDateString,
    normalizeTag,
    parseUtcDate
} from '../../shared/utils/formatters.js?v=2.2.0';
import {
    formatWeekLabel,
    getThuWeekStart
} from '../../player-report/models/player-report.model.js?v=2.4.6';

export const CLAN_REPORT_THRESHOLDS = {
    week: 800,
    month: 2000,
    all: null
};

function extractUtcDateKey(raw, parsed) {
    const str = String(raw || '').trim();
    const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
    if (parsed instanceof Date && !Number.isNaN(parsed.getTime())) {
        return parsed.toISOString().slice(0, 10);
    }
    return '';
}

export function normalizeClanHistoryToDays(historyRows) {
    const validPoints = (Array.isArray(historyRows) ? historyRows : [])
        .map((entry) => {
            const parsed = parseUtcDate(entry?.recorded_at);
            const trophies = Number(entry?.total_trophies ?? entry?.trophies);
            if (!parsed || !Number.isFinite(trophies)) return null;
            const utcDate = extractUtcDateKey(entry?.recorded_at, parsed);
            return { parsed, trophies, utcDate };
        })
        .filter(Boolean)
        .sort((a, b) => a.parsed - b.parsed);

    if (validPoints.length === 0) return [];

    const dayBuckets = new Map();
    validPoints.forEach((point) => {
        const key = getLocalDateString(point.parsed);
        if (!dayBuckets.has(key)) {
            dayBuckets.set(key, []);
        }
        dayBuckets.get(key).push(point);
    });

    const dailyEntries = [];

    dayBuckets.forEach((bucket, dateKey) => {
        const first = bucket[0];
        const last = bucket[bucket.length - 1];
        const utcDates = bucket.map((p) => p.utcDate).filter(Boolean).sort();
        const weekStart = getThuWeekStart(last.parsed);

        dailyEntries.push({
            dateKey,
            minUtcDate: utcDates[0] || dateKey,
            maxUtcDate: utcDates[utcDates.length - 1] || dateKey,
            monthKey: dateKey.slice(0, 7),
            weekKey: getLocalDateString(weekStart),
            weekStart,
            weekLabel: formatWeekLabel(weekStart),
            firstTrophies: first.trophies,
            endTrophies: last.trophies,
            hasDelta: true
        });
    });

    return dailyEntries;
}

export function normalizeClanDatesFallback(dates) {
    const uniqueDates = [...new Set((Array.isArray(dates) ? dates : []).filter(Boolean))].sort();
    const dailyEntries = [];

    uniqueDates.forEach((dateStr) => {
        const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!match) return;
        const year = Number.parseInt(match[1], 10);
        const month = Number.parseInt(match[2], 10) - 1;
        const day = Number.parseInt(match[3], 10);
        const localDate = new Date(year, month, day);
        const dateKey = getLocalDateString(localDate);
        const weekStart = getThuWeekStart(localDate);

        dailyEntries.push({
            dateKey,
            minUtcDate: dateStr,
            maxUtcDate: dateStr,
            monthKey: dateKey.slice(0, 7),
            weekKey: getLocalDateString(weekStart),
            weekStart,
            weekLabel: formatWeekLabel(weekStart),
            firstTrophies: 0,
            endTrophies: 0,
            hasDelta: false
        });
    });

    return dailyEntries;
}

export function indexClanDailyEntries(source) {
    const daySet = new Set();
    const availableWeeks = new Map();
    const availableMonths = new Map();

    let globalStart = null;
    let globalEnd = null;

    source.forEach((entry, idx) => {
        daySet.add(entry.dateKey);
        const baseline = idx > 0 ? source[idx - 1].endTrophies : entry.firstTrophies;

        if (!globalStart || entry.minUtcDate < globalStart) globalStart = entry.minUtcDate;
        if (!globalEnd || entry.maxUtcDate > globalEnd) globalEnd = entry.maxUtcDate;

        if (!availableWeeks.has(entry.weekKey)) {
            availableWeeks.set(entry.weekKey, {
                label: entry.weekLabel,
                weekStart: entry.weekStart,
                startTrophies: baseline,
                entries: [],
                delta: 0,
                hasDelta: entry.hasDelta,
                startDate: entry.minUtcDate,
                endDate: entry.maxUtcDate
            });
        }
        const weekObj = availableWeeks.get(entry.weekKey);
        weekObj.entries.push(entry);
        if (entry.minUtcDate < weekObj.startDate) weekObj.startDate = entry.minUtcDate;
        if (entry.maxUtcDate > weekObj.endDate) weekObj.endDate = entry.maxUtcDate;
        if (entry.hasDelta) {
            weekObj.delta = entry.endTrophies - weekObj.startTrophies;
        }

        if (!availableMonths.has(entry.monthKey)) {
            const [yearStr, monthStr] = entry.monthKey.split('-');
            const monthIdx = Math.max(0, Number.parseInt(monthStr, 10) - 1);
            availableMonths.set(entry.monthKey, {
                shortLabel: `${MONTH_SHORT_NAMES[monthIdx]} ${yearStr}`,
                startTrophies: baseline,
                entries: [],
                delta: 0,
                hasDelta: entry.hasDelta,
                startDate: entry.minUtcDate,
                endDate: entry.maxUtcDate
            });
        }
        const monthObj = availableMonths.get(entry.monthKey);
        monthObj.entries.push(entry);
        if (entry.minUtcDate < monthObj.startDate) monthObj.startDate = entry.minUtcDate;
        if (entry.maxUtcDate > monthObj.endDate) monthObj.endDate = entry.maxUtcDate;
        if (entry.hasDelta) {
            monthObj.delta = entry.endTrophies - monthObj.startTrophies;
        }
    });

    const globalRange = globalStart && globalEnd
        ? { startDate: globalStart, endDate: globalEnd, label: 'Histórico' }
        : null;

    return { daySet, availableWeeks, availableMonths, globalRange };
}

export function resolveClanSelectionRange({
    period,
    selectedWeekKey,
    selectedMonthKey,
    availableWeeks,
    availableMonths,
    globalRange
}) {
    if (period === 'week') {
        const weekObj = availableWeeks.get(selectedWeekKey);
        if (!weekObj) return null;
        return { start: weekObj.startDate, end: weekObj.endDate, periodLabel: weekObj.label };
    }

    if (period === 'month') {
        const monthObj = availableMonths.get(selectedMonthKey);
        if (!monthObj) return null;
        return { start: monthObj.startDate, end: monthObj.endDate, periodLabel: monthObj.shortLabel };
    }

    if (!globalRange) return null;
    return { start: globalRange.startDate, end: globalRange.endDate, periodLabel: globalRange.label };
}

export function buildClanReportMetrics({
    reportRows = [],
    fullMemberList = [],
    period = 'week',
    start = '',
    end = '',
    periodLabel = 'Semana'
}) {
    const threshold = CLAN_REPORT_THRESHOLDS[period] ?? null;
    const historyMap = new Map();

    (reportRows || []).forEach((p) => {
        const startTrophies = Number.isFinite(Number(p.start_trophies)) ? Number(p.start_trophies) : 0;
        const endTrophies = Number.isFinite(Number(p.end_trophies)) ? Number(p.end_trophies) : startTrophies;
        historyMap.set(normalizeTag(p.player_tag), {
            player_tag: p.player_tag,
            player_name: p.player_name,
            gain: endTrophies - startTrophies,
            hasRecord: true
        });
    });

    const membersArray = Array.isArray(fullMemberList) ? fullMemberList : [];
    const rankedList = membersArray.length > 0
        ? membersArray.map((m) => {
            const record = historyMap.get(normalizeTag(m.tag || m.player_tag));
            return record || {
                player_tag: m.tag || m.player_tag,
                player_name: m.name || m.player_name,
                gain: 0,
                hasRecord: false
            };
        })
        : [...historyMap.values()];

    let netGain = 0;
    rankedList.forEach((p) => {
        if (p.hasRecord) netGain += p.gain;
    });

    rankedList.sort((a, b) => {
        if (a.hasRecord !== b.hasRecord) return a.hasRecord ? -1 : 1;
        return b.gain - a.gain;
    });

    const mvpPlayers = rankedList
        .filter((p) => p.hasRecord && (threshold !== null ? p.gain >= threshold : p.gain > 0))
        .slice(0, 5);
    const mvpTags = new Set(mvpPlayers.map((p) => normalizeTag(p.player_tag)));
    const restOfMembers = rankedList.filter((p) => !mvpTags.has(normalizeTag(p.player_tag)));

    return {
        period,
        threshold,
        start,
        end,
        periodLabel,
        netGain,
        activeCount: historyMap.size,
        totalCount: rankedList.length,
        mvpPlayers,
        restOfMembers
    };
}
