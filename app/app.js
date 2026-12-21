import { APP_CONFIG, resolveClanKey } from './app.config.js?v=2.2.0';
import { ClanService } from '../modules/core/services/clan.service.js?v=2.2.0';
import { PlayerService } from '../modules/core/services/player.service.js?v=2.2.0';
import { HistoryService } from '../modules/core/services/history.service.js?v=2.3.0';
import { ChartManager } from '../modules/shared/utils/chart.js?v=2.2.2';
import {
    formatNumber,
    formatRole,
    formatSignedNumber,
    getBrawlerIconUrl,
    getFameIconUrl,
    getLocalDateString,
    getProfileIconUrl,
    getRankedIconUrl,
    getRoleBadgeClass,
    initDynamicYear,
    normalizeTag,
    parseUtcDate,
    sanitizeFilename,
    setAvatarImage
} from '../modules/shared/utils/formatters.js?v=2.2.0';
import { ReportManager } from '../modules/clan-report/components/clan-report-modal/clan-report-modal.js?v=2.5.5';
import { PlayerReportManager } from '../modules/player-report/components/player-report-modal/player-report-modal.js?v=2.5.5';
import { ensureHtml2Canvas } from '../modules/shared/utils/script-loader.js?v=2.2.0';
import { animateCountUp, closeModalWithMotion, openModalWithMotion } from '../modules/shared/utils/motion.js?v=2.5.5';

const CLAN_CACHE_TTL_MS = 2 * 60 * 60 * 1000;

function stripBrawlColorTags(text) {
    return String(text || '').replace(/<\/?c[0-9a-fA-F]*>/gi, '').trim();
}

function attachButtonBehavior(el, handler) {
    if (!el) return;
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.addEventListener('click', handler);
    el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handler(e);
        }
    });
}

export class ClanTrackerApp {
    constructor({ clanKey = null } = {}) {
        this.activeClanKey = clanKey || resolveClanKey(window.location.search, window.location.hash);
        this.clanData = null;
        this.clanCache = new Map();
        this.clanPendingPromises = new Map();
        this.featuredPlayerData = null;
        this.backgroundSyncStarted = false;
        this.hasShownWinners = false;
        this.podiumCache = {};
        this.activeClanRequestId = 0;
        this.activePlayerRequestId = 0;
        this.playerAbortController = null;
        this.clanChartAbortController = null;
        this.playerChartAbortController = null;
        this.clanChartHistory = [];
        this.clanChartDays = 7;
        this.searchDebounceTimer = null;

        this.dom = {
            loading: document.getElementById('state-loading'),
            content: document.getElementById('state-content'),
            error: document.getElementById('state-error'),
            errorMessage: document.getElementById('error-message'),

            clanName: document.getElementById('clan-name'),
            clanTag: document.getElementById('clan-tag'),
            clanDesc: document.getElementById('clan-desc'),
            totalTrophies: document.getElementById('total-trophies'),
            memberCount: document.getElementById('member-count'),
            requiredTrophies: document.getElementById('required-trophies'),
            presidentName: document.getElementById('president-name'),

            membersList: document.getElementById('members-list'),
            searchInput: document.getElementById('search-input'),
            sortSelect: document.getElementById('sort-select'),
            clanSwitcher: document.querySelector('.floating-clan-switcher'),
            clanSwitcherMenu: document.getElementById('clan-switcher-menu'),
            switchClanBtn: document.getElementById('btn-switch-clan'),

            memberTemplate: document.getElementById('member-template')
        };

        const activeClan = this.getActiveClanConfig();
        this.reportManager = new ReportManager(() => this.clanData, activeClan.tag, activeClan.name);
        this.playerReportManager = new PlayerReportManager();
        this.init();
    }

    getClansList() {
        return Object.values(APP_CONFIG.CLANS);
    }

    getActiveClanConfig() {
        return APP_CONFIG.CLANS[this.activeClanKey] || APP_CONFIG.CLANS.clan1;
    }

    init() {
        initDynamicYear();
        this.currentPodiumPeriod = 'current';

        this.updateClanMetadataUI();
        this.setupEvents();
        this.setupPodium();
        this.setupModalsAccessibility();
        this.loadClan();
    }

    renderClanSwitcherMenu() {
        const menu = this.dom.clanSwitcherMenu;
        const optionTemplate = document.getElementById('clan-switcher-option-template');
        if (!menu || !optionTemplate) return;

        const frag = document.createDocumentFragment();
        this.getClansList().forEach((clan) => {
            const clone = optionTemplate.content.cloneNode(true);
            const btn = clone.querySelector('.clan-switcher-option');
            const isActive = clan.key === this.activeClanKey;
            if (isActive) {
                btn.classList.add('active');
                btn.setAttribute('aria-current', 'true');
            }

            clone.querySelector('.clan-switcher-option-name').textContent = clan.name;
            clone.querySelector('.clan-switcher-option-tag').textContent = `#${clan.tag}`;

            btn.addEventListener('click', () => {
                this.toggleClanSwitcher(false);
                this.switchClan(clan.key);
            });

            frag.appendChild(clone);
        });

        menu.replaceChildren(frag);
    }

    toggleClanSwitcher(forceState = null) {
        const menu = this.dom.clanSwitcherMenu;
        const btn = this.dom.switchClanBtn;
        const wrapper = this.dom.clanSwitcher;
        if (!menu || !btn) return;

        const isCurrentlyOpen = !menu.classList.contains('hidden');
        const nextOpen = forceState !== null ? Boolean(forceState) : !isCurrentlyOpen;

        menu.classList.toggle('hidden', !nextOpen);
        btn.setAttribute('aria-expanded', String(nextOpen));
        if (wrapper) {
            wrapper.classList.toggle('open', nextOpen);
        }
    }

    updateClanMetadataUI() {
        const clan = this.getActiveClanConfig();

        document.title = `${clan.name} | ${APP_CONFIG.APP_NAME}`;
        const metaDesc = document.querySelector('meta[name="description"]');
        if (metaDesc) metaDesc.setAttribute('content', clan.description);

        if (this.dom.switchClanBtn) {
            const fullText = this.dom.switchClanBtn.querySelector('.switch-clan-full');
            const shortText = this.dom.switchClanBtn.querySelector('.switch-clan-short');
            if (fullText) fullText.textContent = clan.name;
            if (shortText) shortText.textContent = clan.shortLabel;
            this.dom.switchClanBtn.setAttribute('aria-label', `${clan.name} - Cambiar de clan`);
        }

        this.renderClanSwitcherMenu();
    }

    async switchClan(nextClanKey, { updateHistory = true } = {}) {
        if (!APP_CONFIG.CLANS[nextClanKey] || nextClanKey === this.activeClanKey) return;
        this.activeClanKey = nextClanKey;
        this.toggleClanSwitcher(false);

        const clan = this.getActiveClanConfig();
        if (updateHistory && window.history && window.history.pushState) {
            const nextUrl = nextClanKey === APP_CONFIG.DEFAULT_CLAN_KEY
                ? window.location.pathname
                : `?clan=${clan.queryValue}`;
            window.history.pushState({ clanKey: nextClanKey }, '', nextUrl);
        }

        this.updateClanMetadataUI();
        this.reportManager.setClan(clan.tag, clan.name);
        this.clanChartHistory = [];
        this.clanChartDays = 7;
        if (this.playerReportManager.entityType === 'clan') {
            this.playerReportManager.close({ immediate: true });
            this.playerReportManager.resetCache();
        }
        if (this.dom.searchInput) this.dom.searchInput.value = '';
        await this.loadClan();
    }

