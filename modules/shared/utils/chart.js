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
        tooltipBg: toTranslucentColor(bgMain, 0.98),
        gridSubtle: toTranslucentColor(textMain, 0.05),
        gridFaint: toTranslucentColor(textMain, 0.03),
        gridZero: toTranslucentColor(neon, 0.25)
    };
}

function ensureInPlotTooltipPositioner() {
    if (typeof Chart === 'undefined' || !Chart.Tooltip?.positioners) return false;
    if (!Chart.Tooltip.positioners.inPlotArea) {
        Chart.Tooltip.positioners.inPlotArea = function inPlotArea(elements, eventPosition) {
            if (!elements || elements.length === 0) return false;
            const average = Chart.Tooltip.positioners.average;
            const pos = average ? average.call(this, elements, eventPosition) : null;
            if (!pos) return false;
            const area = this.chart?.chartArea;
            if (!area) return pos;
            const minY = area.top + 24;
            const maxY = area.bottom - 24;
            const clampedY = minY <= maxY ? Math.min(Math.max(pos.y, minY), maxY) : (area.top + area.bottom) / 2;
            return { x: pos.x, y: clampedY };
        };
    }
    return true;
}

function getSafeDevicePixelRatio() {
    if (typeof window === 'undefined') return 1;
    const dpr = Number(window.devicePixelRatio) || 1;
    return Math.max(1, Math.min(dpr, 2));
}

function createPixelRatioGuardPlugin() {
    return {
        id: 'pixelRatioGuard',
        beforeDraw(chart) {
            const dpr = chart.currentDevicePixelRatio || 1;
            const ctx = chart.ctx;
            if (!ctx || typeof ctx.getTransform !== 'function') return;
            const transform = ctx.getTransform();
            if (Math.abs(transform.a - dpr) > 0.01 || Math.abs(transform.d - dpr) > 0.01) {
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            }
        }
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

function buildBarConfig(items, { animated = true, responsive = true } = {}) {
    const theme = getChartTheme();
    const labels = items.map((item) => item.shortLabel);
    const deltas = items.map((item) => item.delta);
    const backgroundColors = deltas.map((delta) => {
        if (delta > 0) return toTranslucentColor(theme.green, 0.72);
        if (delta < 0) return toTranslucentColor(theme.red, 0.72);
        return toTranslucentColor(theme.textSecondary, 0.35);
    });
    const borderColors = deltas.map((delta) => {
        if (delta > 0) return theme.green;
        if (delta < 0) return theme.red;
        return theme.textMuted;
    });

    return {
        type: 'bar',
        plugins: responsive ? [createPixelRatioGuardPlugin(), createAutoHideTooltipPlugin(3000)] : [],
        data: {
            labels,
            datasets: [{
                label: 'Variación de copas',
                data: deltas,
                backgroundColor: backgroundColors,
                borderColor: borderColors,
                borderWidth: 1.5,
                borderRadius: 6,
                maxBarThickness: 42
            }]
        },
        options: {
            responsive,
            maintainAspectRatio: false,
            devicePixelRatio: getSafeDevicePixelRatio(),
            animation: animated ? { duration: 320, easing: 'easeOutQuart' } : false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: theme.tooltipBg,
                    titleColor: theme.neon,
                    bodyColor: theme.textMain,
                    borderColor: theme.neon,
                    borderWidth: 1,
                    callbacks: {
                        title: (ctxItems) => {
                            const entry = items[ctxItems?.[0]?.dataIndex ?? 0];
                            return entry?.tooltipTitle || entry?.shortLabel || '';
                        },
                        label: (ctx) => {
                            const entry = items[ctx.dataIndex];
                            if (!entry) return '';
                            const verb = entry.delta > 0 ? 'Subida' : (entry.delta < 0 ? 'Descenso' : 'Variación');
                            return `${verb}: ${formatSignedNumber(entry.delta)} copas (Cierre: ${entry.endTrophiesFormatted})`;
                        }
                    }
                }
            },
            scales: {
                x: {
                    ticks: { color: theme.textSecondary, maxRotation: 0, autoSkip: true, maxTicksLimit: 12 },
                    grid: { display: false }
                },
                y: {
                    beginAtZero: true,
                    ticks: {
                        color: theme.textMuted,
                        callback: (value) => (Number(value) === 0 ? '0' : formatSignedNumber(value))
                    },
                    grid: {
                        color: (ctx) => (ctx.tick && ctx.tick.value === 0 ? theme.gridZero : theme.gridSubtle)
                    }
                }
            }
        }
    };
}

