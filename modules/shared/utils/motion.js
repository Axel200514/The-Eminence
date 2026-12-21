const countUpFrames = new WeakMap();
const modalCloseTimers = new WeakMap();

export function prefersReducedMotion() {
    return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function animateCountUp(el, target, { duration = 650, format = (v) => String(Math.round(v)), startValue = 0 } = {}) {
    if (!el) return;
    const prevRaf = countUpFrames.get(el);
    if (prevRaf) {
        cancelAnimationFrame(prevRaf);
        countUpFrames.delete(el);
    }

    const numericTarget = Number(target);
    if (!Number.isFinite(numericTarget) || prefersReducedMotion() || duration <= 0 || numericTarget === startValue) {
        el.textContent = format(Number.isFinite(numericTarget) ? numericTarget : 0);
        return;
    }

    const startTime = performance.now();
    const delta = numericTarget - startValue;

    const tick = (now) => {
        const progress = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        const current = progress === 1 ? numericTarget : Math.round(startValue + delta * eased);
        el.textContent = format(current);

        if (progress < 1) {
            const rafId = requestAnimationFrame(tick);
            countUpFrames.set(el, rafId);
        } else {
            countUpFrames.delete(el);
        }
    };

    el.textContent = format(startValue);
    const rafId = requestAnimationFrame(tick);
    countUpFrames.set(el, rafId);
}

export function syncModalScrollLock() {
    if (typeof document === 'undefined') return;
    const hasOpenModal = Boolean(document.querySelector('.modal-overlay:not(.hidden)'));
    document.documentElement.classList.toggle('modal-open', hasOpenModal);
    document.body.classList.toggle('modal-open', hasOpenModal);
}

export function openModalWithMotion(modal) {
    if (!modal) return;
    const pendingTimer = modalCloseTimers.get(modal);
    if (pendingTimer) {
        clearTimeout(pendingTimer);
        modalCloseTimers.delete(modal);
    }
    modal.classList.remove('modal-closing');
    modal.classList.remove('hidden');
    syncModalScrollLock();
}

export function closeModalWithMotion(modal, onHidden = null, duration = 180) {
    if (!modal || modal.classList.contains('hidden')) return;
    const pendingTimer = modalCloseTimers.get(modal);
    if (pendingTimer) {
        clearTimeout(pendingTimer);
        modalCloseTimers.delete(modal);
    }

    if (prefersReducedMotion()) {
        modal.classList.remove('modal-closing');
        modal.classList.add('hidden');
        if (typeof onHidden === 'function') onHidden();
        syncModalScrollLock();
        return;
    }

    modal.classList.add('modal-closing');
    const timer = setTimeout(() => {
        modalCloseTimers.delete(modal);
        modal.classList.remove('modal-closing');
        modal.classList.add('hidden');
        if (typeof onHidden === 'function') onHidden();
        syncModalScrollLock();
    }, duration);
    modalCloseTimers.set(modal, timer);
}
