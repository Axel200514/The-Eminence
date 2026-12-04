import { ChartManager } from '../../../shared/utils/chart.js?v=2.2.0';
import {
    formatNumber,
    formatSignedNumber,
    getLocalDateString,
    getProfileIconUrl,
    sanitizeFilename,
    setAvatarImage
} from '../../../shared/utils/formatters.js?v=2.2.0';
import { exportElementToPdf } from '../../../shared/utils/pdf-export.js?v=2.2.0';
import {
    MODE_TITLES,
    buildMetricsFromSelection,
    daysToPeriodType,
    getGainClass
} from '../../models/player-report.model.js?v=2.2.0';
import { PlayerReportService } from '../../services/player-report.service.js?v=2.2.0';
import { PlayerCalendar } from '../player-calendar/player-calendar.js?v=2.2.0';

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
        return Boolean(modal && !modal.classList.contains('hidden'));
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

}