    setupEvents() {
        if (this.dom.searchInput) {
            this.dom.searchInput.addEventListener('input', () => {
                clearTimeout(this.searchDebounceTimer);
                this.searchDebounceTimer = setTimeout(() => this.renderMembers(), 120);
            });
        }

        if (this.dom.sortSelect) {
            this.dom.sortSelect.addEventListener('change', () => {
                this.renderMembers();
            });
        }

        if (this.dom.switchClanBtn) {
            this.dom.switchClanBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleClanSwitcher();
            });
        }

        document.addEventListener('click', (e) => {
            if (!this.dom.clanSwitcherMenu || this.dom.clanSwitcherMenu.classList.contains('hidden')) return;
            if (this.dom.clanSwitcher && !this.dom.clanSwitcher.contains(e.target)) {
                this.toggleClanSwitcher(false);
            }
        });

        window.addEventListener('popstate', () => {
            const key = resolveClanKey(window.location.search, window.location.hash);
            if (key !== this.activeClanKey) {
                this.switchClan(key, { updateHistory: false });
            }
        });

        const retryBtn = document.getElementById('btn-retry-clan');
        if (retryBtn) {
            retryBtn.addEventListener('click', () => this.loadClan());
        }
    }

    setupModalsAccessibility() {
        const playerModal = document.getElementById('player-modal');
        const podiumModal = document.getElementById('podium-modal');
        const reportModal = document.getElementById('report-modal');
        const closePlayerBtn = document.getElementById('close-modal');
        const closePodiumBtn = document.getElementById('close-podium');

        const closePlayerModal = () => {
            if (!playerModal || playerModal.classList.contains('hidden') || playerModal.classList.contains('modal-closing')) return;
            this.playerReportManager.close({ immediate: true });
            this.playerReportManager.resetCache();
            this.activePlayerRequestId++;
            if (this.playerAbortController) {
                this.playerAbortController.abort();
                this.playerAbortController = null;
            }
            if (this.playerChartAbortController) {
                this.playerChartAbortController.abort();
                this.playerChartAbortController = null;
            }
            closeModalWithMotion(playerModal, () => {
                ChartManager.destroy('player-chart');
                document.body.classList.remove('modal-open');
            });
        };

        const chartTrigger = document.getElementById('player-chart-trigger');
        attachButtonBehavior(chartTrigger, () => this.playerReportManager.open());

        const clanChartTrigger = document.getElementById('clan-chart-trigger');
        attachButtonBehavior(clanChartTrigger, () => {
            if (!this.clanData) return;
            this.playerReportManager.resetCache();
            this.playerReportManager.setContext({
                entityType: 'clan',
                name: this.clanData.name,
                tag: this.clanData.tag,
                iconUrl: 'styles/Icons/Logo_Clean.webp',
                days: this.clanChartDays,
                history: this.clanChartHistory
            });
            this.playerReportManager.open();
        });

        const closePodiumModal = () => {
            if (!podiumModal || podiumModal.classList.contains('hidden') || podiumModal.classList.contains('modal-closing')) return;
            podiumModal.querySelector('.winner-announcement-overlay')?.remove();
            closeModalWithMotion(podiumModal, () => {
                document.body.classList.remove('modal-open');
            });
        };

        if (closePlayerBtn) closePlayerBtn.onclick = closePlayerModal;
        if (playerModal) {
            playerModal.onclick = (e) => {
                if (e.target === playerModal) closePlayerModal();
            };
        }

        if (closePodiumBtn) closePodiumBtn.onclick = closePodiumModal;
        if (podiumModal) {
            const podiumContent = podiumModal.querySelector('.podium-modal-content');
            podiumModal.onclick = (e) => {
                if (e.target === podiumModal) closePodiumModal();
            };
            podiumModal.addEventListener('wheel', (e) => {
                if (e.target !== podiumModal || !podiumContent) return;
                if (podiumModal.querySelector('.winner-announcement-overlay')) return;
                e.preventDefault();
                const factor = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? podiumContent.clientHeight : 1);
                podiumContent.scrollTop += e.deltaY * factor;
            }, { passive: false });
            podiumModal.addEventListener('touchmove', (e) => {
                if (e.target === podiumModal) {
                    e.preventDefault();
                }
            }, { passive: false });
        }

        window.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            if (this.dom.clanSwitcherMenu && !this.dom.clanSwitcherMenu.classList.contains('hidden')) {
                this.toggleClanSwitcher(false);
                return;
            }
            if (this.playerReportManager.isCalendarOpen()) {
                this.playerReportManager.closeCalendar();
                return;
            }
            if (this.playerReportManager.isOpen()) {
                this.playerReportManager.close();
                return;
            }
            if (playerModal && !playerModal.classList.contains('hidden')) {
                closePlayerModal();
                return;
            }
            if (podiumModal && !podiumModal.classList.contains('hidden')) {
                closePodiumModal();
                return;
            }
            if (reportModal && !reportModal.classList.contains('hidden')) {
                if (this.reportManager.isCalendarOpen()) {
                    this.reportManager.closeCalendar();
                    return;
                }
                this.reportManager.closeModal();
            }
        });
    }

    setupPodium() {
        const btn = document.getElementById('btn-podium');
        const modal = document.getElementById('podium-modal');
        if (!btn || !modal) return;

        const preload = () => {
            if (!this.podiumMembersData && !this.podiumLoadingPromise) {
                this.loadPodiumData(true);
            }
        };

        btn.addEventListener('mouseenter', preload);
        btn.addEventListener('focus', preload);

        btn.addEventListener('click', () => {
            openModalWithMotion(modal);
            document.body.classList.add('modal-open');
            const podiumCard = modal.querySelector('.podium-modal-content');
            if (podiumCard) {
                podiumCard.scrollTop = 0;
                podiumCard.focus({ preventScroll: true });
            }
            if (this.podiumMembersData) {
                const loadingEl = document.getElementById('podium-loading');
                const contentEl = document.getElementById('podium-content');
                if (loadingEl) loadingEl.classList.add('hidden');
                if (contentEl) contentEl.classList.remove('hidden');
                const topList = document.getElementById('podium-top');
                if (!topList || !topList.hasChildNodes() || this.lastRenderedScope !== (this.currentPodiumScope || 'general') || this.lastRenderedPeriod !== this.currentPodiumPeriod) {
                    this.renderPodiumScope();
                }
                this.showAllWinnersAnnouncement();
            } else {
                this.loadPodiumData(false);
            }
        });

        const periodTabs = document.querySelectorAll('#podium-period-tabs button');
        periodTabs.forEach((button) => {
            button.classList.toggle('active', button.dataset.period === this.currentPodiumPeriod);
            button.onclick = () => {
                const period = button.dataset.period || 'current';
                if (this.currentPodiumPeriod === period) return;
                periodTabs.forEach((b) => b.classList.remove('active'));
                button.classList.add('active');
                this.currentPodiumPeriod = period;
                this.switchPodiumPeriod(period);
            };
        });

        const tabButtons = document.querySelectorAll('#podium-tabs button');
        tabButtons.forEach((button) => {
            const scopeClan = APP_CONFIG.CLANS[button.dataset.scope];
            if (scopeClan) {
                const labelEl = button.querySelector('span');
                if (labelEl) labelEl.textContent = scopeClan.shortLabel;
            }
            button.onclick = () => {
                tabButtons.forEach((b) => b.classList.remove('active'));
                button.classList.add('active');
                this.currentPodiumScope = button.dataset.scope || 'general';
                this.renderPodiumScope();
            };
        });
    }

    processPeriodData(pName, historyList, allMembers) {
        const historyMap = {};
        let minRecordTime = Date.now();

        (historyList || []).forEach((h) => {
            if (h.player_tag) {
                historyMap[h.player_tag] = h;
                historyMap[normalizeTag(h.player_tag)] = h;
            }
            if (h.oldest_record) {
                const parsed = parseUtcDate(h.oldest_record);
                if (parsed && parsed.getTime() < minRecordTime) {
                    minRecordTime = parsed.getTime();
                }
            }
        });

        const daysSinceStart = (Date.now() - minRecordTime) / (1000 * 60 * 60 * 24);
        const localDay = new Date().getDay();
        const daysSinceWed = (localDay - 3 + 7) % 7;

        let isWeekCompleted;
        let cycleDay;
        if (pName === 'previous') {
            isWeekCompleted = true;
            cycleDay = 7;
        } else {
            isWeekCompleted = false;
            cycleDay = daysSinceWed === 0 ? 7 : daysSinceWed;
        }

        const members = allMembers.map((m) => {
            const clean = normalizeTag(m.tag);
            const record = historyMap[m.tag] || historyMap[clean];
            let gain = 0;
            if (record) {
                if (pName === 'previous') {
                    gain = record.gain !== undefined ? record.gain : ((record.end_trophies || 0) - (record.old_trophies || 0));
                } else if (record.old_trophies !== undefined) {
                    gain = m.trophies - record.old_trophies;
                } else if (record.gain !== undefined) {
                    gain = record.gain;
                }
            }
            return { ...m, gain };
        });

        return {
            members,
            isWeekCompleted,
            cycleDay,
            daysSinceStart,
            hasHistory: Array.isArray(historyList) && historyList.length > 0
        };
    }

    getClosedWeekKey(date = new Date()) {
        const localDay = date.getDay();
        const daysSinceWed = (localDay - 3 + 7) % 7;
        const daysToClosedWed = daysSinceWed === 0 ? 7 : daysSinceWed;
        const closedWed = new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysToClosedWed);
        return getLocalDateString(closedWed);
    }

    applyPodiumCache(period) {
        const cached = this.podiumCache?.[period];
        if (!cached) return false;
        this.podiumMembersData = cached.members;
        this.isWeekCompleted = cached.isWeekCompleted;
        this.cycleDay = cached.cycleDay;
        this.daysSinceStart = cached.daysSinceStart;
        const loading = document.getElementById('podium-loading');
        const content = document.getElementById('podium-content');
        if (loading) loading.classList.add('hidden');
        if (content) content.classList.remove('hidden');
        this.renderPodiumScope();
        return true;
    }

    async switchPodiumPeriod(period) {
        this.currentPodiumPeriod = period;
        if (this.applyPodiumCache(period)) {
            return;
        }

        if (this.podiumLoadingPromise) {
            const loading = document.getElementById('podium-loading');
            const content = document.getElementById('podium-content');
            if (loading) {
                loading.textContent = 'Calculando estadísticas...';
                loading.classList.remove('hidden');
            }
            if (content) content.classList.add('hidden');
            await this.podiumLoadingPromise;
            if (this.applyPodiumCache(period)) {
                return;
            }
        }

        await this.loadPodiumData(false, period);
    }

    async loadPodiumData(isBackground = false, targetPeriod = null) {
        if (this.podiumLoadingPromise) {
            if (!isBackground) {
                const loading = document.getElementById('podium-loading');
                const content = document.getElementById('podium-content');
                if (loading) {
                    loading.textContent = 'Calculando estadísticas...';
                    loading.classList.remove('hidden');
                }
                if (content) content.classList.add('hidden');
            }
            return await this.podiumLoadingPromise;
        }

        const period = targetPeriod || this.currentPodiumPeriod || 'current';
        this.currentPodiumPeriod = period;

        const loading = document.getElementById('podium-loading');
        const content = document.getElementById('podium-content');

        if (!isBackground) {
            if (loading) {
                loading.textContent = 'Calculando estadísticas...';
                loading.classList.remove('hidden');
            }
            if (content) content.classList.add('hidden');
        }

        this.podiumLoadingPromise = (async () => {
            try {
                const clansList = this.getClansList();
                const clanPayloads = await Promise.all(
                    clansList.map((cfg) =>
                        this.fetchClanWithCache(cfg)
                            .then((data) => ({ cfg, data }))
                            .catch(() => ({ cfg, data: null }))
                    )
                );

                const allMembers = clanPayloads.flatMap(({ cfg, data }) =>
                    (data?.members || []).map((m) => ({
                        ...m,
                        clanName: data?.name || cfg.name,
                        clanScope: cfg.key
                    }))
                );
                const allTags = allMembers.map((m) => m.tag);

                if (allTags.length === 0) {
                    if (!isBackground && loading) loading.textContent = 'No se pudieron obtener datos de los clanes.';
                    return;
                }

                const [prevResult, currResult] = await Promise.all([
                    HistoryService.getPodium(allTags, 7, 'previous')
                        .then((rows) => ({ ok: true, rows: Array.isArray(rows) ? rows : [] }))
                        .catch((e) => { console.error('Error prev podium:', e); return { ok: false, rows: [] }; }),
                    HistoryService.getPodium(allTags, 7, 'current')
                        .then((rows) => ({ ok: true, rows: Array.isArray(rows) ? rows : [] }))
                        .catch((e) => { console.error('Error curr podium:', e); return { ok: false, rows: [] }; })
                ]);

                this.podiumCache = this.podiumCache || {};
                if (prevResult.ok && prevResult.rows.length > 0) {
                    this.podiumCache.previous = this.processPeriodData('previous', prevResult.rows, allMembers);
                }
                if (currResult.ok) {
                    this.podiumCache.current = this.processPeriodData('current', currResult.rows, allMembers);
                }

                const activePeriod = this.currentPodiumPeriod || 'current';
                const active = this.podiumCache[activePeriod] || null;
                if (active) {
                    document.querySelectorAll('#podium-period-tabs button').forEach((b) => {
                        b.classList.toggle('active', b.dataset.period === activePeriod);
                    });
                    this.podiumMembersData = active.members;
                    this.isWeekCompleted = active.isWeekCompleted;
                    this.cycleDay = active.cycleDay;
                    this.daysSinceStart = active.daysSinceStart;

                    this.currentPodiumScope = this.currentPodiumScope || 'general';
                    this.renderPodiumScope();

                    if (loading) loading.classList.add('hidden');
                    if (content) content.classList.remove('hidden');

                    const modal = document.getElementById('podium-modal');
                    if (modal && !modal.classList.contains('hidden')) {
                        this.showAllWinnersAnnouncement();
                    }
                } else if (!isBackground && loading) {
                    loading.textContent = activePeriod === 'previous'
                        ? 'Aún no hay registros cerrados de la semana pasada.'
                        : 'No se pudieron calcular estadísticas de la semana actual.';
                }
            } catch (e) {
                console.error('Error loading podium:', e);
                if (!isBackground && loading) loading.textContent = 'Error calculando el podio.';
            } finally {
                this.podiumLoadingPromise = null;
            }
        })();

        return await this.podiumLoadingPromise;
    }

    createPodiumListItem(m, rankLabel, isGhost = false) {
        const listTemplate = document.getElementById('podium-item-template');
        if (!listTemplate) return document.createDocumentFragment();
        const clone = listTemplate.content.cloneNode(true);
        const item = clone.querySelector('.podium-item');

        if (isGhost) item.classList.add('ghost');

        clone.querySelector('.p-rank').textContent = rankLabel;

        const icon = clone.querySelector('.p-icon');
        setAvatarImage(icon, getProfileIconUrl(m.icon?.id));

        clone.querySelector('.p-name').textContent = m.name;
        clone.querySelector('.p-clan-badge').textContent = m.clanName;
        clone.querySelector('.p-role').textContent = `• ${formatRole(m.role)}`;

        const gainClass = m.gain > 0 ? 'positive' : (m.gain < 0 ? 'negative' : 'neutral');
        const gainEl = clone.querySelector('.p-gain');
        gainEl.classList.add(gainClass);
        clone.querySelector('.p-gain-value').textContent = formatSignedNumber(m.gain);

        attachButtonBehavior(item, () => {
            document.getElementById('podium-modal')?.classList.add('hidden');
            this.openPlayerProfile(m.tag);
        });

        return clone;
    }

    renderPodiumScope() {
        if (!this.podiumMembersData) return;
        const scope = this.currentPodiumScope || 'general';
        this.lastRenderedScope = scope;
        this.lastRenderedPeriod = this.currentPodiumPeriod;
        const topList = document.getElementById('podium-top');
        const bottomList = document.getElementById('podium-bottom');
        const titleEl = document.getElementById('podium-scope-title');
        const topTemplate = document.getElementById('podium-top-template');
        const listTemplate = document.getElementById('podium-item-template');
        if (!topList || !bottomList || !topTemplate || !listTemplate) return;

        topList.replaceChildren();
        bottomList.replaceChildren();

        let filtered = [...this.podiumMembersData];
        const isPrev = this.currentPodiumPeriod === 'previous';
        const day = Math.max(1, Math.min(7, this.cycleDay || 1));
        const clanCfg = APP_CONFIG.CLANS[scope];
        if (clanCfg) {
            filtered = filtered.filter((m) => m.clanScope === scope);
            if (titleEl) {
                const label = clanCfg.name.toUpperCase();
                titleEl.textContent = isPrev
                    ? `🏆 SALÓN DE LA FAMA (${label} - SEMANA PASADA)`
                    : `🥇 LÍDERES ACTUALES (${label} - DÍA ${day}/7)`;
            }
        } else if (titleEl) {
            titleEl.textContent = isPrev
                ? '🏆 SALÓN DE LA FAMA (SEMANA PASADA)'
                : `🥇 LÍDERES ACTUALES (GENERAL - DÍA ${day}/7)`;
        }

        const fantasmonesSub = document.querySelector('.fantasmones-header .text-muted');
        if (fantasmonesSub) {
            fantasmonesSub.textContent = isPrev
                ? 'Menor aporte en copas (Semana cerrada)'
                : 'Menor aporte en copas (Ciclo actual)';
        }

        filtered.sort((a, b) => b.gain - a.gain);

        const renderTopItem = (m, rankNum) => {
            const clone = topTemplate.content.cloneNode(true);
            const step = clone.querySelector('.podium-step');
            step.classList.add(`rank-${rankNum}`);
            step.classList.add('animate');

            if (rankNum === 1) {
                const crown = clone.querySelector('.podium-crown');
                if (crown) crown.classList.remove('hidden');
            }

            clone.querySelector('.podium-player-name').textContent = m.name;
            clone.querySelector('.podium-player-clan').textContent = m.clanName;

            const avatar = clone.querySelector('.podium-avatar');
            setAvatarImage(avatar, getProfileIconUrl(m.icon?.id));

            clone.querySelector('.podium-base').textContent = rankNum;

            const gainClass = m.gain > 0 ? 'positive' : (m.gain < 0 ? 'negative' : 'neutral');
            const gainEl = clone.querySelector('.podium-player-gain');
            gainEl.classList.add(gainClass);
            const gainValueEl = clone.querySelector('.p-gain-value');
            animateCountUp(gainValueEl, m.gain, { duration: 600, format: formatSignedNumber });

            attachButtonBehavior(step, () => {
                document.getElementById('podium-modal')?.classList.add('hidden');
                this.openPlayerProfile(m.tag);
            });

            return clone;
        };

        const topFrag = document.createDocumentFragment();
        const top3 = filtered.slice(0, 3);
        if (top3[1]) topFrag.appendChild(renderTopItem(top3[1], 2));
        if (top3[0]) topFrag.appendChild(renderTopItem(top3[0], 1));
        if (top3[2]) topFrag.appendChild(renderTopItem(top3[2], 3));
        topList.appendChild(topFrag);

        const bottomFrag = document.createDocumentFragment();
        const ghosts = [...filtered].reverse();
        ghosts.slice(0, 6).forEach((m) => {
            bottomFrag.appendChild(this.createPodiumListItem(m, '👻', true));
        });
        bottomList.appendChild(bottomFrag);
    }

    showAllWinnersAnnouncement(force = false) {
        if (!force && this.hasShownWinners) return;

        const now = new Date();
        const today = getLocalDateString(now);
        const localDay = now.getDay();
        const closedWeekKey = this.getClosedWeekKey(now);
        const weeklyStorageKey = 'lastShownWeeklyWinners';
        const dailyStorageKey = 'lastShownDailyLeaders';

        let lastWeeklySeen = null;
        let lastDailySeen = null;
        try {
            lastWeeklySeen = localStorage.getItem(weeklyStorageKey);
            lastDailySeen = localStorage.getItem(dailyStorageKey);
        } catch {
            lastWeeklySeen = null;
            lastDailySeen = null;
        }

        const previousCache = this.podiumCache?.previous || null;
        const currentCache = this.podiumCache?.current || null;
        const isPostCloseWindow = localDay === 4 || localDay === 5;

        let announcementMode = null;
        let dataset = null;

        if (force) {
            announcementMode = this.currentPodiumPeriod === 'previous' ? 'previous' : 'current';
            dataset = this.podiumCache?.[announcementMode] || currentCache || previousCache;
        } else if (previousCache?.hasHistory && isPostCloseWindow && lastWeeklySeen !== closedWeekKey) {
            announcementMode = 'previous';
            dataset = previousCache;
        } else if (currentCache?.members?.length > 0 && lastDailySeen !== today) {
            announcementMode = 'current';
            dataset = currentCache;
        }

        if (!dataset || !Array.isArray(dataset.members) || dataset.members.length === 0) return;

        const template = document.getElementById('winners-announcement-template');
        if (!template) return;

        this.hasShownWinners = true;
        if (!force) {
            try {
                if (announcementMode === 'previous') {
                    localStorage.setItem(weeklyStorageKey, closedWeekKey);
                }
                localStorage.setItem(dailyStorageKey, today);
                for (let i = localStorage.length - 1; i >= 0; i--) {
                    const key = localStorage.key(i);
                    if (key && key.startsWith('hasShownWinners_')) {
                        localStorage.removeItem(key);
                    }
                }
            } catch {
            }
        }

        const existing = document.querySelector('.winner-announcement-overlay');
        if (existing) existing.remove();

        const clone = template.content.cloneNode(true);
        const overlay = clone.querySelector('.winner-announcement-overlay');
        const isFinalWinners = announcementMode === 'previous';

        const titleEl = clone.querySelector('.winners-title');
        if (titleEl) {
            if (!isFinalWinners) {
                const day = Math.max(1, Math.min(7, dataset.cycleDay || Math.ceil(dataset.daysSinceStart || 1)));
                titleEl.textContent = `🔥 LÍDERES ACTUALES (DÍA ${day}/7) 🔥`;
                titleEl.classList.remove('text-gold');
                titleEl.classList.add('text-neon');
            } else {
                titleEl.textContent = '🏆 GANADORES DE LA SEMANA PASADA 🏆';
                titleEl.classList.remove('text-neon');
                titleEl.classList.add('text-gold');
            }
        }

        const getWinner = (scope) => {
            let list = [...dataset.members];
            if (scope && scope !== 'general') {
                list = list.filter((m) => m.clanScope === scope);
            }
            return list.sort((a, b) => b.gain - a.gain)[0];
        };

        const listContainer = clone.querySelector('#winners-list-container');
        const rowTemplate = document.getElementById('winner-row-template');
        const listFrag = document.createDocumentFragment();

        const appendWinnerRow = ({ label, player, isGlobal = false }) => {
            if (!listContainer || !rowTemplate || !player) return;
            const rowClone = rowTemplate.content.cloneNode(true);
            const rowEl = rowClone.querySelector('.winner-row');
            const avatarEl = rowClone.querySelector('.winner-row-avatar');
            const labelEl = rowClone.querySelector('.winner-label');
            const nameEl = rowClone.querySelector('.winner-row-name');
            const gainEl = rowClone.querySelector('.winner-gain');

            rowEl.classList.add(isGlobal ? 'winner-gold' : 'winner-silver');
            avatarEl.classList.add(isGlobal ? 'winner-avatar' : 'winner-avatar-sm');
            avatarEl.width = isGlobal ? 64 : 54;
            avatarEl.height = isGlobal ? 64 : 54;
            setAvatarImage(avatarEl, getProfileIconUrl(player.icon?.id));

            labelEl.classList.add(isGlobal ? 'text-gold' : 'text-secondary');
            labelEl.textContent = label;
            nameEl.textContent = player.name;

            gainEl.textContent = `${formatSignedNumber(player.gain)} Copas`;

            listFrag.appendChild(rowClone);
        };

        appendWinnerRow({ label: 'GLOBAL', player: getWinner('general'), isGlobal: true });
        this.getClansList().forEach((clan) => {
            appendWinnerRow({
                label: clan.name.toUpperCase(),
                player: getWinner(clan.key),
                isGlobal: false
            });
        });
        if (listContainer) {
            listContainer.appendChild(listFrag);
        }

        const confettiContainer = clone.querySelector('.confetti-container');
        const confettiTemplate = document.getElementById('confetti-template');
        if (confettiContainer && confettiTemplate && isFinalWinners) {
            const colors = ['#ffcf33', '#ff003c', '#009dff', '#00ff66', '#d000ff'];
            const frag = document.createDocumentFragment();

            for (let i = 0; i < 28; i++) {
                const confNode = confettiTemplate.content.cloneNode(true);
                const conf = confNode.querySelector('.confetti-piece');

                conf.style.setProperty('--left', `${Math.random() * 100}%`);
                conf.style.setProperty('--bg-color', colors[Math.floor(Math.random() * colors.length)]);
                conf.style.setProperty('--anim-delay', `${Math.random() * 2}s`);
                conf.style.setProperty('--anim-dur', `${Math.random() * 2 + 2}s`);

                frag.appendChild(confNode);
            }
            confettiContainer.appendChild(frag);
        }

        const closeBtn = clone.querySelector('.close-announcement-btn');
        if (closeBtn) {
            closeBtn.onclick = () => {
                overlay.classList.add('fade-out');
                setTimeout(() => {
                    if (overlay && overlay.parentNode) overlay.remove();
                    document.querySelector('#podium-modal .podium-modal-content')?.focus({ preventScroll: true });
                }, 500);
            };
        }

        const modal = document.getElementById('podium-modal');
        if (modal) {
            modal.appendChild(clone);
        }
    }

    async fetchClanWithCache(clanCfg) {
        const cached = this.clanCache.get(clanCfg.key);
        if (cached && (Date.now() - cached.fetchedAt) < CLAN_CACHE_TTL_MS) {
            return cached.data;
        }

        if (this.clanPendingPromises.has(clanCfg.key)) {
            return await this.clanPendingPromises.get(clanCfg.key);
        }

        const promise = ClanService.getClanData(clanCfg.tag)
            .then((data) => {
                this.clanCache.set(clanCfg.key, { data, fetchedAt: Date.now() });
                return data;
            })
            .finally(() => {
                this.clanPendingPromises.delete(clanCfg.key);
            });

        this.clanPendingPromises.set(clanCfg.key, promise);
        return await promise;
    }

    scheduleBackgroundSync() {
        if (this.backgroundSyncStarted) return;
        this.backgroundSyncStarted = true;

        const runSync = () => {
            this.syncMonitoredEntitiesInBackground();
        };

        if (typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(runSync, { timeout: 2500 });
        } else {
            setTimeout(runSync, 900);
        }
    }

    async syncMonitoredEntitiesInBackground() {
        const otherClans = this.getClansList().filter((cfg) => cfg.key !== this.activeClanKey);
        const featuredTag = APP_CONFIG.ORBIT_FEATURED_PLAYER?.tag;

        const tasks = otherClans.map((cfg) =>
            this.fetchClanWithCache(cfg).catch(() => null)
        );

        if (featuredTag) {
            tasks.push(
                PlayerService.getPlayerData(featuredTag)
                    .then((playerData) => {
                        if (!playerData) return;
                        this.featuredPlayerData = playerData;
                        this.updateFeaturedOrbitSatellite(playerData);
                    })
                    .catch(() => null)
            );
        }

        await Promise.allSettled(tasks);
    }

    updateFeaturedOrbitSatellite(playerData) {
        if (!playerData) return;
        const sat = document.querySelector('#orbit-system-container [data-featured-orbit="true"]');
        if (!sat) return;

        const img = sat.querySelector('img');
        const srOnly = sat.querySelector('.sr-only');
        if (img && playerData.icon?.id) {
            img.src = getProfileIconUrl(playerData.icon.id);
        }
        if (srOnly && playerData.name) {
            srOnly.textContent = `Yo (${playerData.name})`;
        }
    }

    async loadClan() {
        const clanCfg = this.getActiveClanConfig();
        this.activeClanRequestId++;
        const requestId = this.activeClanRequestId;
        this.showState('loading');
        try {
            const data = await this.fetchClanWithCache(clanCfg);
            if (requestId !== this.activeClanRequestId) return;
            this.clanData = data;
            this.renderHeader();
            this.renderMembers();
            initOrbitAnimation(this.clanData, this.featuredPlayerData);
            this.showState('content');
            this.setupClanChart();
            this.scheduleBackgroundSync();
        } catch (error) {
            if (requestId !== this.activeClanRequestId) return;
            this.dom.errorMessage.textContent = 'No se pudieron cargar los datos del clan. Inténtalo de nuevo.';
            this.showState('error');
        }
    }

    showState(state) {
        this.dom.loading.classList.toggle('hidden', state !== 'loading');
        this.dom.content.classList.toggle('hidden', state !== 'content');
        this.dom.error.classList.toggle('hidden', state !== 'error');
    }

    async setupClanChart() {
        const clanTag = this.clanData.tag;
        const buttons = document.querySelectorAll('#clan-chart-filters button');

        const loadChart = async (days) => {
            if (this.clanChartAbortController) {
                this.clanChartAbortController.abort();
            }
            this.clanChartAbortController = new AbortController();
            const { signal } = this.clanChartAbortController;

            try {
                const data = await HistoryService.getHistory('clan', clanTag, days, { signal });
                this.clanChartDays = days;
                this.clanChartHistory = Array.isArray(data) ? data : [];
                ChartManager.render(
                    'clan-chart',
                    'clan',
                    data,
                    'Copas Totales',
                    'rgba(102, 252, 241, 1)',
                    'Sin snapshots registrados para este período.'
                );
            } catch (e) {
                if (e.name === 'AbortError') return;
                console.error('Error loading clan chart:', e);
                this.clanChartDays = days;
                this.clanChartHistory = [];
                ChartManager.render('clan-chart', 'clan', [], 'Copas Totales', 'rgba(102, 252, 241, 1)', 'No se pudo cargar el historial del clan.');
            }
        };

        buttons.forEach((btn) => {
            const btnDays = Number(btn.dataset.days);
            btn.classList.toggle('active', btnDays === 7);
            btn.onclick = () => {
                buttons.forEach((b) => b.classList.remove('active'));
                btn.classList.add('active');
                loadChart(btnDays);
            };
        });

        loadChart(7);
    }

    renderHeader() {
        const { name, tag, description, trophies, requiredTrophies, members } = this.clanData;
        const president = (members || []).find((m) => m.role === 'president');
        const totalMembers = (members || []).length;

        this.dom.clanName.textContent = name;
        this.dom.clanTag.textContent = tag;
        this.dom.clanDesc.textContent = stripBrawlColorTags(description) || 'Sin descripción';
        animateCountUp(this.dom.totalTrophies, trophies, { duration: 750, format: formatNumber });
        animateCountUp(this.dom.memberCount, totalMembers, { duration: 500, format: (v) => `${v} / 30` });
        this.dom.requiredTrophies.textContent = formatNumber(requiredTrophies);
        this.dom.presidentName.textContent = president ? president.name : 'N/A';
    }

    renderMembers() {
        const query = (this.dom.searchInput?.value || '').toLowerCase().trim();
        const sortBy = this.dom.sortSelect?.value || 'trophies-desc';

        let members = [...(this.clanData?.members || [])];

        if (query) {
            members = members.filter((m) =>
                m.name.toLowerCase().includes(query) ||
                m.tag.toLowerCase().includes(query)
            );
        }

        members.sort((a, b) => {
            if (sortBy === 'trophies-desc') return b.trophies - a.trophies;
            if (sortBy === 'trophies-asc') return a.trophies - b.trophies;
            if (sortBy === 'name-asc') return a.name.localeCompare(b.name);
            return 0;
        });

        this.dom.membersList.textContent = '';

        if (members.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'glass-panel empty-state-card';
            empty.textContent = query
                ? 'No se encontraron miembros con ese nombre o tag.'
                : 'No hay miembros disponibles en este club.';
            this.dom.membersList.appendChild(empty);
            return;
        }

        const fragment = document.createDocumentFragment();

        members.forEach((member, index) => {
            const clone = this.dom.memberTemplate.content.cloneNode(true);
            const card = clone.querySelector('.member-card');

            card.classList.add('clickable', 'stagger-in');
            card.style.setProperty('--stagger-delay', `${Math.min(index * 22, 260)}ms`);
            attachButtonBehavior(card, () => this.openPlayerProfile(member.tag));

            clone.querySelector('.member-rank').textContent = `#${index + 1}`;

            const avatar = clone.querySelector('.member-avatar');
            const iconId = member.icon ? member.icon.id : null;
            setAvatarImage(avatar, getProfileIconUrl(iconId));

            clone.querySelector('.member-name').textContent = member.name;
            clone.querySelector('.member-tag').textContent = member.tag;
            clone.querySelector('.member-trophies').textContent = formatNumber(member.trophies);

            const badge = clone.querySelector('.member-role-badge');
            badge.textContent = formatRole(member.role);
            badge.classList.add(getRoleBadgeClass(member.role));

            fragment.appendChild(clone);
        });

        this.dom.membersList.appendChild(fragment);
    }

    async setupPlayerChart(tag, requestId, playerData = null) {
        const buttons = document.querySelectorAll('#player-chart-filters button[data-days]');

        const loadChart = async (days) => {
            if (this.playerChartAbortController) {
                this.playerChartAbortController.abort();
            }
            this.playerChartAbortController = new AbortController();
            const { signal } = this.playerChartAbortController;

            try {
                const data = await HistoryService.getHistory('player', tag, days, { signal });
                if (requestId !== this.activePlayerRequestId) return;
                ChartManager.render(
                    'player-chart',
                    'player',
                    data,
                    'Copas Actuales',
                    'rgba(0, 229, 255, 1)',
                    'Sin datos históricos del jugador en este período.'
                );
                this.playerReportManager.setContext({ player: playerData, tag, days, history: data });
            } catch (e) {
                if (e.name === 'AbortError') return;
                console.error('Error loading player chart:', e);
                if (requestId === this.activePlayerRequestId) {
                    ChartManager.render('player-chart', 'player', [], 'Copas Actuales', 'rgba(0, 229, 255, 1)', 'No se pudo cargar el historial.');
                    this.playerReportManager.setContext({ player: playerData, tag, days, history: [] });
                }
            }
        };

        buttons.forEach((btn) => {
            const btnDays = Number(btn.dataset.days);
            btn.classList.toggle('active', btnDays === 7);
            btn.onclick = () => {
                buttons.forEach((b) => b.classList.remove('active'));
                btn.classList.add('active');
                loadChart(btnDays);
            };
        });

        loadChart(7);
    }

    async openPlayerProfile(tag) {
        const modal = document.getElementById('player-modal');
        const loading = document.getElementById('modal-loading');
        const error = document.getElementById('modal-error');
        const body = document.getElementById('modal-body');

        this.activePlayerRequestId++;
        const requestId = this.activePlayerRequestId;

        this.playerReportManager.close();
        this.playerReportManager.resetCache();
        ChartManager.destroy('player-chart');

        if (this.playerAbortController) {
            this.playerAbortController.abort();
        }
        if (this.playerChartAbortController) {
            this.playerChartAbortController.abort();
            this.playerChartAbortController = null;
        }
        this.playerAbortController = new AbortController();

        openModalWithMotion(modal);
        document.body.classList.add('modal-open');
        loading.classList.remove('hidden');
        error.classList.add('hidden');
        body.classList.add('hidden');

        try {
            const data = await PlayerService.getPlayerData(tag, { signal: this.playerAbortController.signal });
            if (requestId !== this.activePlayerRequestId) return;

            const total3v3 = data['3vs3Victories'] || 0;
            const totalSolo = data.soloVictories || 0;
            const totalDuo = data.duoVictories || 0;
            const totalWins = total3v3 + totalSolo + totalDuo;
            const totalMatchesEstimated = totalWins * 2;
            const hoursSpent = Math.floor((totalMatchesEstimated * 2.5) / 60);

            const brawlers = data.brawlers || [];
            let unlockedStarPowers = 0;
            let unlockedGadgets = 0;
            let unlockedGears = 0;
            let unlockedHypercharges = 0;
            let totalPrestigeTrophies = 0;
            let prestige1Count = 0;
            let prestige2Count = 0;
            let prestige3Count = 0;

            brawlers.forEach((b) => {
                unlockedStarPowers += (b.starPowers || []).length;
                unlockedGadgets += (b.gadgets || []).length;
                unlockedGears += (b.gears || []).length;
                unlockedHypercharges += (b.hyperCharges || []).length;

                const current = b.trophies || 0;
                const peak = Math.max(current, b.highestTrophies || 0);

                if (current > 1000) {
                    totalPrestigeTrophies += (current - 1000);
                }

                if (peak >= 1000) prestige1Count++;
                if (peak >= 2000) prestige2Count++;
                if (peak >= 3000) prestige3Count++;
            });

            const totalPrestigeCount = prestige1Count + prestige2Count + prestige3Count;

            const currentRanked = data.rankedRankName || 'Sin Rango';
            const currentRankedElo = data.rankedElo ? `Ranked Actual (${formatNumber(data.rankedElo)})` : 'Ranked Actual';
            const highestRanked = data.highestAllTimeRankedRankName || (data.rankedRankName || 'Sin Rango');
            const highestRankedElo = data.highestAllTimeRankedElo ? `Récord Ranked (${formatNumber(data.highestAllTimeRankedElo)})` : 'Récord Ranked';

            const currentFame = data.fameTierName || 'Sin Fama';
            const famePoints = data.fame ? `Fama (${formatNumber(data.fame)} pts)` : 'Fama Mundial';

            const rankedIcon = getRankedIconUrl(data.rankedRankName);
            const highestRankedIcon = getRankedIconUrl(data.highestAllTimeRankedRankName || data.rankedRankName);
            const fameIcon = getFameIconUrl(data.fameTierName);

            document.getElementById('sc-name').textContent = data.name;
            document.getElementById('sc-tag').textContent = data.tag;
            document.getElementById('sc-trophies').textContent = formatNumber(data.trophies);
            document.getElementById('sc-highest').textContent = formatNumber(data.highestTrophies);
            document.getElementById('sc-prestige-trophies').textContent = formatNumber(totalPrestigeTrophies);
            document.getElementById('sc-total-prestige').textContent = formatNumber(totalPrestigeCount);
            document.getElementById('sc-prestige-1').textContent = formatNumber(prestige1Count);
            document.getElementById('sc-prestige-2').textContent = formatNumber(prestige2Count);
            document.getElementById('sc-prestige-3').textContent = formatNumber(prestige3Count);
            document.getElementById('sc-ranked').textContent = currentRanked;
            document.getElementById('sc-ranked-label').textContent = currentRankedElo;
            document.getElementById('sc-ranked-icon').src = rankedIcon;
            document.getElementById('sc-ranked-highest').textContent = highestRanked;
            document.getElementById('sc-ranked-highest-label').textContent = highestRankedElo;
            document.getElementById('sc-ranked-highest-icon').src = highestRankedIcon;
            document.getElementById('sc-fame').textContent = currentFame;
            document.getElementById('sc-fame-label').textContent = famePoints;
            document.getElementById('sc-fame-icon').src = fameIcon;
            document.getElementById('sc-level').textContent = data.expLevel;
            document.getElementById('sc-xp').textContent = formatNumber(data.expPoints);
            document.getElementById('sc-total-wins').textContent = formatNumber(totalWins);
            document.getElementById('sc-hours').textContent = formatNumber(hoursSpent);
            document.getElementById('sc-3v3').textContent = formatNumber(total3v3);
            document.getElementById('sc-solo').textContent = formatNumber(totalSolo);
            document.getElementById('sc-duo').textContent = formatNumber(totalDuo);

            const captureBtn = document.getElementById('capture-btn');
            captureBtn.classList.remove('hidden');
            captureBtn.onclick = async () => {
                const btnText = captureBtn.querySelector('.btn-share-text');
                captureBtn.disabled = true;
                if (btnText) btnText.textContent = 'Generando...';
                try {
                    const html2canvasFn = await ensureHtml2Canvas();
                    const canvas = await html2canvasFn(document.getElementById('share-card'), {
                        backgroundColor: '#0b0e14',
                        scale: 2,
                        useCORS: true
                    });
                    const link = document.createElement('a');
                    link.download = `TheEminence_${sanitizeFilename(data.name, 'Jugador')}.png`;
                    link.href = canvas.toDataURL('image/png');
                    link.click();
                } catch (err) {
                    console.error('Share card error:', err);
                } finally {
                    captureBtn.disabled = false;
                    if (btnText) btnText.textContent = 'Tarjeta Gráfica';
                }
            };

            document.getElementById('player-name').textContent = data.name;
            document.getElementById('player-tag').textContent = data.tag;

            const modalIcon = document.getElementById('player-modal-icon');
            if (modalIcon) {
                if (data.icon && data.icon.id) {
                    setAvatarImage(modalIcon, getProfileIconUrl(data.icon.id), { reveal: true });
                } else {
                    modalIcon.classList.add('hidden');
                }
            }

            document.getElementById('player-trophies').textContent = formatNumber(data.trophies);
            document.getElementById('player-highest-trophies').textContent = formatNumber(data.highestTrophies);
            document.getElementById('player-prestige-trophies').textContent = formatNumber(totalPrestigeTrophies);
            document.getElementById('player-total-prestige').textContent = formatNumber(totalPrestigeCount);
            document.getElementById('player-prestige-1').textContent = formatNumber(prestige1Count);
            document.getElementById('player-prestige-2').textContent = formatNumber(prestige2Count);
            document.getElementById('player-prestige-3').textContent = formatNumber(prestige3Count);
            document.getElementById('player-ranked').textContent = currentRanked;
            document.getElementById('player-ranked-label').textContent = currentRankedElo;
            document.getElementById('player-ranked-icon').src = rankedIcon;
            document.getElementById('player-ranked-highest').textContent = highestRanked;
            document.getElementById('player-ranked-highest-label').textContent = highestRankedElo;
            document.getElementById('player-ranked-highest-icon').src = highestRankedIcon;
            document.getElementById('player-fame').textContent = currentFame;
            document.getElementById('player-fame-label').textContent = famePoints;
            document.getElementById('player-fame-icon').src = fameIcon;
            document.getElementById('player-level').textContent = data.expLevel;
            document.getElementById('player-xp-points').textContent = formatNumber(data.expPoints);

            document.getElementById('player-total-wins').textContent = formatNumber(totalWins);
            document.getElementById('player-hours').textContent = formatNumber(hoursSpent);

            document.getElementById('player-3v3-wins').textContent = formatNumber(total3v3);
            document.getElementById('player-solo-wins').textContent = formatNumber(totalSolo);
            document.getElementById('player-duo-wins').textContent = formatNumber(totalDuo);

            document.getElementById('prog-brawlers').textContent = brawlers.length;
            document.getElementById('prog-starpowers').textContent = unlockedStarPowers;
            document.getElementById('prog-gadgets').textContent = unlockedGadgets;
            document.getElementById('prog-gears').textContent = unlockedGears;
            document.getElementById('prog-hypercharges').textContent = unlockedHypercharges;

            const brawlersList = document.getElementById('brawlers-list');
            brawlersList.textContent = '';

            const brawlerTemplate = document.getElementById('brawler-template');
            const frag = document.createDocumentFragment();

            [...brawlers].sort((a, b) => b.trophies - a.trophies).slice(0, 8).forEach((brawler) => {
                const clone = brawlerTemplate.content.cloneNode(true);
                const icon = clone.querySelector('.brawler-avatar');
                if (icon) icon.src = getBrawlerIconUrl(brawler.id);
                clone.querySelector('.brawler-name').textContent = brawler.name;
                clone.querySelector('.brawler-power').textContent = `Fuerza ${brawler.power}`;
                clone.querySelector('.brawler-trophies').textContent = formatNumber(brawler.trophies);
                clone.querySelector('.brawler-highest').textContent = formatNumber(brawler.highestTrophies);
                frag.appendChild(clone);
            });

            brawlersList.appendChild(frag);

            loading.classList.add('hidden');
            body.classList.remove('hidden');

            this.playerReportManager.prepareContext({ player: data, tag, days: 7 });
            this.setupPlayerChart(tag, requestId, data);
        } catch (err) {
            if (err.name === 'AbortError' || requestId !== this.activePlayerRequestId) return;
            loading.classList.add('hidden');
            error.classList.remove('hidden');
            document.getElementById('modal-error-message').textContent = 'No se pudo cargar el perfil del jugador.';
        }
    }
}

