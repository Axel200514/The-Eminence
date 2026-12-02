import { formatNumber, formatSignedNumber, getLocalDateString, parseUtcDate } from './formatters.js?v=2.2.0';

function readCssToken(name, fallback) {
    if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
        return fallback;
    }
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
}

function toTranslucentColor(color, alpha = 0.1) {
    const raw = String(color || '').trim();
    const rgbaMatch = raw.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (rgbaMatch) {
        return `rgba(${rgbaMatch[1]}, ${rgbaMatch[2]}, ${rgbaMatch[3]}, ${alpha})`;
    }
    const hexMatch = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hexMatch) {
        let hex = hexMatch[1];
        if (hex.length === 3) {
            hex = `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
        }
        const r = Number.parseInt(hex.slice(0, 2), 16);
        const g = Number.parseInt(hex.slice(2, 4), 16);
        const b = Number.parseInt(hex.slice(4, 6), 16);
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    return raw;
}

function getChartTheme() {
    const neon = readCssToken('--accent-neon', '#00e5ff');
    const green = readCssToken('--accent-green', '#00ff88');
    const red = readCssToken('--accent-red', '#ff3366');
    const textMain = readCssToken('--text-main', '#ffffff');
    const textSecondary = readCssToken('--text-secondary', '#b3b5c6');
    const textMuted = readCssToken('--text-muted', '#6b6d80');
    const bgMain = readCssToken('--bg-main', '#0a0a0f');

    return {
        neon,
        green,
        red,
        textMain,
        textSecondary,
        textMuted,
        bgMain,
        tooltipBg: toTranslucentColor(bgMain, 0.94),
        gridSubtle: toTranslucentColor(textMain, 0.05),
        gridFaint: toTranslucentColor(textMain, 0.03),
        gridZero: toTranslucentColor(neon, 0.25)
    };
}

function createAutoHideTooltipPlugin(delayMs = 3000) {
    return {
        id: 'autoHideTooltip',
        afterEvent(chart, args) {
            const eventType = args?.event?.type;
            if (!eventType) return;
            if (eventType === 'mouseout') {
                if (chart.$tooltipHideTimer) {
                    clearTimeout(chart.$tooltipHideTimer);
                    chart.$tooltipHideTimer = null;
                }
                return;
            }
            const active = chart.tooltip?.getActiveElements?.() || [];
            if (active.length === 0) return;

            if (chart.$tooltipHideTimer) {
                clearTimeout(chart.$tooltipHideTimer);
            }
            chart.$tooltipHideTimer = setTimeout(() => {
                chart.$tooltipHideTimer = null;
                if (!chart.canvas || !chart.tooltip) return;
                chart.setActiveElements([]);
                chart.tooltip.setActiveElements([], { x: 0, y: 0 });
                chart.update('none');
            }, delayMs);
        }
    };
}

export class ChartManager {
    static instances = {};

    static destroy(canvasId) {
        const instance = this.instances[canvasId];
        if (instance) {
            if (instance.$tooltipHideTimer) {
                clearTimeout(instance.$tooltipHideTimer);
                instance.$tooltipHideTimer = null;
            }
            instance.destroy();
            delete this.instances[canvasId];
        }
    }

    static setEmptyState(canvas, message) {
        const container = canvas?.parentElement;
        if (!container) return;

        let emptyEl = container.querySelector('.chart-empty-state');
        if (!message) {
            if (emptyEl) emptyEl.remove();
            return;
        }

        if (!emptyEl) {
            emptyEl = document.createElement('div');
            emptyEl.className = 'chart-empty-state';
            container.appendChild(emptyEl);
        }
        emptyEl.textContent = message;
    }

    static render(canvasId, type, dataArray, label, color, emptyMessage = 'Sin datos histÃ³ricos en este perÃ­odo.') {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;

        this.destroy(canvasId);

        if (!dataArray || !Array.isArray(dataArray) || dataArray.length === 0) {
            this.setEmptyState(canvas, emptyMessage);
            return;
        }

        const parsedRows = dataArray
            .map((d) => {
                if (!d || !d.recorded_at) return null;
                const parsed = parseUtcDate(d.recorded_at);
                if (!parsed) return null;
                return { ...d, _parsedDate: parsed };
            })
            .filter(Boolean)
            .sort((a, b) => a._parsedDate - b._parsedDate);

        const dailyMap = new Map();
        parsedRows.forEach((d) => {
            dailyMap.set(getLocalDateString(d._parsedDate), d);
        });

        const cleanData = [...dailyMap.values()];

        if (cleanData.length === 0) {
            this.setEmptyState(canvas, emptyMessage);
            return;
        }

        this.setEmptyState(canvas, null);
        if (typeof Chart === 'undefined') return;

        const theme = getChartTheme();
        const plotData = cleanData.length === 1 ? [cleanData[0], cleanData[0]] : cleanData;
        const labels = plotData.map((d) => d._parsedDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
        const data = plotData.map((d) => (type === 'clan' ? d.total_trophies : d.trophies));

        const yAxisConfig = {
            ticks: {
                color: theme.textMuted,
                callback: (value) => formatNumber(Number(value))
            },
            grid: { color: theme.gridSubtle },
            grace: '5%'
        };

        this.instances[canvasId] = new Chart(canvas, {
            type: 'line',
            plugins: [createAutoHideTooltipPlugin(3000)],
            data: {
                labels,
                datasets: [{
                    label,
                    data,
                    borderColor: color,
                    backgroundColor: toTranslucentColor(color, 0.1),
                    borderWidth: 3,
                    pointRadius: 4,
                    pointBackgroundColor: theme.bgMain,
                    pointBorderColor: color,
                    pointBorderWidth: 2,
                    fill: true,
                    tension: 0.3
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: 'index',
                        intersect: false,
                        backgroundColor: theme.tooltipBg,
                        titleColor: theme.neon,
                        bodyColor: theme.textMain,
                        borderColor: theme.neon,
                        borderWidth: 1
                    }
                },
                scales: {
                    x: { ticks: { color: theme.textMuted, maxTicksLimit: 7 }, grid: { display: false } },
                    y: yAxisConfig
                }
            }
        });
    }

    static renderBar(canvasId, items, emptyMessage = 'Sin datos suficientes para calcular variaciones.') {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;

        this.destroy(canvasId);

        if (!items || !Array.isArray(items) || items.length === 0) {
            this.setEmptyState(canvas, emptyMessage);
            return;
        }

        this.setEmptyState(canvas, null);
        if (typeof Chart === 'undefined') return;

        this.instances[canvasId] = new Chart(canvas, buildBarConfig(items, { animated: true, responsive: true }));
    }

    static renderDetailedLine(canvasId, points, emptyMessage = 'Sin datos histÃ³ricos en este perÃ­odo.') {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;

        this.destroy(canvasId);

        if (!points || !Array.isArray(points) || points.length === 0) {
            this.setEmptyState(canvas, emptyMessage);
            return;
        }

        this.setEmptyState(canvas, null);
        if (typeof Chart === 'undefined') return;

        this.instances[canvasId] = new Chart(canvas, buildDetailedLineConfig(points, { animated: true, responsive: true }));
    }

}
