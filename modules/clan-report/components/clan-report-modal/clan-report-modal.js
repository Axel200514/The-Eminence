import { ClanService } from '../../../core/services/clan.service.js?v=2.2.0';
import { HistoryService } from '../../../core/services/history.service.js?v=2.3.0';
import {
    formatNumber,
    formatSignedNumber,
    getLocalDateString,
    normalizeTag
} from '../../../shared/utils/formatters.js?v=2.2.0';
import { exportElementToPdf } from '../../../shared/utils/pdf-export.js?v=2.4.0';
import { getGainClass } from '../../../player-report/models/player-report.model.js?v=2.4.6';
import { PlayerCalendar } from '../../../player-report/components/player-calendar/player-calendar.js?v=2.4.6';
import {
    buildClanReportMetrics,
    indexClanDailyEntries,
    normalizeClanDatesFallback,
    normalizeClanHistoryToDays,
    resolveClanSelectionRange
} from '../../models/clan-report.model.js?v=2.4.6';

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
        return Boolean(modal && !modal.classList.contains('hidden'));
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
        if (!modal || modal.classList.contains('hidden')) return;
        this.calendar.close();
        this.clearError();
        this.abortPending();
        this.activeReportRequestId++;
        this.resetClimbBar();
        modal.classList.add('hidden');
        document.body.classList.remove('modal-open');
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
        modal.classList.remove('hidden');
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

    renderReport(data, start, end, fullMemberList = []) {
        document.getElementById('report-preview-container').classList.remove('hidden');
        document.getElementById('btn-download-pdf').classList.remove('hidden');
        const titleEl = document.getElementById('report-title-clan');
        if (titleEl) titleEl.textContent = `Auditoría del Clan: ${this.clanName}`;
        document.getElementById('report-subtitle-print').textContent = `Período: ${start} hasta ${end}`;

        const reportType = document.getElementById('report-type-select').value;
        const threshold = reportType === 'weekly' ? 800 : (reportType === 'monthly' ? 2000 : null);

        let netGain = 0;
        const mvpList = [];
        let riskCount = 0;
        let activeWithVariationCount = 0;
        const historyMap = new Map();

        (data || []).forEach((p) => {
            const startTrophies = Number.isFinite(Number(p.start_trophies)) ? Number(p.start_trophies) : 0;
            const endTrophies = Number.isFinite(Number(p.end_trophies)) ? Number(p.end_trophies) : startTrophies;
            const gain = endTrophies - startTrophies;
            historyMap.set(normalizeTag(p.player_tag), {
                player_tag: p.player_tag,
                player_name: p.player_name,
                gain,
                hasRecord: true
            });
        });

        const membersArray = Array.isArray(fullMemberList) ? fullMemberList : [];

        membersArray.forEach((m) => {
            const tagKey = normalizeTag(m.tag || m.player_tag);
            const record = historyMap.get(tagKey);
            if (record) {
                netGain += record.gain;
                if (record.gain !== 0) activeWithVariationCount++;
                const isRisk = threshold !== null ? record.gain < threshold : record.gain <= 0;
                if (isRisk) riskCount++;
                mvpList.push({ ...record, isRisk });
            } else {
                if (threshold !== null) riskCount++;
                mvpList.push({
                    player_tag: m.tag || m.player_tag,
                    player_name: m.name || m.player_name,
                    gain: 0,
                    isRisk: true,
                    hasRecord: false
                });
            }
        });

        if (membersArray.length === 0) {
            historyMap.forEach((record) => {
                netGain += record.gain;
                if (record.gain !== 0) activeWithVariationCount++;
                const isRisk = threshold !== null ? record.gain < threshold : record.gain <= 0;
                if (isRisk) riskCount++;
                mvpList.push({ ...record, isRisk });
            });
        }

        mvpList.sort((a, b) => b.gain - a.gain);

        const netGainEl = document.getElementById('report-net-gain');
        netGainEl.textContent = `${formatSignedNumber(netGain)} Copas`;
        netGainEl.className = netGain >= 0 ? 'gain-good' : 'gain-risk';

        const totalCount = membersArray.length > 0 ? membersArray.length : (data || []).length;
        const activeCount = historyMap.size;
        const activeMembersEl = document.getElementById('report-active-members');
        activeMembersEl.textContent = `${activeCount} / ${totalCount} Miembros`;
        activeMembersEl.title = `${activeCount} con registro histórico (${activeWithVariationCount} con variación de copas)`;

        const riskMembersEl = document.getElementById('report-risk-members');
        riskMembersEl.textContent = reportType === 'global' ? 'N/A' : `${riskCount} Jugadores`;

        const qualifyingMvps = mvpList.filter((p) => p.hasRecord && (threshold !== null ? p.gain >= threshold : p.gain > 0));
        const mvpPlayers = qualifyingMvps.slice(0, 5);
        const mvpTags = new Set(mvpPlayers.map((p) => normalizeTag(p.player_tag)));
        const restOfMembers = mvpList.filter((p) => !mvpTags.has(normalizeTag(p.player_tag)));

        const mvpContainer = document.getElementById('report-mvp-list');
        const mvpTemplate = document.getElementById('report-mvp-template');
        mvpContainer.textContent = '';

        if (mvpTemplate) {
            const mvpFragment = document.createDocumentFragment();
            if (mvpPlayers.length === 0) {
                const tr = document.createElement('tr');
                const td = document.createElement('td');
                td.colSpan = 2;
                td.className = 'text-center report-empty-cell';
                td.textContent = 'Ningún jugador alcanzó el aporte mínimo de MVP.';
                tr.appendChild(td);
                mvpFragment.appendChild(tr);
            } else {
                mvpPlayers.forEach((p, i) => {
                    const clone = mvpTemplate.content.cloneNode(true);
                    clone.querySelector('.mvp-name').textContent = `#${i + 1} ${p.player_name}`;
                    clone.querySelector('.mvp-gain').textContent = formatSignedNumber(p.gain);
                    mvpFragment.appendChild(clone);
                });
            }
            mvpContainer.appendChild(mvpFragment);
        }

        const inactiveContainer = document.getElementById('report-inactive-list');
        const inactiveTemplate = document.getElementById('report-inactive-template');
        inactiveContainer.textContent = '';

        if (inactiveTemplate) {
            const inactiveFragment = document.createDocumentFragment();
            if (restOfMembers.length === 0) {
                const tr = document.createElement('tr');
                const td = document.createElement('td');
                td.colSpan = 3;
                td.className = 'text-center report-empty-cell';
                td.textContent = 'No hay más miembros que mostrar.';
                tr.appendChild(td);
                inactiveFragment.appendChild(tr);
            } else {
                restOfMembers.forEach((p, i) => {
                    const clone = inactiveTemplate.content.cloneNode(true);
                    const rankNum = i + mvpPlayers.length + 1;
                    clone.querySelector('.inactive-name').textContent = `#${rankNum} ${p.player_name}`;
                    clone.querySelector('.inactive-tag').textContent = p.player_tag;

                    const gainEl = clone.querySelector('.inactive-gain');
                    gainEl.textContent = '';
                    const valSpan = document.createElement('span');

                    if (p.hasRecord === false) {
                        valSpan.className = 'gain-neutral';
                        valSpan.textContent = 'Sin registro';
                    } else {
                        if (threshold !== null) {
                            valSpan.className = p.gain < threshold ? 'gain-risk' : 'gain-good';
                        } else {
                            valSpan.className = p.gain > 0 ? 'gain-good' : (p.gain < 0 ? 'gain-risk' : 'gain-neutral');
                        }
                        valSpan.textContent = formatSignedNumber(p.gain);
                    }
                    gainEl.appendChild(valSpan);
                    inactiveFragment.appendChild(clone);
                });
            }
            inactiveContainer.appendChild(inactiveFragment);
        }
    }

    async downloadPDF() {
        const btn = document.getElementById('btn-download-pdf');
        const element = document.getElementById('report-content-print');

        if (!element) return;
        this.clearError();

        if (btn) {
            btn.disabled = true;
            btn.textContent = 'Procesando...';
        }

        try {
            const cleanTag = normalizeTag(this.clanTag);
            await exportElementToPdf({
                element,
                filename: `Informe_Clan_${cleanTag}_${getLocalDateString()}.pdf`,
                onclone: (clonedDoc) => {
                    const reportModal = clonedDoc.getElementById('report-modal');
                    if (reportModal) {
                        reportModal.classList.add('clan-pdf-export-mode');
                    }
                }
            });
        } catch (err) {
            console.error('PDF error:', err);
            this.showError(`Error generando PDF: ${err.message}`);
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = 'Descargar PDF';
            }
        }
    }
}
