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
        this.expanded = -1;
        this.expandId = `scrubber.expand.${makeid(8)}`;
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

        // A rebuild mid-split carries on from where the ticks are
        if (entries !== this.list && this.ticks.some(t => t.getAnimations().length)) {

            this.list = entries;
            this.regroup(this.expanded);
            return;
        }

        const cap = Math.max(1, Math.floor((this.domNode.clientHeight - 24) / 8));
        const months = Object.create(null);

        for (let i = 0; i < entries.length; i++) {
            months[this.unitOf(entries[i].ts, 'm')] = 1;
        }

        const grain = entries.length <= cap ? 'd' : Object.keys(months).length <= cap ? 'm' : 'y';
        const finer = {y: 'm', m: 'd'}[grain];

        this.list = entries;
        this.periods = [];
        this.keyIdx = Object.create(null);

        for (let i = 0; i < entries.length; i++) {

            const prev = this.periods[this.periods.length - 1];
            const sub = !!finer && this.unitOf(entries[i].ts, grain) === this.expanded;
            const g = sub ? finer : grain;
            const unit = this.unitOf(entries[i].ts, g);

            if (!prev || prev.unit !== unit) {

                this.periods.push({
                    key: entries[i].key,
                    ts: entries[i].ts,
                    unit,
                    sub,
                    c: entries[i].c,
                    label: time2date(entries[i].ts, {d: 2, m: 3, y: 14}[g]),
                    boundary: !sub && grain !== 'y' && (!prev || this.unitOf(prev.ts, grain === 'd' ? 'm' : 'y') !==
                        this.unitOf(entries[i].ts, grain === 'd' ? 'm' : 'y'))
                });
            }
            else {
                prev.c += entries[i].c;
            }

            this.keyIdx[entries[i].key] = this.periods.length - 1;
        }

        this.hoverIdx = Math.min(this.hoverIdx, this.periods.length - 1);
        this.activeIdx = this.activeKey === undefined ? -1 : this.keyIdx[this.activeKey] || 0;
        this.render(grain);
    }

    set active(key) {

        const idx = this.keyIdx[key] || 0;

        if (Date.now() - this.pinned > 250) {

            this.activeKey = key;

            if (idx !== this.activeIdx) {

                this.activeIdx = idx;
                this.paint();
            }
        }
    }

    unitOf(ts, grain) {

        const date = new Date(ts * 1000);

        return grain === 'd' ? ts : grain === 'm' ? date.getFullYear() * 12 + date.getMonth() : date.getFullYear();
    }

    render(grain) {

        const count = this.periods.length;
        const subs = this.periods.filter(p => p.sub).length;
        const room = this.domNode.clientHeight - 24;
        const fine = Math.min(16, room / 2 / subs);
        const step = count ? Math.min(16, (room - subs * fine) / (count - subs)) : 0;
        const first = this.periods.findIndex(p => p.sub);
        const even = count ? Math.min(16, room / (count - Math.max(0, subs - 1))) : 0;
        const thin = even > 0 && even < 5 ? Math.ceil(5 / even) : 1;

        // Folded order, so a split leaves the labels and thinning as they were
        const fold = i => i - Math.max(0, Math.min(i - first, subs - 1));
        let labels = grain === 'm';
        let last = -Infinity;

        for (let i = 0; i < count && labels; i++) {

            if (this.periods[i].boundary) {

                labels = (fold(i) - last) * even >= 14;
                last = fold(i);
            }
        }

        let keep = this.tickOf;

        if (this.grain !== grain) {

            const ticksEl = mCreateElement('div', {'class': 'scrubber-ticks'});

            this.ticksEl.replaceWith(ticksEl);
            this.ticksEl = ticksEl;
            keep = new Map();
        }

        const pitch = this.unfold(subs, fine, step);

        this.ticks = [];
        this.tickOf = new Map();

        for (let i = 0; i < count; i++) {

            const {boundary, sub, unit} = this.periods[i];
            const tick = this.tickAt(i, keep.get(unit), grain === 'y' ? sub : labels);
            const every = thin * Math.max(1, Math.ceil(5 / (pitch ? pitch[i] : even) / thin));

            keep.delete(unit);
            tick.style.flex = pitch ? `0 0 ${pitch[i]}px` : '';
            tick.classList.toggle('boundary', boundary);
            tick.classList.toggle('sub', sub);
            tick.classList.toggle('thinned', !boundary && !sub && fold(i) % every > 0);
            this.ticks.push(tick);
            this.tickOf.set(unit, tick);
        }

        for (const tick of keep.values()) {
            tick.remove();
        }

        this.grain = grain;
        this.attr('aria-valuemax', Math.max(0, count - 1));

        if (this.hoverIdx >= 0 && this.hasClass('open')) {
            this.hoverIdx = this.indexAt(this.pointerY);
        }

        this.paint();
    }

    tickAt(i, tick, labels) {

        const {ts} = this.periods[i];

        if (!tick) {

            tick = mCreateElement('span', {'class': 'scrubber-tick'});
            mCreateElement('i', {'class': 'scrubber-line'}, tick);
            this.ticksEl.insertBefore(tick, i ? this.ticks[i - 1].nextSibling : this.ticksEl.firstChild);
        }

        const label = tick.querySelector('.scrubber-year');

        if (labels && (!i || this.unitOf(this.periods[i - 1].ts, 'y') !== this.unitOf(ts, 'y'))) {
            (label || mCreateElement('span', {'class': 'scrubber-year'}, tick)).textContent = time2date(ts, 14);
        }
        else if (label) {
            label.remove();
        }

        return tick;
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

            delay.cancel(this.expandId);
            this.removeClass('open');
            this.hoverIdx = -1;

            if (this.expanded >= 0) {
                this.regroup(-1);
            }
            else {
                this.paint();
            }
        }
    }

    unfold(subs, fine, step) {

        if (!subs) {
            this.ticksEl.style.cssText = '';
            return null;
        }

        const h = this.domNode.clientHeight;
        const first = this.periods.findIndex(p => p.sub);
        const after = this.periods.length - subs - first;
        const min = Math.min(step, (h - 24) / (first + after + 1)) / 2;
        const q = Math.max(Math.min(8, fine), Math.min(fine, (h - 12 - this.anchor - after * min) / subs));
        const y = Math.max(12 + first * min, Math.min(this.anchor, h - 12 - subs * q - after * min));
        const above = first && Math.max(min, Math.min(16, (y - 12) / first));
        const below = after && Math.min(16, (h - 12 - y - subs * q) / after);

        this.ticksEl.style.cssText = `justify-content: flex-start; padding-top: ${y - first * above}px`;

        return this.periods.map((p, i) => p.sub ? q : i < first ? above : below);
    }

    regroup(unit) {

        const rail = this.domNode.getBoundingClientRect().top;
        const timing = {duration: 400, easing: 'cubic-bezier(0.4, 0, 0.2, 1)'};
        const kept = new Map();
        const from = Object.create(null);
        const to = Object.create(null);
        const old = [];

        for (let i = 0; i < this.ticks.length; i++) {

            const {top, bottom} = this.ticks[i].getBoundingClientRect();
            const key = this.unitOf(this.periods[i].ts, this.grain);

            kept.set(this.ticks[i], +getComputedStyle(this.ticks[i]).opacity);
            from[key] = [from[key] ? from[key][0] : top - rail, bottom - rail];
            old.push([this.ticks[i], key, top - rail, bottom - rail]);
        }

        if (unit !== this.expanded) {
            this.anchor = from[unit] ? from[unit][0] : 0;
        }

        this.expanded = unit;
        this.entries = this.list;

        for (let i = 0; i < this.ticks.length; i++) {

            const tick = this.ticks[i];
            const top = tick.offsetTop;
            const bottom = top + tick.offsetHeight;
            const key = this.unitOf(this.periods[i].ts, this.grain);
            const [a, b] = from[key] || [top, bottom];

            to[key] = [to[key] ? to[key][0] : top, bottom];
            tick.animate([
                {transform: `translateY(${(a + b - top - bottom) / 2}px)`, opacity: kept.get(tick) || 0},
                {transform: 'none', opacity: 1}
            ], timing);
        }

        for (const [tick, key, top, bottom] of old) {

            if (!tick.isConnected && to[key]) {

                const [a, b] = to[key];

                tick.style.cssText = `position: absolute; top: ${top}px; right: 0; left: 0; height: ${bottom - top}px`;
                this.ticksEl.appendChild(tick);

                if (tick.contains(this.cardEl)) {
                    this.cardEl.classList.add('visible');
                }

                tick.animate([
                    {transform: 'none', opacity: kept.get(tick)},
                    {transform: `translateY(${(a + b - top - bottom) / 2}px)`, opacity: 0}
                ], {...timing, fill: 'forwards'}).onfinish = () => tick.remove();
            }
        }
    }

    jump(idx) {

        const period = this.periods[idx];

        if (period) {

            this.pinned = Date.now();
            this.activeIdx = idx;
            this.activeKey = period.key;
            this.trigger('change', period.key);
            this.paint();
        }
    }

    indexAt(clientY) {

        let lo = 0;
        let hi = this.ticks.length - 1;

        // Layout positions, so the split animation doesn't move hit targets
        while (lo < hi) {

            const mid = lo + hi + 1 >> 1;
            const {top} = this.ticks[mid].getBoundingClientRect();

            if (top - new DOMMatrix(getComputedStyle(this.ticks[mid]).transform).m42 > clientY) {
                hi = mid - 1;
            }
            else {
                lo = mid;
            }
        }

        return lo;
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

            this.pointerY = e.clientY;

            if (this.dragging && idx !== this.hoverIdx) {
                this.jump(idx);
            }

            if (idx !== this.hoverIdx) {

                delay(this.expandId, () => {

                    const {sub, unit} = this.periods[this.hoverIdx] || {};

                    if (sub === false && this.grain !== 'd') {
                        this.regroup(unit);
                    }
                }, 1000);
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

            delay.cancel(this.expandId);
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

        delay.cancel(this.expandId);
        document.removeEventListener('mouseout', this.onLeave);
        window.removeEventListener('blur', this.onLeave);
        super.destroy();
    }
}
