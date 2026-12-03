import {
    MONTH_NAMES,
    MONTH_SHORT_NAMES,
    formatSignedNumber,
    getLocalDateString
} from '../../../shared/utils/formatters.js?v=2.2.0';
import {
    getGainClass,
    getThuWeekStart
} from '../../models/player-report.model.js?v=2.2.0';

export class PlayerCalendar {
    constructor({ onSelectMonth, onSelectWeek, onBeforeOpen, getState }) {
        this.onSelectMonth = onSelectMonth;
        this.onSelectWeek = onSelectWeek;
        this.onBeforeOpen = onBeforeOpen;
        this.getState = getState;
        this.calendarYear = null;
        this.calendarMonthDate = null;
        this.monthAnchoredToData = false;
        this.weekAnchoredToData = false;
        this.bindEvents();
    }

    bindEvents() {
        const calPrev = document.getElementById('pd-cal-prev');
        const calNext = document.getElementById('pd-cal-next');

        if (calPrev) {
            calPrev.onclick = (e) => {
                e.stopPropagation();
                this.navigate(-1);
            };
        }

        if (calNext) {
            calNext.onclick = (e) => {
                e.stopPropagation();
                this.navigate(1);
            };
        }
    }

    isOpen() {
        const popover = document.getElementById('pd-calendar-popover');
        return Boolean(popover && !popover.classList.contains('hidden'));
    }

    containsTarget(target) {
        const popover = document.getElementById('pd-calendar-popover');
        return Boolean(popover && popover.contains(target));
    }

    reset() {
        this.calendarYear = null;
        this.calendarMonthDate = null;
        this.monthAnchoredToData = false;
        this.weekAnchoredToData = false;
        this.close();
    }

    ensureAnchor(state) {
        if (state.period === 'month') {
            if (!this.calendarYear || (!this.monthAnchoredToData && state.selectedMonthKey)) {
                const parsedYear = Number.parseInt((state.selectedMonthKey || '').split('-')[0], 10);
                this.calendarYear = parsedYear || new Date().getFullYear();
                this.monthAnchoredToData = Boolean(parsedYear);
            }
        } else if (state.period === 'week') {
            const weekObj = state.availableWeeks.get(state.selectedWeekKey);
            if (!this.calendarMonthDate || (!this.weekAnchoredToData && weekObj?.weekStart)) {
                const refDate = weekObj?.weekStart || new Date();
                this.calendarMonthDate = new Date(refDate.getFullYear(), refDate.getMonth(), 1);
                this.weekAnchoredToData = Boolean(weekObj?.weekStart);
            }
        }
    }

    open() {
        const popover = document.getElementById('pd-calendar-popover');
        if (!popover) return;
        const state = this.getState();
        this.ensureAnchor(state);
        popover.classList.remove('hidden');
        this.render(state);
        if (this.onBeforeOpen) this.onBeforeOpen();
    }

    close() {
        const popover = document.getElementById('pd-calendar-popover');
        if (popover) popover.classList.add('hidden');
    }

    toggle() {
        const state = this.getState();
        if (state.period === 'all') return;
        if (this.isOpen()) {
            this.close();
            return;
        }
        this.open();
    }

    navigate(step) {
        const state = this.getState();
        this.ensureAnchor(state);
        if (state.period === 'month') {
            this.calendarYear += step;
            this.monthAnchoredToData = true;
        } else if (state.period === 'week') {
            this.calendarMonthDate = new Date(
                this.calendarMonthDate.getFullYear(),
                this.calendarMonthDate.getMonth() + step,
                1
            );
            this.weekAnchoredToData = true;
        }
        this.render(state);
    }

    render(state = this.getState()) {
        const titleEl = document.getElementById('pd-cal-title');
        const noteEl = document.getElementById('pd-cal-lock-note');
        const weekdaysEl = document.getElementById('pd-cal-weekdays');
        const gridEl = document.getElementById('pd-cal-grid');
        if (!gridEl) return;

        gridEl.textContent = '';

        if (state.period === 'month') {
            this.renderMonths({ state, titleEl, noteEl, weekdaysEl, gridEl });
        } else if (state.period === 'week') {
            this.renderWeeks({ state, titleEl, noteEl, weekdaysEl, gridEl });
        }
    }

    renderMonths() {}
    renderWeeks() {}
}
