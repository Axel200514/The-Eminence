import { ChartManager } from '../../../shared/utils/chart.js?v=2.2.2';
import {
    formatNumber,
    formatSignedNumber,
    getLocalDateString,
    getProfileIconUrl,
    sanitizeFilename,
    setAvatarImage
} from '../../../shared/utils/formatters.js?v=2.2.0';
import { exportElementToPdf } from '../../../shared/utils/pdf-export.js?v=2.4.0';
import {
    MODE_TITLES,
    buildMetricsFromSelection,
    daysToPeriodType,
    getGainClass
} from '../../models/player-report.model.js?v=2.5.2';
import { PlayerReportService } from '../../services/player-report.service.js?v=2.5.2';
import { PlayerCalendar } from '../player-calendar/player-calendar.js?v=2.5.3';
import { closeModalWithMotion, openModalWithMotion } from '../../../shared/utils/motion.js?v=2.5.0';

function isSameReport(a, b) {
    if (!a || !b) return false;
    if (
        a.hasData !== b.hasData
        || a.periodConfig?.bucketBy !== b.periodConfig?.bucketBy
        || a.periodLabel !== b.periodLabel
        || a.startTrophies !== b.startTrophies
        || a.endTrophies !== b.endTrophies
        || a.peakTrophies !== b.peakTrophies
        || a.avgValue !== b.avgValue
        || a.bestBucket?.delta !== b.bestBucket?.delta
        || a.bestBucket?.label !== b.bestBucket?.label
        || a.worstBucket?.delta !== b.worstBucket?.delta
        || a.worstBucket?.label !== b.worstBucket?.label
        || a.daily.length !== b.daily.length
    ) {
        return false;
    }

    for (let i = 0; i < a.daily.length; i++) {
        if (
            a.daily[i].dateKey !== b.daily[i].dateKey
            || a.daily[i].endTrophies !== b.daily[i].endTrophies
            || a.daily[i].delta !== b.daily[i].delta
        ) {
            return false;
        }
    }

    return true;
}

export class PlayerReportManager {
    constructor() {
        this.service = new PlayerReportService();
        this.entityType = 'player';
        this.entityName = '';
        this.entityTag = '';
        this.entityIconUrl = '';
        this.currentPlayer = null;
        this.currentPeriod = 'week';
        this.currentMode = 'line';
        this.selectedWeekKey = null;
        this.selectedMonthKey = null;
        this.climbBarRafId = null;
        this.currentReport = null;

        this.calendar = new PlayerCalendar({
            getState: () => ({
                period: this.currentPeriod,
                selectedWeekKey: this.selectedWeekKey,
                selectedMonthKey: this.selectedMonthKey,
                daySet: this.service.daySet,
                availableWeeks: this.service.availableWeeks,
                availableMonths: this.service.availableMonths
            }),
            onSelectMonth: (monthKey) => {
                this.selectedMonthKey = monthKey;
                this.syncFilterButtons();
                this.renderCurrentSelection();
            },
            onSelectWeek: (weekKey) => {
                this.selectedWeekKey = weekKey;
                this.syncFilterButtons();
                this.renderCurrentSelection();
            },
            onBeforeOpen: () => this.ensureFullHistory()
        });

        this.bindEvents();
    }

    bindEvents() {
        const modal = document.getElementById('player-detail-modal');
        const closeBtn = document.getElementById('close-player-detail');
        const pdfBtn = document.getElementById('btn-player-report-pdf');
        const periodButtons = document.querySelectorAll('#pd-period-filters button');
        const modeButtons = document.querySelectorAll('#pd-mode-filters button');

        if (closeBtn) {
            closeBtn.onclick = () => this.close();
        }

        if (modal) {
            modal.onclick = (e) => {
                if (e.target === modal) {
                    this.close();
                    return;
                }
                if (this.calendar.isOpen()) {
                    const insidePopover = this.calendar.containsTarget(e.target);
                    const onPeriodBtn = e.target.closest && e.target.closest('#pd-period-filters');
                    if (!insidePopover && !onPeriodBtn) {
                        this.calendar.close();
                    }
                }
            };
        }

        if (pdfBtn) {
            pdfBtn.onclick = () => this.downloadPDF();
        }

        periodButtons.forEach((btn) => {
            btn.onclick = () => {
                const nextPeriod = btn.dataset.period;
                if (!nextPeriod) return;
                if (nextPeriod === 'all') {
                    if (this.currentPeriod === 'all') {
                        this.calendar.close();
                        return;
                    }
                    this.switchPeriod('all');
                    return;
                }
                if (nextPeriod === this.currentPeriod) {
                    this.calendar.toggle();
                    return;
                }
                this.switchPeriod(nextPeriod, { fetchFull: false });
                this.calendar.open();
            };
        });

        modeButtons.forEach((btn) => {
            btn.onclick = () => {
                const nextMode = btn.dataset.mode;
                if (!nextMode || nextMode === this.currentMode) return;
                this.switchMode(nextMode);
            };
        });

        window.addEventListener('resize', () => {
            if (!this.isOpen()) return;
            const instance = ChartManager.instances['player-detail-chart'];
            if (instance) instance.resize();
        });
    }