function buildDetailedLineConfig(points, { animated = true, responsive = true } = {}) {
    const theme = getChartTheme();
    const plotPoints = points.length === 1 ? [points[0], points[0]] : points;
    const labels = plotPoints.map((p) => p.shortLabel);
    const values = plotPoints.map((p) => p.endTrophies);

    return {
        type: 'line',
        plugins: responsive ? [createPixelRatioGuardPlugin(), createAutoHideTooltipPlugin(3000)] : [],
        data: {
            labels,
            datasets: [{
                label: 'Copas',
                data: values,
                borderColor: theme.neon,
                backgroundColor: toTranslucentColor(theme.neon, 0.12),
                borderWidth: 2.5,
                pointRadius: plotPoints.length > 35 ? 2 : 4,
                pointHoverRadius: 5,
                pointBackgroundColor: theme.bgMain,
                pointBorderColor: theme.neon,
                pointBorderWidth: 2,
                fill: true,
                tension: 0.25
            }]
        },
        options: {
            responsive,
            maintainAspectRatio: false,
            devicePixelRatio: getSafeDevicePixelRatio(),
            animation: animated ? { duration: 320, easing: 'easeOutQuart' } : false,
            interaction: {
                mode: 'index',
                intersect: false
            },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: theme.tooltipBg,
                    titleColor: theme.neon,
                    bodyColor: theme.textMain,
                    borderColor: theme.neon,
                    borderWidth: 1,
                    callbacks: {
                        title: (ctxItems) => {
                            const entry = plotPoints[ctxItems?.[0]?.dataIndex ?? 0];
                            return entry?.tooltipTitle || '';
                        },
                        label: (ctx) => {
                            const entry = plotPoints[ctx.dataIndex];
                            if (!entry) return '';
                            return [
                                `Copas: ${entry.endTrophiesFormatted}`,
                                `Variación del día: ${formatSignedNumber(entry.delta)}`
                            ];
                        }
                    }
                }
            },
            scales: {
                x: {
                    ticks: { color: theme.textSecondary, maxRotation: 0, autoSkip: true, maxTicksLimit: 12 },
                    grid: { color: theme.gridFaint }
                },
                y: {
                    ticks: {
                        color: theme.textMuted,
                        callback: (value) => formatNumber(Number(value))
                    },
                    grid: { color: theme.gridSubtle },
                    grace: '5%'
                }
            }
        }
    };
}

export class ChartManager {
    static instances = {};

    static resetCanvasElement(canvas) {
        if (!canvas) return;
        canvas.removeAttribute('width');
        canvas.removeAttribute('height');
        canvas.style.removeProperty('width');
        canvas.style.removeProperty('height');
    }

    static schedulePostLayoutResize(canvasId, chart) {
        if (!chart || typeof requestAnimationFrame !== 'function') return;
        chart.$resizeRafId = requestAnimationFrame(() => {
            chart.$resizeRafId = null;
            if (this.instances[canvasId] !== chart) return;
            const canvas = chart.canvas;
            const parent = canvas?.parentElement;
            if (!canvas || !parent) return;
            const targetW = Math.floor(parent.clientWidth);
            const targetH = Math.floor(parent.clientHeight);
            if (targetW <= 0 || targetH <= 0) return;
            const dpr = chart.currentDevicePixelRatio || getSafeDevicePixelRatio();
            const expectedW = Math.floor(targetW * dpr);
            const expectedH = Math.floor(targetH * dpr);
            const transform = typeof chart.ctx?.getTransform === 'function' ? chart.ctx.getTransform() : null;
            const transformMismatch = transform && (Math.abs(transform.a - dpr) > 0.01 || Math.abs(transform.d - dpr) > 0.01);
            if (Math.abs(chart.width - targetW) > 1 || Math.abs(chart.height - targetH) > 1 || Math.abs(canvas.width - expectedW) > 2 || Math.abs(canvas.height - expectedH) > 2 || transformMismatch) {
                chart.resize(targetW, targetH);
                chart.update('none');
            }
        });
    }

