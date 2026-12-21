import { ClanService } from '../../../core/services/clan.service.js?v=2.2.0';
import { HistoryService } from '../../../core/services/history.service.js?v=2.3.0';
import {
    formatNumber,
    formatSignedNumber,
    getLocalDateString,
    normalizeTag
} from '../../../shared/utils/formatters.js?v=2.2.0';
import { exportElementToPdf } from '../../../shared/utils/pdf-export.js?v=2.4.0';
import { getGainClass } from '../../../player-report/models/player-report.model.js?v=2.5.2';
import { PlayerCalendar } from '../../../player-report/components/player-calendar/player-calendar.js?v=2.5.3';
import {
    buildClanReportMetrics,
    indexClanDailyEntries,
    normalizeClanDatesFallback,
    normalizeClanHistoryToDays,
    resolveClanSelectionRange
} from '../../models/clan-report.model.js?v=2.5.3';
import { closeModalWithMotion, openModalWithMotion } from '../../../shared/utils/motion.js?v=2.5.5';

export class ReportManager {
    constructor(getClanDataFn = null, clanTag = 'UPYY88GY', clanName = 'TeamRoyale') {
        this.getClanDataFn = getClanDataFn;
        this.clanTag = clanTag;
        this.clanName = clanName;
        this.currentPeriod = 'week';
        this.selectedWeekKey = null;
        this.selectedMonthKey = null;
        this.daySet = new Set();
        this.availableWeeks = new Map();
        this.availableMonths = new Map();
        this.globalRange = null;
        this.hasLoadedIndex = false;
        this.isLoadingIndex = false;
        this.reportCache = new Map();
        this.currentMetrics = null;
        this.climbBarRafId = null;
        this.activeReportRequestId = 0;
        this.reportAbortController = null;
        this.indexAbortController = null;

        this.calendar = new PlayerCalendar({
            prefix: 'cr',
            getState: () => ({
                period: this.currentPeriod,
                selectedWeekKey: this.selectedWeekKey,
                selectedMonthKey: this.selectedMonthKey,
                daySet: this.daySet,
                availableWeeks: this.availableWeeks,
                availableMonths: this.availableMonths
            }),
            onSelectMonth: (monthKey) => {
                this.selectedMonthKey = monthKey;
                this.syncFilterButtons();
                this.loadCurrentSelection();
            },
            onSelectWeek: (weekKey) => {
                this.selectedWeekKey = weekKey;
                this.syncFilterButtons();
                this.loadCurrentSelection();
            }
        });

        this.setupUI();
    }

    isOpen() {
        const modal = document.getElementById('report-modal');
        return Boolean(modal && !modal.classList.contains('hidden') && !modal.classList.contains('modal-closing'));
    }

    isCalendarOpen() {
        return this.calendar.isOpen();
    }

    closeCalendar() {
        this.calendar.close();
    }

    getResolvedClanName() {
        const clanData = (typeof this.getClanDataFn === 'function') ? this.getClanDataFn() : null;
        return clanData?.name || this.clanName || 'Clan';
    }

    getResolvedClanTag() {
        const clanData = (typeof this.getClanDataFn === 'function') ? this.getClanDataFn() : null;
        const raw = clanData?.tag || this.clanTag || '';
        const clean = normalizeTag(raw);
        return clean ? `#${clean}` : '';
    }

    abortPending() {
        if (this.reportAbortController) {
            this.reportAbortController.abort();
            this.reportAbortController = null;
        }
        if (this.indexAbortController) {
            this.indexAbortController.abort();
            this.indexAbortController = null;
        }
        this.isLoadingIndex = false;
    }

    resetClimbBar() {
        if (this.climbBarRafId !== null) {
            cancelAnimationFrame(this.climbBarRafId);
            this.climbBarRafId = null;
        }
        const barFillEl = document.getElementById('cr-bar-fill');
        if (barFillEl) {
            barFillEl.style.setProperty('--climb-scale', '0');
        }
    }

