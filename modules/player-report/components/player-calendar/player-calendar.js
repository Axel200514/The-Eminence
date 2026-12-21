import {
    MONTH_NAMES,
    MONTH_SHORT_NAMES,
    formatSignedNumber,
    getLocalDateString
} from '../../../shared/utils/formatters.js?v=2.2.0';
import {
    getGainClass,
    getThuWeekStart
} from '../../models/player-report.model.js?v=2.5.2';

export class PlayerCalendar {
    constructor({ prefix = 'pd', onSelectMonth, onSelectWeek, onBeforeOpen, getState }) {
        this.prefix = prefix;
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

    el(suffix) {
        return document.getElementById(`${this.prefix}-${suffix}`);
    }

    bindEvents() {
        const calPrev = this.el('cal-prev');
        const calNext = this.el('cal-next');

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
        const popover = this.el('calendar-popover');
        return Boolean(popover && !popover.classList.contains('hidden'));
    }

    containsTarget(target) {
        const popover = this.el('calendar-popover');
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
        const popover = this.el('calendar-popover');
        if (!popover) return;
        const state = this.getState();
        this.ensureAnchor(state);
        popover.classList.remove('hidden');
        this.render(state);
        if (this.onBeforeOpen) this.onBeforeOpen();
    }

    close() {
        const popover = this.el('calendar-popover');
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
        const titleEl = this.el('cal-title');
        const noteEl = this.el('cal-lock-note');
        const weekdaysEl = this.el('cal-weekdays');
        const gridEl = this.el('cal-grid');
        if (!gridEl) return;

        gridEl.textContent = '';

        if (state.period === 'month') {
            this.renderMonths({ state, titleEl, noteEl, weekdaysEl, gridEl });
        } else if (state.period === 'week') {
            this.renderWeeks({ state, titleEl, noteEl, weekdaysEl, gridEl });
        }
    }

    renderMonths({ state, titleEl, noteEl, weekdaysEl, gridEl }) {
        this.ensureAnchor(state);
        if (titleEl) titleEl.textContent = String(this.calendarYear);
        if (noteEl) noteEl.textContent = 'Vista por día bloqueada · Elige un mes completo';
        if (weekdaysEl) weekdaysEl.classList.add('hidden');
        gridEl.className = 'pd-cal-grid is-months';

        const template = document.getElementById('pd-cal-month-template');
        if (!template) return;

        const frag = document.createDocumentFragment();
        MONTH_SHORT_NAMES.forEach((shortName, idx) => {
            const monthKey = `${this.calendarYear}-${String(idx + 1).padStart(2, '0')}`;
            const info = state.availableMonths.get(monthKey);
            const clone = template.content.cloneNode(true);
            const btn = clone.querySelector('.pd-cal-month-btn');
            const nameEl = clone.querySelector('.pd-cal-month-name');
            const metaEl = clone.querySelector('.pd-cal-month-meta');

            nameEl.textContent = shortName;

            if (info) {
                if (info.hasDelta === false) {
                    const count = info.entries?.length || 0;
                    metaEl.textContent = count === 1 ? '1 día' : `${count} días`;
                } else {
                    metaEl.textContent = formatSignedNumber(info.delta);
                    metaEl.classList.add(getGainClass(info.delta));
                }
                if (monthKey === state.selectedMonthKey) {
                    btn.classList.add('active');
                }
                btn.onclick = (e) => {
                    e.stopPropagation();
                    this.close();
                    this.onSelectMonth(monthKey);
                };
            } else {
                btn.disabled = true;
                btn.classList.add('is-locked');
                metaEl.textContent = 'Sin datos';
            }

            frag.appendChild(clone);
        });

        gridEl.appendChild(frag);
    }

    renderWeeks({ state, titleEl, noteEl, weekdaysEl, gridEl }) {
        this.ensureAnchor(state);
        const year = this.calendarMonthDate.getFullYear();
        const month = this.calendarMonthDate.getMonth();
        if (titleEl) titleEl.textContent = `${MONTH_NAMES[month]} ${year}`;
        if (noteEl) noteEl.textContent = 'Vista por día bloqueada · Elige una semana completa (Jue-Mié)';
        if (weekdaysEl) weekdaysEl.classList.remove('hidden');
        gridEl.className = 'pd-cal-grid is-weeks';

        const template = document.getElementById('pd-cal-week-template');
        if (!template) return;

        const firstOfMonth = new Date(year, month, 1);
        const lastOfMonth = new Date(year, month + 1, 0);
        let cursor = getThuWeekStart(firstOfMonth);
        const frag = document.createDocumentFragment();

        while (cursor <= lastOfMonth) {
            const weekStart = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
            const weekKey = getLocalDateString(weekStart);
            const info = state.availableWeeks.get(weekKey);
            const clone = template.content.cloneNode(true);
            const rowBtn = clone.querySelector('.pd-cal-week-row');
            const daySpans = clone.querySelectorAll('.pd-cal-day');
            const gainEl = clone.querySelector('.pd-cal-week-gain');

            daySpans.forEach((daySpan, offset) => {
                const dayDate = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + offset);
                const dayKey = getLocalDateString(dayDate);
                daySpan.className = 'pd-cal-day';
                if (dayDate.getMonth() !== month) daySpan.classList.add('is-outside');
                if (state.daySet.has(dayKey)) daySpan.classList.add('has-data');
                daySpan.textContent = String(dayDate.getDate());
            });

            if (info) {
                if (info.hasDelta === false) {
                    const count = info.entries?.length || 0;
                    gainEl.textContent = `${count}d`;
                } else {
                    gainEl.textContent = formatSignedNumber(info.delta);
                    gainEl.classList.add(getGainClass(info.delta));
                }
                if (weekKey === state.selectedWeekKey) {
                    rowBtn.classList.add('active');
                }
                rowBtn.onclick = (e) => {
                    e.stopPropagation();
                    this.calendarMonthDate = new Date(year, month, 1);
                    this.close();
                    this.onSelectWeek(weekKey);
                };
            } else {
                rowBtn.disabled = true;
                rowBtn.classList.add('is-locked');
                gainEl.textContent = 'Sin datos';
            }

            frag.appendChild(clone);
            cursor = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 7);
        }

        gridEl.appendChild(frag);
    }
}