    static destroy(canvasId) {
        const instance = this.instances[canvasId];
        if (instance) {
            const canvas = instance.canvas;
            if (instance.$tooltipHideTimer) {
                clearTimeout(instance.$tooltipHideTimer);
                instance.$tooltipHideTimer = null;
            }
            if (instance.$resizeRafId !== undefined && instance.$resizeRafId !== null && typeof cancelAnimationFrame === 'function') {
                cancelAnimationFrame(instance.$resizeRafId);
                instance.$resizeRafId = null;
            }
            instance.destroy();
            delete this.instances[canvasId];
            this.resetCanvasElement(canvas);
        } else if (typeof document !== 'undefined') {
            this.resetCanvasElement(document.getElementById(canvasId));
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

    static render(canvasId, type, dataArray, label, color, emptyMessage = 'Sin datos históricos en este período.') {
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

        const fontFamily = "'Outfit', system-ui, sans-serif";
        const useInPlotPosition = ensureInPlotTooltipPositioner();

        const yAxisConfig = {
            ticks: {
                color: theme.textMuted,
                font: { family: fontFamily, style: 'normal' },
                callback: (value) => formatNumber(Number(value))
            },
            grid: { color: theme.gridSubtle },
            grace: '5%'
        };

        const chart = new Chart(canvas, {
            type: 'line',
            plugins: [createPixelRatioGuardPlugin(), createAutoHideTooltipPlugin(3000)],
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
                devicePixelRatio: getSafeDevicePixelRatio(),
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: 'index',
                        intersect: false,
                        position: useInPlotPosition ? 'inPlotArea' : 'average',
                        yAlign: useInPlotPosition ? 'center' : undefined,
                        displayColors: false,
                        caretPadding: 8,
                        padding: { top: 4, bottom: 4, left: 8, right: 8 },
                        titleMarginBottom: 1,
                        titleFont: { family: fontFamily, size: 11, style: 'normal', weight: '700' },
                        bodyFont: { family: fontFamily, size: 11, style: 'normal' },
                        backgroundColor: theme.tooltipBg,
                        titleColor: theme.neon,
                        bodyColor: theme.textMain,
                        borderColor: theme.neon,
                        borderWidth: 1
                    }
                },
                scales: {
                    x: {
                        ticks: {
                            color: theme.textMuted,
                            maxTicksLimit: 7,
                            padding: 6,
                            font: { family: fontFamily, style: 'normal' }
                        },
                        grid: { display: false }
                    },
                    y: yAxisConfig
                }
            }
        });
        this.instances[canvasId] = chart;
        this.schedulePostLayoutResize(canvasId, chart);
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

        const chart = new Chart(canvas, buildBarConfig(items, { animated: true, responsive: true }));
        this.instances[canvasId] = chart;
        this.schedulePostLayoutResize(canvasId, chart);
    }

    static renderDetailedLine(canvasId, points, emptyMessage = 'Sin datos históricos en este período.') {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;

        this.destroy(canvasId);

        if (!points || !Array.isArray(points) || points.length === 0) {
            this.setEmptyState(canvas, emptyMessage);
            return;
        }

        this.setEmptyState(canvas, null);
        if (typeof Chart === 'undefined') return;

        const chart = new Chart(canvas, buildDetailedLineConfig(points, { animated: true, responsive: true }));
        this.instances[canvasId] = chart;
        this.schedulePostLayoutResize(canvasId, chart);
    }

    static renderSnapshot(mode, points, { width = 740, height = 320, pixelRatio = 2 } = {}) {
        if (typeof Chart === 'undefined' || !Array.isArray(points) || points.length === 0) return '';
        try {
            const offscreen = document.createElement('canvas');
            offscreen.width = width;
            offscreen.height = height;

            const config = mode === 'bars'
                ? buildBarConfig(points, { animated: false, responsive: false })
                : buildDetailedLineConfig(points, { animated: false, responsive: false });
            config.options.devicePixelRatio = pixelRatio;

            const tempChart = new Chart(offscreen, config);
            const dataUrl = offscreen.toDataURL('image/png');
            tempChart.destroy();
            return dataUrl;
        } catch {
            return '';
        }
    }
}