    setClan(clanTag, clanName = 'TeamRoyale') {
        const normalizedNew = normalizeTag(clanTag);
        const normalizedOld = normalizeTag(this.clanTag);
        this.clanTag = clanTag;
        this.clanName = clanName;
        if (normalizedNew !== normalizedOld) {
            this.abortPending();
            this.activeReportRequestId++;
            this.daySet = new Set();
            this.availableWeeks = new Map();
            this.availableMonths = new Map();
            this.globalRange = null;
            this.selectedWeekKey = null;
            this.selectedMonthKey = null;
            this.hasLoadedIndex = false;
            this.currentMetrics = null;
            this.reportCache.clear();
            this.calendar.reset();
            this.resetClimbBar();
            this.clearError();
            document.getElementById('cr-report-stage')?.classList.add('hidden');
            document.getElementById('btn-download-pdf')?.classList.add('hidden');
        }
    }

    showError(message) {
        const errorEl = document.getElementById('report-error');
        if (!errorEl) return;
        errorEl.textContent = message;
        errorEl.classList.remove('hidden');
    }

    clearError() {
        const errorEl = document.getElementById('report-error');
        if (!errorEl) return;
        errorEl.textContent = '';
        errorEl.classList.add('hidden');
    }

    syncClanHeader() {
        const nameEl = document.getElementById('cr-clan-name');
        const tagEl = document.getElementById('cr-clan-tag');
        if (nameEl) nameEl.textContent = this.getResolvedClanName();
        if (tagEl) tagEl.textContent = this.getResolvedClanTag();
    }

