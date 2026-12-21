import { HistoryService } from '../../core/services/history.service.js?v=2.3.0';
import { normalizeTag } from '../../shared/utils/formatters.js?v=2.2.0';
import { indexDailyEntries, normalizeHistoryToDays } from '../models/player-report.model.js?v=2.5.2';

export class PlayerReportService {
    constructor() {
        this.entityType = 'player';
        this.currentTag = '';
        this.allDailyEntries = [];
        this.fallbackDailyEntries = [];
        this.daySet = new Set();
        this.availableWeeks = new Map();
        this.availableMonths = new Map();
        this.hasFullHistory = false;
        this.isLoadingFullHistory = false;
        this.abortController = null;
    }

    getActiveEntries() {
        return this.hasFullHistory ? this.allDailyEntries : this.fallbackDailyEntries;
    }

    abortPending() {
        if (this.abortController) {
            this.abortController.abort();
            this.abortController = null;
        }
        this.isLoadingFullHistory = false;
    }

    reset() {
        this.entityType = 'player';
        this.currentTag = '';
        this.allDailyEntries = [];
        this.fallbackDailyEntries = [];
        this.daySet = new Set();
        this.availableWeeks = new Map();
        this.availableMonths = new Map();
        this.hasFullHistory = false;
        this.abortPending();
    }

    reindex(entries, { isFull = false } = {}) {
        const list = Array.isArray(entries) ? entries : [];
        if (isFull) {
            this.allDailyEntries = list;
            this.hasFullHistory = true;
        } else {
            this.fallbackDailyEntries = list;
        }

        const indexed = indexDailyEntries(this.getActiveEntries());
        this.daySet = indexed.daySet;
        this.availableWeeks = indexed.availableWeeks;
        this.availableMonths = indexed.availableMonths;
    }

    setHistory(tag, history, { isFull = false, entityType = 'player' } = {}) {
        const normalizedTag = normalizeTag(tag);
        const nextType = entityType === 'clan' ? 'clan' : 'player';
        const tagChanged = normalizedTag !== this.currentTag || nextType !== this.entityType;
        if (tagChanged) {
            this.reset();
            this.entityType = nextType;
            this.currentTag = normalizedTag;
        }

        const normalizedDays = normalizeHistoryToDays(history);
        this.reindex(normalizedDays, { isFull });
        return tagChanged;
    }

    async loadFullHistory() {
        if (this.hasFullHistory || this.isLoadingFullHistory || !this.currentTag) return false;
        this.isLoadingFullHistory = true;

        if (this.abortController) {
            this.abortController.abort();
        }
        const requestTag = this.currentTag;
        const requestType = this.entityType;
        const controller = new AbortController();
        this.abortController = controller;

        try {
            const fullRaw = await HistoryService.getHistory(requestType, requestTag, 9999, { signal: controller.signal });
            if (this.abortController !== controller || this.currentTag !== requestTag || this.entityType !== requestType) return false;
            const normalized = normalizeHistoryToDays(fullRaw);
            this.reindex(normalized, { isFull: true });
            return true;
        } catch (e) {
            if (e.name !== 'AbortError') {
                console.error(`Error loading full ${requestType} history:`, e);
            }
            return false;
        } finally {
            if (this.abortController === controller) {
                this.abortController = null;
                this.isLoadingFullHistory = false;
            }
        }
    }
}
