class MegaScrubber extends MegaComponent {

    constructor(options) {

        super(options);

        if (!this.domNode) {
            return;
        }

        this.addClass('scrubber');
        this.attr('role', 'slider');
        this.attr('tabindex', 0);
        this.attr('aria-label', options.label);
        this.attr('aria-orientation', 'vertical');

        this.ticksEl = mCreateElement('div', {'class': 'scrubber-ticks'}, this.domNode);
        this.cardEl = mCreateElement('div', {'class': 'scrubber-card'});
        this.cardTitle = mCreateElement('span', {'class': 'scrubber-card-title'}, this.cardEl);
        this.cardCount = mCreateElement('span', {'class': 'scrubber-card-count'}, this.cardEl);
        this.periods = [];
        this.ticks = [];
        this.keyIdx = Object.create(null);
        this.activeIdx = -1;
        this.hoverIdx = -1;
        this.pinned = 0;
        this.onLeave = e => {

            if (e.type === 'blur' || !e.relatedTarget) {
                this.close();
            }
        };

        document.addEventListener('mouseout', this.onLeave);
        window.addEventListener('blur', this.onLeave);

        this.bindEvents();
    }

    set entries(entries) {

        const cap = Math.max(1, Math.floor((this.domNode.clientHeight - 24) / 8));
        const months = Object.create(null);

        for (let i = 0; i < entries.length; i++) {
            months[this.unitOf(entries[i].ts, 'm')] = 1;
        }

        const grain = entries.length <= cap ? 'd' : Object.keys(months).length <= cap ? 'm' : 'y';

        this.periods = [];
        this.keyIdx = Object.create(null);

        for (let i = 0; i < entries.length; i++) {

            const prev = this.periods[this.periods.length - 1];
            const unit = this.unitOf(entries[i].ts, grain);

            if (!prev || prev.unit !== unit) {

                this.periods.push({
                    key: entries[i].key,
                    ts: entries[i].ts,
                    unit,
                    c: entries[i].c,
                    label: time2date(entries[i].ts, {d: 2, m: 3, y: 14}[grain]),
                    boundary: grain !== 'y' && (!prev || this.unitOf(prev.ts, grain === 'd' ? 'm' : 'y') !==
                        this.unitOf(entries[i].ts, grain === 'd' ? 'm' : 'y'))
                });
            }
            else {
                prev.c += entries[i].c;
            }

            this.keyIdx[entries[i].key] = this.periods.length - 1;
        }

        this.hoverIdx = Math.min(this.hoverIdx, this.periods.length - 1);
        this.render(grain);
    }

    set active(key) {

        const idx = this.keyIdx[key] || 0;

        if (Date.now() - this.pinned > 250 && idx !== this.activeIdx) {

            this.activeIdx = idx;
            this.paint();
        }
    }

    unitOf(ts, grain) {

        const date = new Date(ts * 1000);

        return grain === 'd' ? ts : grain === 'm' ? date.getFullYear() * 12 + date.getMonth() : date.getFullYear();
    }

    render(grain) {

        const count = this.periods.length;
        const step = count ? Math.min(16, (this.domNode.clientHeight - 24) / count) : 0;
        const thin = step > 0 && step < 5 ? Math.ceil(5 / step) : 1;
        let labels = grain === 'm';
        let last = -Infinity;

        for (let i = 0; i < count && labels; i++) {

            if (this.periods[i].boundary) {

                labels = (i - last) * step >= 14;
                last = i;
            }
        }

        if (this.grain === grain) {
            this.ticksEl.textContent = '';
        }
        else {

            const ticksEl = mCreateElement('div', {'class': 'scrubber-ticks'});

            this.ticksEl.replaceWith(ticksEl);
            this.ticksEl = ticksEl;
        }

        this.ticks = [];

        for (let i = 0; i < count; i++) {

            const {boundary, ts} = this.periods[i];
            const tick = mCreateElement('span', {'class': 'scrubber-tick'}, this.ticksEl);

            tick.classList.toggle('boundary', boundary);
            tick.classList.toggle('thinned', !boundary && i % thin > 0);
            mCreateElement('i', {'class': 'scrubber-line'}, tick);

            if (labels && boundary) {
                mCreateElement('span', {'class': 'scrubber-year'}, tick).textContent = time2date(ts, 14);
            }

            this.ticks.push(tick);
        }

        this.grain = grain;
        this.attr('aria-valuemax', Math.max(0, count - 1));
        this.paint();
    }