    isOpen() {
        const modal = document.getElementById('player-detail-modal');
        return Boolean(modal && !modal.classList.contains('hidden') && !modal.classList.contains('modal-closing'));
    }

    isCalendarOpen() {
        return this.calendar.isOpen();
    }

    closeCalendar() {
        this.calendar.close();
    }

    showPdfError(message) {
        const errorEl = document.getElementById('pr-pdf-error');
        if (!errorEl) return;
        errorEl.textContent = message;
        errorEl.classList.remove('hidden');
    }

    clearPdfError() {
        const errorEl = document.getElementById('pr-pdf-error');
        if (!errorEl) return;
        errorEl.textContent = '';
        errorEl.classList.add('hidden');
    }

    resetClimbBar() {
        if (this.climbBarRafId !== null) {
            cancelAnimationFrame(this.climbBarRafId);
            this.climbBarRafId = null;
        }
        const barFillEl = document.getElementById('pr-bar-fill');
        if (barFillEl) {
            barFillEl.style.setProperty('--climb-scale', '0');
        }
    }

    resetCache() {
        this.service.reset();
        this.entityType = 'player';
        this.entityName = '';
        this.entityTag = '';
        this.entityIconUrl = '';
        this.currentPlayer = null;
        this.selectedWeekKey = null;
        this.selectedMonthKey = null;
        this.currentReport = null;
        this.calendar.reset();
        this.clearPdfError();
    }

    syncDefaultSelections() {
        const weekKeys = [...this.service.availableWeeks.keys()];
        if (weekKeys.length > 0 && (!this.selectedWeekKey || !this.service.availableWeeks.has(this.selectedWeekKey))) {
            this.selectedWeekKey = weekKeys[weekKeys.length - 1];
        }

        const monthKeys = [...this.service.availableMonths.keys()];
        if (monthKeys.length > 0 && (!this.selectedMonthKey || !this.service.availableMonths.has(this.selectedMonthKey))) {
            this.selectedMonthKey = monthKeys[monthKeys.length - 1];
        }
    }

    syncPlayerHeader() {
        const playerNameEl = document.getElementById('pd-player-name');
        const playerTagEl = document.getElementById('pd-player-tag');
        const playerIconEl = document.getElementById('pd-player-icon');
        const isClan = this.entityType === 'clan';

        if (playerNameEl) {
            playerNameEl.textContent = isClan
                ? (this.entityName || 'Clan')
                : (this.currentPlayer?.name || document.getElementById('player-name')?.textContent || 'Jugador');
        }
        if (playerTagEl) {
            playerTagEl.textContent = isClan
                ? (this.entityTag || '')
                : (this.currentPlayer?.tag || document.getElementById('player-tag')?.textContent || '');
        }
        if (playerIconEl) {
            if (isClan) {
                const src = this.entityIconUrl || 'styles/Icons/Logo_Clean.webp';
                playerIconEl.onerror = null;
                playerIconEl.src = src;
                playerIconEl.classList.remove('hidden');
            } else {
                const iconId = this.currentPlayer?.icon?.id;
                const fallbackIcon = document.getElementById('player-modal-icon')?.getAttribute('src');
                if (iconId) {
                    setAvatarImage(playerIconEl, getProfileIconUrl(iconId), { reveal: true });
                } else if (fallbackIcon && fallbackIcon.startsWith('https://cdn.brawlify.com/')) {
                    setAvatarImage(playerIconEl, fallbackIcon, { reveal: true });
                } else {
                    playerIconEl.classList.add('hidden');
                }
            }
        }
    }

    prepareContext({ player = null, tag = '', days = 7, entityType = 'player', name = '', iconUrl = '' } = {}) {
        const nextType = entityType === 'clan' ? 'clan' : 'player';
        const tagChanged = this.service.setHistory(tag, [], { isFull: false, entityType: nextType });
        if (tagChanged) {
            this.selectedWeekKey = null;
            this.selectedMonthKey = null;
            this.currentReport = null;
            this.calendar.reset();
        }
        this.entityType = nextType;
        this.entityName = name || player?.name || '';
        this.entityTag = tag || player?.tag || '';
        this.entityIconUrl = iconUrl || '';
        this.currentPlayer = player;
        this.currentPeriod = daysToPeriodType(days);
    }