    syncFilterButtons() {
        document.querySelectorAll('#cr-period-filters button').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.period === this.currentPeriod);
        });
    }

    syncDefaultSelections() {
        const weekKeys = [...this.availableWeeks.keys()];
        if (weekKeys.length > 0 && (!this.selectedWeekKey || !this.availableWeeks.has(this.selectedWeekKey))) {
            this.selectedWeekKey = weekKeys[weekKeys.length - 1];
        }

        const monthKeys = [...this.availableMonths.keys()];
        if (monthKeys.length > 0 && (!this.selectedMonthKey || !this.availableMonths.has(this.selectedMonthKey))) {
            this.selectedMonthKey = monthKeys[monthKeys.length - 1];
        }
    }

    closeModal() {
        const modal = document.getElementById('report-modal');
        if (!modal || modal.classList.contains('hidden') || modal.classList.contains('modal-closing')) return;
        this.calendar.close();
        this.clearError();
        this.abortPending();
        this.activeReportRequestId++;
        this.resetClimbBar();
        closeModalWithMotion(modal, () => {
            document.body.classList.remove('modal-open');
        });
    }

    setupUI() {
        const btnOpen = document.getElementById('btn-report');
        const modal = document.getElementById('report-modal');
        const btnClose = document.getElementById('close-report');
        const btnDownload = document.getElementById('btn-download-pdf');
        const periodButtons = document.querySelectorAll('#cr-period-filters button');

        if (!btnOpen || !modal) return;

        btnOpen.onclick = () => this.openModal();

        if (btnClose) btnClose.onclick = () => this.closeModal();

        modal.onclick = (e) => {
            if (e.target === modal) {
                this.closeModal();
                return;
            }
            if (this.calendar.isOpen()) {
                const insidePopover = this.calendar.containsTarget(e.target);
                const onPeriodBtn = e.target.closest && e.target.closest('#cr-period-filters');
                if (!insidePopover && !onPeriodBtn) {
                    this.calendar.close();
                }
            }
        };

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
                this.switchPeriod(nextPeriod);
                this.calendar.open();
            };
        });

        if (btnDownload) btnDownload.onclick = () => this.downloadPDF();
    }

    async openModal() {
        const modal = document.getElementById('report-modal');
        if (!modal) return;

        this.clearError();
        this.calendar.close();
        this.syncClanHeader();
        this.syncFilterButtons();
        openModalWithMotion(modal);
        document.body.classList.add('modal-open');

        if (!this.hasLoadedIndex) {
            const loaded = await this.loadHistoryIndex();
            if (!loaded || !this.isOpen()) return;
        }

        if (this.currentMetrics && this.isMatchingSelection(this.currentMetrics)) {
            this.renderMetrics(this.currentMetrics);
            return;
        }

        await this.loadCurrentSelection();
    }

    isMatchingSelection(metrics) {
        if (!metrics || metrics.period !== this.currentPeriod) return false;
        const range = resolveClanSelectionRange({
            period: this.currentPeriod,
            selectedWeekKey: this.selectedWeekKey,
            selectedMonthKey: this.selectedMonthKey,
            availableWeeks: this.availableWeeks,
            availableMonths: this.availableMonths,
            globalRange: this.globalRange
        });
        return Boolean(range && range.start === metrics.start && range.end === metrics.end);
    }

    switchPeriod(nextPeriod) {
        this.currentPeriod = nextPeriod;
        this.calendar.close();
        this.syncFilterButtons();
        this.loadCurrentSelection();
    }

    setLoadingState(isLoading) {
        const loadingEl = document.getElementById('report-loading');
        const stageEl = document.getElementById('cr-report-stage');
        const pdfBtn = document.getElementById('btn-download-pdf');

        if (loadingEl) loadingEl.classList.toggle('hidden', !isLoading);
        if (isLoading) {
            if (stageEl) stageEl.classList.add('hidden');
            if (pdfBtn) pdfBtn.classList.add('hidden');
        }
    }

    showEmptyState(show) {
        const emptyEl = document.getElementById('report-empty');
        const bodyEl = document.getElementById('cr-report-body');
        const pdfBtn = document.getElementById('btn-download-pdf');

        if (emptyEl) emptyEl.classList.toggle('hidden', !show);
        if (bodyEl) bodyEl.classList.toggle('hidden', show);
        if (show) {
            if (pdfBtn) pdfBtn.classList.add('hidden');
            this.resetClimbBar();
        }
    }

    applyReportData(data, members, selection) {
        const metrics = buildClanReportMetrics({
            reportRows: data,
            fullMemberList: members,
            period: this.currentPeriod,
            start: selection.start,
            end: selection.end,
            periodLabel: selection.periodLabel
        });
        this.currentMetrics = metrics;
        this.setLoadingState(false);
        this.renderMetrics(metrics);
    }

    async loadHistoryIndex() {
        if (this.isLoadingIndex) return false;
        this.isLoadingIndex = true;
        this.showEmptyState(false);
        this.setLoadingState(true);

        const rangeEl = document.getElementById('cr-period-range');
        if (rangeEl) rangeEl.textContent = 'Cargando fechas...';

        if (this.indexAbortController) {
            this.indexAbortController.abort();
        }
        const controller = new AbortController();
        this.indexAbortController = controller;
        const requestTag = normalizeTag(this.clanTag);

        try {
            let dailyEntries = [];

            try {
                const rawHistory = await HistoryService.getHistory('clan', this.clanTag, 9999, { signal: controller.signal });
                if (this.indexAbortController !== controller || normalizeTag(this.clanTag) !== requestTag) {
                    return false;
                }
                dailyEntries = normalizeClanHistoryToDays(rawHistory);
            } catch (err) {
                if (err.name === 'AbortError') return false;
            }

            if (dailyEntries.length === 0) {
                const dates = await HistoryService.getAvailableDates(this.clanTag);
                if (this.indexAbortController !== controller || normalizeTag(this.clanTag) !== requestTag) {
                    return false;
                }
                dailyEntries = normalizeClanDatesFallback(dates);
            }

            const indexed = indexClanDailyEntries(dailyEntries);
            this.daySet = indexed.daySet;
            this.availableWeeks = indexed.availableWeeks;
            this.availableMonths = indexed.availableMonths;
            this.globalRange = indexed.globalRange;
            this.hasLoadedIndex = true;
            this.syncDefaultSelections();

            if (dailyEntries.length === 0) {
                this.setLoadingState(false);
                this.showEmptyState(true);
                return false;
            }

            if (this.calendar.isOpen()) {
                this.calendar.render();
            }

            return true;
        } catch (err) {
            if (err.name === 'AbortError') return false;
            this.setLoadingState(false);
            this.showError('No se pudieron cargar las fechas disponibles para este clan.');
            return false;
        } finally {
            if (this.indexAbortController === controller) {
                this.indexAbortController = null;
                this.isLoadingIndex = false;
            }
        }
    }

    async loadCurrentSelection() {
        if (!this.hasLoadedIndex) {
            const loaded = await this.loadHistoryIndex();
            if (!loaded) return;
        }

        const selection = resolveClanSelectionRange({
            period: this.currentPeriod,
            selectedWeekKey: this.selectedWeekKey,
            selectedMonthKey: this.selectedMonthKey,
            availableWeeks: this.availableWeeks,
            availableMonths: this.availableMonths,
            globalRange: this.globalRange
        });

        if (!selection) {
            this.setLoadingState(false);
            this.showEmptyState(true);
            return;
        }

        this.showEmptyState(false);
        this.clearError();

        const cleanTag = normalizeTag(this.clanTag);
        const cacheKey = `${cleanTag}|${selection.start}|${selection.end}`;
        const cached = this.reportCache.get(cacheKey);

        if (cached) {
            this.applyReportData(cached.data, cached.members, selection);
            return;
        }

        this.activeReportRequestId++;
        const requestId = this.activeReportRequestId;

        if (this.reportAbortController) {
            this.reportAbortController.abort();
        }
        const controller = new AbortController();
        this.reportAbortController = controller;

        this.setLoadingState(true);
        const rangeEl = document.getElementById('cr-period-range');
        if (rangeEl) rangeEl.textContent = `${selection.start} al ${selection.end}`;

        try {
            const clanData = (typeof this.getClanDataFn === 'function') ? this.getClanDataFn() : null;
            let members = clanData?.members || clanData?.memberList || [];

            if (!members || members.length === 0) {
                const fetchedClan = await ClanService.getClanData(this.clanTag, { signal: controller.signal });
                members = fetchedClan.members || fetchedClan.memberList || [];
            }

            if (requestId !== this.activeReportRequestId) return;

            if (!members || members.length === 0) {
                throw new Error('EMPTY_MEMBERS');
            }

            const tags = members.map((m) => m.tag || m.player_tag).filter(Boolean);
            const data = await HistoryService.getReport(selection.start, selection.end, tags, { signal: controller.signal });

            if (requestId !== this.activeReportRequestId) return;

            this.reportCache.set(cacheKey, { data, members });
            this.applyReportData(data, members, selection);
        } catch (err) {
            if (err.name === 'AbortError' || requestId !== this.activeReportRequestId) return;
            this.setLoadingState(false);
            this.showError('No se pudo generar el informe. Inténtalo de nuevo.');
        } finally {
            if (this.reportAbortController === controller) {
                this.reportAbortController = null;
            }
        }
    }

    renderMetrics(metrics) {
        this.syncClanHeader();

        const stageEl = document.getElementById('cr-report-stage');
        const pdfBtn = document.getElementById('btn-download-pdf');
        const rangeEl = document.getElementById('cr-period-range');

        if (stageEl) stageEl.classList.remove('hidden');
        if (pdfBtn) pdfBtn.classList.remove('hidden');
        if (rangeEl) {
            const membersLabel = metrics.totalCount === 1 ? '1 miembro' : `${metrics.totalCount} miembros`;
            rangeEl.textContent = `${metrics.start} al ${metrics.end} • ${membersLabel}`;
        }

        this.renderClimbBar(metrics);
        this.renderMvpCards(metrics.mvpPlayers);
        this.renderMembersTable(metrics.restOfMembers, metrics.threshold, metrics.mvpPlayers.length);
    }

    renderClimbBar(metrics) {
        const { netGain, activeCount, totalCount, threshold, periodLabel } = metrics;

        const netGainEl = document.getElementById('cr-net-gain');
        const metaChipEl = document.getElementById('cr-meta-chip');
        const activityChipEl = document.getElementById('cr-activity-chip');
        const periodBadgeEl = document.getElementById('cr-period-badge');
        const barFillEl = document.getElementById('cr-bar-fill');
        const barTextEl = document.getElementById('cr-bar-text');

        const barScale = netGain === 0 ? 0 : 1;
        let barLabel = 'Sin variación neta (0 copas)';
        let badgeClass = 'badge badge-senior pr-goal-chip';

        if (netGain > 0) {
            badgeClass = 'badge badge-senior pr-goal-chip is-complete';
            barLabel = `Subida neta del clan: ${formatSignedNumber(netGain)} copas`;
        } else if (netGain < 0) {
            badgeClass = 'badge badge-senior pr-goal-chip is-negative';
            barLabel = `Descenso neto del clan: ${formatSignedNumber(netGain)} copas`;
        }

        if (netGainEl) {
            netGainEl.textContent = `${formatSignedNumber(netGain)} Copas`;
            netGainEl.className = `pr-climb-value ${getGainClass(netGain)}`;
        }

        if (metaChipEl) {
            metaChipEl.textContent = threshold !== null ? `Meta: +${formatNumber(threshold)}` : 'Modo: Global';
        }

        if (activityChipEl) {
            activityChipEl.textContent = `Activos: ${activeCount} / ${totalCount}`;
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

            this.resetClimbBar();
            if (barScale > 0) {
                this.climbBarRafId = requestAnimationFrame(() => {
                    this.climbBarRafId = requestAnimationFrame(() => {
                        this.climbBarRafId = null;
                        barFillEl.style.setProperty('--climb-scale', '1');
                    });
                });
            }
        }

        if (barTextEl) barTextEl.textContent = barLabel;
    }

    renderMvpCards(players) {
        const gridEl = document.getElementById('cr-mvp-grid');
        const countEl = document.getElementById('cr-mvp-count');
        const template = document.getElementById('cr-mvp-card-template');
        if (!gridEl || !template) return;

        gridEl.textContent = '';

        if (countEl) {
            countEl.textContent = players.length === 1 ? '1 jugador' : `${players.length} jugadores`;
        }

        if (players.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'cr-empty-box';
            empty.textContent = 'Ningún jugador alcanzó el aporte mínimo de MVP.';
            gridEl.appendChild(empty);
            return;
        }

        const frag = document.createDocumentFragment();
        players.forEach((p, idx) => {
            const clone = template.content.cloneNode(true);
            const card = clone.querySelector('.cr-mvp-card');
            if (idx === 0 && card) card.classList.add('is-leader');
            clone.querySelector('.cr-mvp-rank').textContent = `#${idx + 1}`;
            clone.querySelector('.cr-mvp-gain').textContent = formatSignedNumber(p.gain);
            clone.querySelector('.cr-mvp-name').textContent = p.player_name;
            clone.querySelector('.cr-mvp-tag').textContent = p.player_tag;
            frag.appendChild(clone);
        });

        gridEl.appendChild(frag);
    }

    renderMembersTable(players, threshold, rankOffset = 0) {
        const tbody = document.getElementById('cr-members-list');
        const countEl = document.getElementById('cr-members-count');
        const template = document.getElementById('cr-member-row-template');
        if (!tbody || !template) return;

        tbody.textContent = '';

        if (countEl) {
            countEl.textContent = players.length === 1 ? '1 miembro' : `${players.length} miembros`;
        }

        if (players.length === 0) {
            const tr = document.createElement('tr');
            const td = document.createElement('td');
            td.colSpan = 4;
            td.className = 'cr-empty-row';
            td.textContent = 'No hay más miembros que mostrar.';
            tr.appendChild(td);
            tbody.appendChild(tr);
            return;
        }

        const frag = document.createDocumentFragment();
        players.forEach((p, idx) => {
            const clone = template.content.cloneNode(true);
            clone.querySelector('.cr-td-rank').textContent = `#${idx + rankOffset + 1}`;
            clone.querySelector('.cr-td-player').textContent = p.player_name;
            clone.querySelector('.cr-td-tag').textContent = p.player_tag;

            const gainEl = clone.querySelector('.cr-td-gain');
            gainEl.textContent = '';
            const valSpan = document.createElement('span');

            if (p.hasRecord === false) {
                valSpan.className = 'gain-neutral';
                valSpan.textContent = 'Sin registro';
            } else {
                if (threshold !== null) {
                    valSpan.className = p.gain < threshold ? 'gain-risk' : 'gain-good';
                } else {
                    valSpan.className = getGainClass(p.gain);
                }
                valSpan.textContent = formatSignedNumber(p.gain);
            }

            gainEl.appendChild(valSpan);
            frag.appendChild(clone);
        });

        tbody.appendChild(frag);
    }

    async downloadPDF() {
        const btn = document.getElementById('btn-download-pdf');
        const card = document.getElementById('cr-report-card');
        if (!card || !this.currentMetrics) return;

        this.calendar.close();
        this.clearError();

        const btnText = btn?.querySelector('.btn-share-text');
        if (btn) btn.disabled = true;
        if (btnText) btnText.textContent = 'Generando...';

        const clanName = this.getResolvedClanName();
        const clanTag = this.getResolvedClanTag();
        const barScale = this.currentMetrics.netGain === 0 ? 0 : 1;

        const pdfClanEl = document.getElementById('cr-pdf-clan-name');
        const pdfPeriodEl = document.getElementById('cr-pdf-period');
        if (pdfClanEl) pdfClanEl.textContent = `${clanName} ${clanTag}`.trim();
        if (pdfPeriodEl) pdfPeriodEl.textContent = `Auditoría del Clan • Período: ${this.currentMetrics.start} hasta ${this.currentMetrics.end}`;

        try {
            const cleanTag = normalizeTag(this.clanTag);
            await exportElementToPdf({
                element: card,
                filename: `Informe_Clan_${cleanTag}_${getLocalDateString()}.pdf`,
                avoidBreakSelector: '.pr-climb-box, .cr-section-header, .cr-mvp-card, .cr-members-table tr',
                onclone: (clonedDoc) => {
                    const modalContent = clonedDoc.querySelector('.clan-report-modal-content');
                    if (modalContent) {
                        modalContent.classList.add('pdf-export-modal-content');
                    }

                    const pdfHeader = clonedDoc.getElementById('cr-pdf-header');
                    if (pdfHeader) pdfHeader.classList.remove('hidden');

                    const clonedCard = clonedDoc.getElementById('cr-report-card');
                    if (clonedCard) {
                        clonedCard.classList.add('pdf-export-mode');
                    }

                    const clonedFill = clonedDoc.getElementById('cr-bar-fill');
                    if (clonedFill && barScale > 0) {
                        clonedFill.classList.add('pdf-fill-full');
                    }
                }
            });
        } catch {
            this.showError('No se pudo generar el PDF. Inténtalo de nuevo.');
        } finally {
            if (btn) btn.disabled = false;
            if (btnText) btnText.textContent = 'PDF';
        }
    }
}