    paint() {

        for (let i = 0; i < this.ticks.length; i++) {

            const near = Math.abs(i - this.hoverIdx);

            this.ticks[i].classList.toggle('active', i === this.activeIdx);
            this.ticks[i].classList.remove('near-0', 'near-1', 'near-2', 'near-3');

            if (this.hoverIdx >= 0 && near < 4) {
                this.ticks[i].classList.add(`near-${near}`);
            }
        }

        const period = this.periods[this.hoverIdx >= 0 ? this.hoverIdx : this.activeIdx];

        if (period) {

            this.attr('aria-valuenow', this.hoverIdx >= 0 ? this.hoverIdx : this.activeIdx);
            this.attr('aria-valuetext', `${period.label}, ${mega.icu.format(l.items_count, period.c)}`);
        }

        this.cardEl.classList.toggle('visible', this.hoverIdx >= 0);

        if (this.hoverIdx >= 0) {

            const tick = this.ticks[this.hoverIdx];
            const {label, c} = this.periods[this.hoverIdx];

            this.cardTitle.textContent = label;
            this.cardCount.textContent = mega.icu.format(l.items_count, c);
            tick.appendChild(this.cardEl);

            const rail = this.domNode.getBoundingClientRect();
            const {top, bottom} = tick.getBoundingClientRect();
            const overhang = (this.cardEl.offsetHeight - bottom + top) / 2;

            this.cardEl.classList.toggle('below', top - overhang < rail.top + 4);
            this.cardEl.classList.toggle('above', bottom + overhang > rail.bottom - 4);
        }
    }

    close() {

        if (this.hoverIdx >= 0 || this.hasClass('open')) {

            this.removeClass('open');
            this.hoverIdx = -1;
            this.paint();
        }
    }

    jump(idx) {

        const period = this.periods[idx];

        if (period) {

            this.pinned = Date.now();
            this.activeIdx = idx;
            this.trigger('change', period.key);
            this.paint();
        }
    }

    indexAt(clientY) {

        const {top, height} = this.ticks[0].getBoundingClientRect();

        return Math.max(0, Math.min(this.ticks.length - 1, Math.floor((clientY - top) / height)));
    }

    bindEvents() {

        const _preview = idx => {

            if (idx !== this.hoverIdx) {

                this.hoverIdx = idx;
                this.paint();
            }
        };

        this.domNode.addEventListener('pointermove', e => {

            if (!this.ticks.length) {
                return;
            }

            const idx = this.indexAt(e.clientY);

            if (this.dragging && idx !== this.hoverIdx) {
                this.jump(idx);
            }

            _preview(idx);
        });

        this.domNode.addEventListener('pointerdown', e => {

            if (!this.ticks.length || e.button !== 0) {
                return;
            }

            e.preventDefault();
            this.dragging = true;
            this.pointerFocus = true;
            this.domNode.focus({preventScroll: true});
            this.domNode.setPointerCapture(e.pointerId);

            const idx = this.indexAt(e.clientY);

            this.jump(idx);
            _preview(idx);
        });

        const _release = e => {

            const {left, right, top, bottom} = this.domNode.getBoundingClientRect();

            this.dragging = false;

            if (e.pointerType !== 'mouse' ||
                e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) {

                this.close();
            }
        };

        this.domNode.addEventListener('pointerup', _release);
        this.domNode.addEventListener('pointercancel', _release);
        this.domNode.addEventListener('pointerenter', () => {

            this.addClass('open');
            this.paint();
        });

        this.domNode.addEventListener('pointerleave', () => {
            if (!this.dragging) {
                this.close();
            }
        });

        this.domNode.addEventListener('keydown', e => {

            const last = this.periods.length - 1;
            const cur = this.hoverIdx >= 0 ? this.hoverIdx : Math.max(0, this.activeIdx);
            const next = {
                ArrowUp: cur - 1,
                ArrowDown: cur + 1,
                PageUp: cur - 5,
                PageDown: cur + 5,
                Home: 0,
                End: last
            }[e.key];

            if (next !== undefined) {
                _preview(Math.max(0, Math.min(last, next)));
            }
            else if (e.key === 'Enter' || e.key === ' ') {
                this.jump(cur);
            }
            else if (e.key === 'Escape' && this.hoverIdx >= 0) {
                _preview(-1);
            }
            else {
                return;
            }

            e.preventDefault();
            e.stopPropagation();
        });

        this.domNode.addEventListener('focus', () => this.toggleClass('focused', !this.pointerFocus));
        this.domNode.addEventListener('blur', () => {

            this.removeClass('focused');

            if (document.activeElement !== this.domNode) {
                this.pointerFocus = false;
            }

            if (!this.dragging && !this.hasClass('open')) {
                _preview(-1);
            }
        });
    }

    destroy() {

        document.removeEventListener('mouseout', this.onLeave);
        window.removeEventListener('blur', this.onLeave);
        super.destroy();
    }
}