    setContext({ player = null, tag = '', days = 7, history = [], entityType = 'player', name = '', iconUrl = '' } = {}) {
        const nextType = entityType === 'clan' ? 'clan' : 'player';
        const tagChanged = this.service.setHistory(tag, history, { isFull: Number(days) === 9999, entityType: nextType });
        if (tagChanged) {
            this.selectedWeekKey = null;
            this.selectedMonthKey = null;
            this.currentReport = null;
            this.calendar.reset();
        }
        this.entityType = nextType;
        this.entityName = name || player?.name || '';
        this.entityTag = tag || player?.tag || '';
        this.entityIconUrl = iconUrl || '';
        this.currentPlayer = player;
        this.currentPeriod = daysToPeriodType(days);
        this.syncDefaultSelections();

        if (this.isOpen()) {
            this.syncPlayerHeader();
            this.syncFilterButtons();
            this.renderCurrentSelection();
            this.ensureFullHistory();
        }
    }

    async ensureFullHistory() {
        const updated = await this.service.loadFullHistory();
        if (!updated) return;
        this.syncDefaultSelections();
        if (this.isOpen()) {
            this.syncFilterButtons();
            this.renderCurrentSelection({ onlyIfChanged: true });
            if (this.calendar.isOpen()) {
                this.calendar.render();
            }
        }
    }

    open() {
        const modal = document.getElementById('player-detail-modal');
        if (!modal) return;

        this.clearPdfError();
        this.syncPlayerHeader();
        this.calendar.close();
        openModalWithMotion(modal);
        document.body.classList.add('modal-open');
        this.syncFilterButtons();
        this.renderCurrentSelection();
        this.ensureFullHistory();
    }

    close({ immediate = false } = {}) {
        const modal = document.getElementById('player-detail-modal');
        if (!modal || modal.classList.contains('hidden')) return;
        this.calendar.close();
        this.clearPdfError();
        this.resetClimbBar();
        this.service.abortPending();
        const releaseBodyScroll = () => {
            const playerModal = document.getElementById('player-modal');
            const podiumModal = document.getElementById('podium-modal');
            const reportModal = document.getElementById('report-modal');
            if (
                (!playerModal || playerModal.classList.contains('hidden'))
                && (!podiumModal || podiumModal.classList.contains('hidden'))
                && (!reportModal || reportModal.classList.contains('hidden'))
            ) {
                document.body.classList.remove('modal-open');
            }
        };
        if (immediate) {
            modal.classList.remove('modal-closing');
            modal.classList.add('hidden');
            ChartManager.destroy('player-detail-chart');
            releaseBodyScroll();
            return;
        }
        closeModalWithMotion(modal, () => {
            ChartManager.destroy('player-detail-chart');
            releaseBodyScroll();
        });
    }