export function initOrbitAnimation(clanData, featuredPlayerData = null) {
    const container = document.getElementById('orbit-system-container');
    const template = document.getElementById('orbit-satellite-template');
    if (!container || !template || !clanData || !clanData.members) return;

    container.querySelectorAll('.satellite-wrapper').forEach((el) => el.remove());

    const members = clanData.members;
    const featured = APP_CONFIG.ORBIT_FEATURED_PLAYER;
    const userAcc = members.find((m) => m.tag === featured.tag) || (featuredPlayerData ? {
        tag: featuredPlayerData.tag || featured.tag,
        name: featuredPlayerData.name || featured.name,
        icon: featuredPlayerData.icon || { id: featured.iconId }
    } : {
        tag: featured.tag,
        name: featured.name,
        icon: { id: featured.iconId }
    });
    const usedTags = new Set([userAcc.tag]);

    const president = members.find((m) => m.role === 'president' && !usedTags.has(m.tag)) || members.find((m) => !usedTags.has(m.tag));
    if (president) usedTags.add(president.tag);

    const vicePresident = members.find((m) => m.role === 'vicePresident' && !usedTags.has(m.tag)) || members.find((m) => !usedTags.has(m.tag));
    if (vicePresident) usedTags.add(vicePresident.tag);

    const topPlayer = members.find((m) => !usedTags.has(m.tag)) || members[3] || members[0];

    const orbitData = [];
    if (userAcc) orbitData.push({ name: `Yo (${userAcc.name})`, icon: getProfileIconUrl(userAcc.icon?.id), isFeatured: true });
    if (president) orbitData.push({ name: `Presi (${president.name})`, icon: getProfileIconUrl(president.icon?.id), isFeatured: false });
    if (vicePresident) orbitData.push({ name: `Vice (${vicePresident.name})`, icon: getProfileIconUrl(vicePresident.icon?.id), isFeatured: false });
    if (topPlayer) orbitData.push({ name: `Top (${topPlayer.name})`, icon: getProfileIconUrl(topPlayer.icon?.id), isFeatured: false });

    const fragment = document.createDocumentFragment();
    const duration = 18;

    orbitData.forEach((app, index) => {
        const clone = template.content.cloneNode(true);
        const wrapper = clone.querySelector('.satellite-wrapper');
        if (app.isFeatured) {
            wrapper.dataset.featuredOrbit = 'true';
        }
        const sat = clone.querySelector('.satellite');
        const blob = clone.querySelector('.blob');
        const inner = clone.querySelector('.satellite-inner');
        const img = clone.querySelector('img');
        const srOnly = clone.querySelector('.sr-only');

        const delay = -(duration / orbitData.length) * index;

        wrapper.style.animationDelay = `${delay}s`;
        sat.style.animationDelay = `${delay}s`;
        blob.style.animationDelay = `${-index * 2.3}s`;
        inner.style.animationDelay = `${-index * 1.3}s`;

        img.src = app.icon;
        img.alt = '';
        if (srOnly) srOnly.textContent = app.name;

        fragment.appendChild(clone);
    });

    container.appendChild(fragment);
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        if (document.getElementById('state-loading')) {
            new ClanTrackerApp();
        }
    });
}