    syncFilterButtons() {
        document.querySelectorAll('#pd-period-filters button').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.period === this.currentPeriod);
        });
        document.querySelectorAll('#pd-mode-filters button').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.mode === this.currentMode);
        });
    }

    switchPeriod(nextPeriod, { fetchFull = true } = {}) {
        this.currentPeriod = nextPeriod;
        this.calendar.close();
        this.syncFilterButtons();
        this.renderCurrentSelection();
        if (fetchFull) {
            this.ensureFullHistory();
        }
    }

    switchMode(mode) {
        this.currentMode = mode;
        this.syncFilterButtons();
        if (this.currentReport) {
            this.renderActiveView(this.currentReport);
        }
    }

    renderCurrentSelection({ onlyIfChanged = false } = {}) {
        const metrics = buildMetricsFromSelection({
            period: this.currentPeriod,
            selectedWeekKey: this.selectedWeekKey,
            selectedMonthKey: this.selectedMonthKey,
            availableWeeks: this.service.availableWeeks,
            availableMonths: this.service.availableMonths,
            source: this.service.getActiveEntries()
        });
        if (onlyIfChanged && isSameReport(this.currentReport, metrics)) {
            return;
        }
        this.currentReport = metrics;

        const pdfBtn = document.getElementById('btn-player-report-pdf');
        const emptyNotice = document.getElementById('player-report-empty');
        const reportBody = document.getElementById('player-report-body');

        if (!metrics.hasData) {
            if (pdfBtn) pdfBtn.classList.add('hidden');
            if (emptyNotice) emptyNotice.classList.remove('hidden');
            if (reportBody) reportBody.classList.add('hidden');
            this.resetClimbBar();
            ChartManager.destroy('player-detail-chart');
            return;
        }

        if (pdfBtn) pdfBtn.classList.remove('hidden');
        if (emptyNotice) emptyNotice.classList.add('hidden');
        if (reportBody) reportBody.classList.remove('hidden');

        this.renderClimbBar(metrics);
        this.renderKpis(metrics);
        this.renderActiveView(metrics);
    }

    renderActiveView(metrics) {
        const chartTitleEl = document.getElementById('pd-chart-title');
        const countEl = document.getElementById('pr-days-count');

        if (chartTitleEl) {
            chartTitleEl.textContent = MODE_TITLES[this.currentMode] || MODE_TITLES.line;
        }

        if (countEl) {
            const count = metrics.daily.length;
            countEl.textContent = count === 1 ? '1 día registrado' : `${count} días registrados`;
        }

        if (this.currentMode === 'bars') {
            ChartManager.renderBar('player-detail-chart', metrics.daily, 'Sin variaciones diarias registradas.');
        } else {
            ChartManager.renderDetailedLine('player-detail-chart', metrics.daily, 'Sin datos históricos en este período.');
        }
    }

    renderClimbBar(metrics) {
        const { netGain, startTrophies, endTrophies, periodLabel } = metrics;

        const netGainEl = document.getElementById('pr-net-gain');
        const periodBadgeEl = document.getElementById('pr-period-badge');
        const barFillEl = document.getElementById('pr-bar-fill');
        const barTextEl = document.getElementById('pr-bar-text');
        const startEl = document.getElementById('pr-start-trophies');
        const endEl = document.getElementById('pr-end-trophies');

        const barScale = netGain === 0 ? 0 : 1;
        let barLabel = 'Sin variación neta (0 copas)';
        let badgeClass = 'badge badge-senior pr-goal-chip';

        if (netGain > 0) {
            badgeClass = 'badge badge-senior pr-goal-chip is-complete';
            barLabel = `Subida neta: ${formatSignedNumber(netGain)} copas`;
        } else if (netGain < 0) {
            badgeClass = 'badge badge-senior pr-goal-chip is-negative';
            barLabel = `Descenso neto: ${formatSignedNumber(netGain)} copas`;
        }

        if (netGainEl) {
            netGainEl.textContent = `${formatSignedNumber(netGain)} Copas`;
            netGainEl.className = `pr-climb-value ${getGainClass(netGain)}`;
        }

        if (periodBadgeEl) {
            periodBadgeEl.textContent = periodLabel;
            periodBadgeEl.className = badgeClass;
        }

        if (barFillEl) {
            barFillEl.classList.remove('is-positive', 'is-negative', 'is-neutral');
            if (netGain > 0) barFillEl.classList.add('is-positive');
            else if (netGain < 0) barFillEl.classList.add('is-negative');
            else barFillEl.classList.add('is-neutral');

            if (barScale === 0) {
                this.resetClimbBar();
            } else if (barFillEl.style.getPropertyValue('--climb-scale') !== '1' && this.climbBarRafId === null) {
                barFillEl.style.setProperty('--climb-scale', '0');
                this.climbBarRafId = requestAnimationFrame(() => {
                    this.climbBarRafId = requestAnimationFrame(() => {
                        this.climbBarRafId = null;
                        barFillEl.style.setProperty('--climb-scale', '1');
                    });
                });
            }
        }

        if (barTextEl) barTextEl.textContent = barLabel;
        if (startEl) startEl.textContent = `Inicio: ${formatNumber(startTrophies)}`;
        if (endEl) endEl.textContent = `Cierre: ${formatNumber(endTrophies)}`;
    }

    renderKpis(metrics) {
        const { periodConfig, avgValue, bestBucket, worstBucket, peakTrophies } = metrics;
        const avgLabelEl = document.getElementById('pr-avg-label');
        const bestLabelEl = document.getElementById('pr-best-label');
        const worstLabelEl = document.getElementById('pr-worst-label');
        const avgEl = document.getElementById('pr-avg-daily');
        const bestEl = document.getElementById('pr-best-day');
        const worstEl = document.getElementById('pr-worst-day');
        const peakEl = document.getElementById('pr-peak-trophies');

        if (avgLabelEl) avgLabelEl.textContent = periodConfig.avgLabel;
        if (bestLabelEl) bestLabelEl.textContent = periodConfig.bestLabel;
        if (worstLabelEl) worstLabelEl.textContent = periodConfig.worstLabel;

        if (avgEl) {
            avgEl.textContent = `${formatSignedNumber(avgValue)} / ${periodConfig.avgUnit}`;
            avgEl.className = `pr-kpi-value ${getGainClass(avgValue)}`;
        }

        if (bestEl && bestBucket) {
            bestEl.textContent = `${formatSignedNumber(bestBucket.delta)} (${bestBucket.label})`;
            bestEl.className = `pr-kpi-value ${getGainClass(bestBucket.delta)}`;
        }

        if (worstEl && worstBucket) {
            worstEl.textContent = `${formatSignedNumber(worstBucket.delta)} (${worstBucket.label})`;
            worstEl.className = `pr-kpi-value ${getGainClass(worstBucket.delta)}`;
        }

        if (peakEl) {
            peakEl.textContent = formatNumber(peakTrophies);
        }
    }

    async downloadPDF() {
        const btn = document.getElementById('btn-player-report-pdf');
        const card = document.getElementById('player-report-card');
        if (!card || !this.currentReport?.hasData) return;

        this.calendar.close();
        this.clearPdfError();

        const btnText = btn?.querySelector('.btn-share-text');
        if (btn) btn.disabled = true;
        if (btnText) btnText.textContent = 'Generando...';

        const isClan = this.entityType === 'clan';
        const entityLabel = isClan ? 'Clan' : 'Jugador';
        const entityName = isClan
            ? (this.entityName || document.getElementById('pd-player-name')?.textContent || entityLabel)
            : (this.currentPlayer?.name || document.getElementById('pd-player-name')?.textContent || entityLabel);
        const entityTag = isClan
            ? (this.entityTag || document.getElementById('pd-player-tag')?.textContent || '')
            : (this.currentPlayer?.tag || document.getElementById('pd-player-tag')?.textContent || '');
        const periodLabel = this.currentReport.periodLabel;
        const barScale = this.currentReport.netGain === 0 ? 0 : 1;

        const pdfPlayerEl = document.getElementById('pr-pdf-player-name');
        const pdfPeriodEl = document.getElementById('pr-pdf-period');
        if (pdfPlayerEl) pdfPlayerEl.textContent = `${entityName} ${entityTag}`.trim();
        if (pdfPeriodEl) pdfPeriodEl.textContent = `Informe Detallado • Período: ${periodLabel}`;

        try {
            const safeName = sanitizeFilename(entityName, entityLabel);
            let chartSnapshotUrl = ChartManager.renderSnapshot(this.currentMode, this.currentReport.daily);
            if (!chartSnapshotUrl) {
                const instance = ChartManager.instances['player-detail-chart'];
                if (instance) instance.update('none');
                const sourceCanvas = document.getElementById('player-detail-chart');
                chartSnapshotUrl = sourceCanvas ? sourceCanvas.toDataURL('image/png') : '';
            }

            await exportElementToPdf({
                element: card,
                filename: `${isClan ? 'Informe_Detallado_Clan' : 'Informe_Detallado'}_${safeName}_${getLocalDateString()}.pdf`,
                onclone: (clonedDoc) => {
                    const modalContent = clonedDoc.querySelector('.player-detail-modal-content');
                    if (modalContent) {
                        modalContent.classList.add('pdf-export-modal-content');
                    }

                    const pdfHeader = clonedDoc.getElementById('pr-pdf-header');
                    if (pdfHeader) pdfHeader.classList.remove('hidden');

                    const clonedCard = clonedDoc.getElementById('player-report-card');
                    if (clonedCard) {
                        clonedCard.classList.add('pdf-export-mode');
                    }

                    const clonedFill = clonedDoc.getElementById('pr-bar-fill');
                    if (clonedFill && barScale > 0) {
                        clonedFill.classList.add('pdf-fill-full');
                    }

                    const clonedCanvas = clonedDoc.getElementById('player-detail-chart');
                    if (clonedCanvas && chartSnapshotUrl) {
                        const img = clonedDoc.createElement('img');
                        img.src = chartSnapshotUrl;
                        img.alt = 'Gráfico de evolución de copas';
                        img.className = 'pdf-chart-snapshot';
                        clonedCanvas.replaceWith(img);
                    }
                }
            });
        } catch (err) {
            console.error('Player PDF error:', err);
            this.showPdfError('No se pudo generar el PDF. Inténtalo de nuevo.');
        } finally {
            if (btn) btn.disabled = false;
            if (btnText) btnText.textContent = 'PDF';
        }
    }
}
