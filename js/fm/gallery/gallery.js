class GalleryNodeBlock {
    constructor(node, mode = 'a') {
        this.node = node;
        this.el = document.createElement('a');

        this.el.className = `data-block-view
            ${mega.sensitives.isSensitive(node) ? ' is-sensitive' : ''}`;
        this.el.id = node.h;

        if (mode === 'a') {
            const checkmark = document.createElement('i');
            checkmark.className = 'sprite-fm-mono icon-check selected';
            this.el.appendChild(checkmark);
        }

        this.spanEl = document.createElement('span');
        this.spanEl.className = 'data-block-bg';
        this.el.appendChild(this.spanEl);

        this.el.nodeBlock = this;
        this.isRendered = false;

        this.isVideo = M.isGalleryVideo(this.node);
    }

    setThumb(dataUrl) {
        this.spanEl.classList.add('thumb');
        this.thumb.src = dataUrl;

        mega.gallery.unsetShimmering(this.el);

        if (this.thumb) {
            this.thumb.classList.remove('w-full');
        }

        this.el.setAttribute('title', this.node && this.node.name || '');
    }

    get isFav() {
        return !!this._fav;
    }

    /**
     * @param {Boolean} status True if the node is a favourite
     * @returns {void}
     */
    set isFav(status) {
        if (status === !!this._fav) {
            return;
        }

        let spanFav = this.spanEl.querySelector('.data-block-fav-icon');

        if (status) {
            spanFav = document.createElement('span');
            spanFav.className = 'data-block-fav-icon sprite-fm-mono icon-favourite-filled';
            this.spanEl.appendChild(spanFav);
        }
        else if (spanFav) {
            this.spanEl.removeChild(spanFav);
        }

        this._fav = status;
    }

    fill(mode) {
        const spanMedia = document.createElement('span');
        this.spanEl.appendChild(spanMedia);
        spanMedia.className = 'item-type-icon-90';
        this.thumb = document.createElement('img');
        spanMedia.appendChild(this.thumb);

        if (this.isVideo) {
            spanMedia.classList.add('icon-video-90');
            this.spanEl.classList.add('video');

            const div = document.createElement('div');
            div.className = 'video-thumb-details';
            this.spanEl.appendChild(div);

            const playIcon = document.createElement('i');
            playIcon.className = 'sprite-fm-mono icon-play-small-regular-outline';
            div.appendChild(playIcon);

            const spanTime = document.createElement('span');
            spanTime.textContent = secondsToTimeShort(MediaAttribute(this.node).data.playtime);
            div.appendChild(spanTime);
        }
        else {
            spanMedia.classList.add('icon-image-90');
        }

        this.isFav = !!this.node.fav;

        if (mode === 'm') {
            const ts = mega.gallery.sortmode.n === 'mtime' ? this.node.mtime || this.node.ts :
                Math.floor(M.getNodeMediaTs(this.node) / 1000);

            this.el.dataset.date = GalleryNodeBlock.getTimeString(ts, 15);
        }
        else if (mode === 'a') {
            mCreateElement('button', {
                'class': 'mega-component context-btn open-context-menu text-icon nav-elem icon-only simpletip',
                'data-simpletip': l.more_actions
            }, [
                mCreateElement('i', {'class': 'sprite-fm-mono icon-more-vertical-thin-outline left-icon icon-size-20'})
            ], this.el);
        }

        this.isRendered = true;
    }
}

GalleryNodeBlock.dateKeyCache = Object.create(null);
GalleryNodeBlock.maxGroupChunkSize = 120; // Max number of nodes per chunk

// [min, max] cell width per zoom level, most zoomed in first
GalleryNodeBlock.cellSizes = [[290, 400], [225, 290], [185, 225], [140, 185]];
GalleryNodeBlock.thumbCacheSize = 500; // Number of images per cache at any given point
GalleryNodeBlock.allowsTransparent = { WEBP: 1, PNG: 1, GIF: 1 }; // Ideally, sync it with js/mega.js

GalleryNodeBlock.getColumns = (zoom, width) => {
    'use strict';

    const chunk = GalleryNodeBlock.maxGroupChunkSize;
    let columns = 0;

    for (const [min, max] of GalleryNodeBlock.cellSizes.slice(0, zoom)) {

        const prev = columns;
        const off = c => Math.max(min - width / c, width / c - max, 0);

        for (let i = prev + 1; i <= chunk; i++) {

            if (chunk % i === 0 && (columns === prev || off(i) < off(columns))) {
                columns = i;
            }
        }
    }

    return columns;
};

GalleryNodeBlock.revokeThumb = (h) => {
    'use strict';

    if (!GalleryNodeBlock.thumbCache) {
        return;
    }

    const keys = Object.keys(GalleryNodeBlock.thumbCache);

    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const n = mega.gallery.getNodeCache(h);

        if (n && key.startsWith(n.fa)) {
            URL.revokeObjectURL(GalleryNodeBlock.thumbCache[key]);
            delete GalleryNodeBlock.thumbCache[key];
        }
    }
};

GalleryNodeBlock.getTimeString = (key, format) => {
    'use strict';

    const cacheKey = `${key}-${format}`;

    if (!GalleryNodeBlock.dateKeyCache[cacheKey]) {
        GalleryNodeBlock.dateKeyCache[cacheKey] = time2date(key, format);
    }

    return GalleryNodeBlock.dateKeyCache[cacheKey];
};

class MegaGallery {
    constructor(id) {
        this.id = id || M.currentdirid;
        this.isDiscovery = !!id;
        this.groups = {y: {}, m: {}, a: {}};
        this.scrollPosCache = {y: 0, m: 0, a: 0};
        this.lastAddedKeys = {};
        this.galleryBlock = document.getElementById('gallery-view');
        this.contentRowTemplateNode = document.getElementById('gallery-cr-template');
        this.updNode = Object.create(null);
        this.type = mega.gallery.sections[id] ? 'basic' : 'discovery';
        this.shouldProcessScroll = true;
        this.inPreview = false;

        this.clearRenderCache();
        this.setObserver();
    }

    get onpage() {
        return !M.onDeviceCenter
            && (this.id === M.currentCustomView.nodeID
                || M.gallery && M.currentrootid === M.RootID);
    }

    mainViewNodeMapper(h) {
        const n = mega.gallery.getNodeCache(h) || this.updNode[h] || false;

        console.assert(!!n, `Node ${h} not found...`);
        return n;
    }

    setObserver() {
        this.nodeBlockObserver = typeof IntersectionObserver === 'undefined'
            ? null
            : new IntersectionObserver(
                (entries) => MegaGallery.handleIntersect(entries, this),
                {
                    root: this.galleryBlock,
                    rootMargin: '1000px',
                    threshold: 0.1
                }
            );

        this.blockSizeObserver = typeof ResizeObserver === 'undefined'
            ? null
            : new ResizeObserver((entries) => MegaGallery.handleResize(entries));
    }

    dropDynamicList() {
        if (this.dynamicList) {
            if (this.rail) {

                $(this.dynamicList.listContainer).off('scroll.galleryRail');
                this.rail.destroy();
                delete this.rail;
            }

            this.dynamicList.destroy();
            this.dynamicList = false;
        }
    }

    clearRenderCache(key) {
        if (key) {
            if (this.renderCache[key]) {
                delete this.renderCache[key];
            }
        }
        else {
            this.renderCache = Object.create(null);
            MegaGallery.revokeThumbs();
        }
    }

    static sortViewNodes() {
        M.v.sort(MegaGallery.sortFn);
    }

    static getCameraHandles() {
        if (!M.CameraId) {
            return [];
        }

        let cameraTree = M.getTreeHandles(M.CameraId);

        if (M.SecondCameraId) {
            cameraTree = array.extend(cameraTree, M.getTreeHandles(M.SecondCameraId));
        }

        return cameraTree;
    }

    setMode(type, pushHistory, changeLastSelection = false) {

        if (type !== 'a' && type !== 'y' && type !== 'm') {

            console.error('MegaGallery: Entered mode is not valid, fallback to type `a`');

            return;
        }

        if (this.dynamicList) {
            this.throttledOnScroll();
        }

        this.mode = type;
        this.galleryBlock.classList.remove('gallery-type-a', 'gallery-type-y', 'gallery-type-m');
        this.galleryBlock.classList.add(`gallery-type-${type}`);

        if (changeLastSelection) {
            mega.gallery.lastModeSelected = type;
        }

        if (type === 'a') {
            this.setZoom(this.zoom || 2);
        }
        else {
            delete this.zoom;
        }

        mega.gallery.periodControl.selectTab(type);

        this.dropDynamicList();

        if (pfid) {
            pushHistoryState(true, Object.assign({}, history.state, {galleryMode: this.mode}));
        }
        else if (pushHistory === 2) {
            pushHistoryState(true, {subpage: page, galleryMode: this.mode});
        }
        else if (pushHistory === 1) {
            pushHistoryState(page, {galleryMode: this.mode});
        }
    }

    findMiddleImage() {
        const $blockViews = $(".MegaDynamicList .data-block-view", this.galleryBlock);
        const contentOffset = this.dynamicList.$content.offset();

        let $middleBlock = null;

        const scrollTop = this.dynamicList.getScrollTop();

        for (const v of $blockViews) {
            const $v = $(v);

            if ($v.offset().top >= contentOffset.top + scrollTop) {
                $middleBlock = $v;
                break;
            }

        }

        return $middleBlock;
    }

    setZoom(type) {

        const min = 1;
        const max = 4;

        if (typeof type !== 'number' || type < min || type > max) {

            console.error('MegaGallery: None supporting zoom level provided.');

            return;
        }

        if (this.mode !== 'a') {

            console.error('MegaGallery: Zoom is only support on all view.');

            return;
        }

        this.zoom = type;

        for (let i = min; i < max + 1; i++) {
            this.galleryBlock.classList.remove(`zoom-${i}`);
        }

        this.galleryBlock.classList.add(`zoom-${type}`);

        const zoomInBtn = mega.ui.secondaryNav.domNode.querySelector('.zoom-in');
        const zoomOutBtn = mega.ui.secondaryNav.domNode.querySelector('.zoom-out');

        zoomInBtn.classList.remove('disabled');
        zoomOutBtn.classList.remove('disabled');

        if (this.zoom === min) {
            zoomInBtn.classList.add('disabled');
        }
        else if (this.zoom === max) {
            zoomOutBtn.classList.add('disabled');
        }
    }

    setGroup(n) {
        const res = this.getGroup(n);

        this.setYearGroup(res[1], n.h);
        this.setAllGroup(res[3], n.h);

        return res;
    }

    getGroup(n) {
        const {n: sortBy, d} = mega.gallery.sortmode;
        const timestamp = sortBy === 'mtime' ? n.mtime || n.ts : Math.floor(M.getNodeMediaTs(n) / 1000);
        const last = this.dayGroup;

        if (last !== undefined && timestamp >= last[3] && timestamp < last[0]) {
            return [timestamp, last[1] * -d, last[2] * -d, last[3] * -d];
        }

        const time = new Date(timestamp * 1000);

        time.setHours(0, 0, 0, 0);
        const day = Math.floor(time / 1000);

        time.setDate(time.getDate() + 1);
        const next = Math.floor(time / 1000);

        time.setTime(day * 1000);
        time.setDate(1);
        const month = Math.floor(time / 1000);

        time.setMonth(0);
        const year = Math.floor(time / 1000);

        this.dayGroup = [next, year, month, day];

        return [timestamp, year * -d, month * -d, day * -d];
    }

    setYearGroup(key, h) {

        this.groups.y[key] = this.groups.y[key] || {c: 0, n: []};
        this.groups.y[key].c++;

        if (this.groups.y[key].n.length < 1) {
            this.groups.y[key].n.push(h);
        }
    }

    // For mega dynamic list, every 4 years are merged as 1 group, a row.
    mergeYearGroup() {
        const yearKeys = Object.keys(this.groups.y).sort((a, b) => b - a);
        const newStructure = {};

        for (let i = 0; i < yearKeys.length; i += 4) {
            const ys = yearKeys.slice(i, i + 4);

            newStructure[ys[0]] = {
                ys,
                c: ys.map(k => this.groups.y[k].c),
                n: ys.map(k => this.groups.y[k].n[0])
            };
        }

        this.groups.y = newStructure;
    }

    splitYearGroup() {
        const rowKeys = Object.keys(this.groups.y);
        const splitedYearGroup = {};

        for (let i = 0; i < rowKeys.length; i++) {
            const {ys, c, n} = this.groups.y[rowKeys[i]];

            for (let j = 0; j < ys.length; j++) {
                splitedYearGroup[ys[j]] = {c: c[j], n: [n[j]]};
            }
        }

        this.groups.y = splitedYearGroup;
    }

    rebuildYearRows(rowKeys) {

        this.mergeYearGroup();

        if (this.onpage && this.mode === 'y') {
            this.resetAndRender();
        }
        else {
            for (let i = 0; i < rowKeys.length; i++) {
                this.clearRenderCache(`y${rowKeys[i]}`);
            }
        }
    }

    addToYearGroup(n, ts) {
        const sts = `${ts}`;
        const rowKeys = Object.keys(this.groups.y);

        for (let i = rowKeys.length; i--;) {
            const row = this.groups.y[rowKeys[i]];
            const idx = row.ys.indexOf(sts);

            if (idx >= 0) {
                row.c[idx]++;

                if (this.sortByMtime(n, row.n[idx]) < 0) {
                    row.n[idx] = n.h;
                }

                this.clearRenderCache(`y${rowKeys[i]}`);

                if (this.dynamicList && this.mode === 'y') {
                    this.throttledListChange(rowKeys[i]);
                }

                return;
            }
        }

        this.splitYearGroup();
        this.setYearGroup(ts, n.h);
        this.rebuildYearRows(rowKeys);
    }

    removeFromYearGroup(h, ts) {
        const sts = `${ts}`;
        const rowKeys = Object.keys(this.groups.y);

        for (let i = rowKeys.length; i--;) {
            const row = this.groups.y[rowKeys[i]];
            const idx = row.ys.indexOf(sts);

            if (idx >= 0) {

                if (--row.c[idx] === 0) {
                    this.splitYearGroup();
                    delete this.groups.y[sts];
                    this.rebuildYearRows(rowKeys);
                }
                else {
                    if (h === row.n[idx]) {
                        row.n[idx] = this.findYearCover(ts);
                    }

                    this.clearRenderCache(`y${rowKeys[i]}`);
                    this.throttledListChange(rowKeys[i]);
                }

                return;
            }
        }
    }

    findYearCover(ts) {
        const keys = Object.keys(this.groups.a);
        const {start, end} = calculateCalendar('y', Math.abs(ts));
        let m = -Infinity;
        let s = "";
        for (const k of keys) {
            const f = parseFloat(k);
            const n = Math.abs(Math.round(f));
            if (start <= n && n <= end && f > m) {
                m = f;
                s = k;
            }
        }

        if (this.groups.a[s] && this.groups.a[s].n.length > 0) {
            return this.groups.a[s].n[0];
        }

        return null;

    }

    filterMonthGroup() {
        const keys = Object.keys(this.groups.a).sort((a, b) => b - a);
        const months = [];
        let month = null;

        for (const k of keys) {
            const day = Math.ceil(k);
            const date = new Date(Math.abs(day) * 1000);
            const key = new Date(date.getFullYear(), date.getMonth()) / 1000 * Math.sign(day);

            if (!month || month.k !== key) {
                month = {k: key, l: GalleryNodeBlock.getTimeString(Math.abs(key), 3), c: 0, d: []};
                months.push(month);
            }

            month.c += this.groups.a[k].n.length;

            if (day === +k) {
                month.d.push(this.groups.a[k].n);
            }
        }

        for (const m of months) {
            const days = m.d.slice(0, 5);
            const slots = Math.min(5, days.reduce((sum, n) => sum + n.length, 0));
            const tiles = [];

            for (let k = 0; tiles.length < slots; k++) {
                for (let i = 0; i < days.length && tiles.length < slots; i++) {
                    if (days[i][k]) {
                        tiles.push([i, k, days[i][k]]);
                    }
                }
            }

            tiles.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

            m.n = tiles.map(t => t[2]);
            m.x = tiles.map(t => t[1] > 0);
            m.rest = m.d.length - days.length;
        }

        this.groups.m = Object.create(null);

        for (const ms of this.packMonthRows(months)) {
            this.groups.m[ms[0].k] = {ms, n: ms.flatMap(m => m.n)};
        }
    }

    packMonthRows(months) {

        const layouts = [[], [], ['m2a', 'm2b'], ['m3a', 'm3b'], ['m4a', 'm4b', 'm4c'], ['m5a', 'm5b', 'm5c']];
        const parts = {2: {2: 'p2-2', 3: 'p2-3', 4: 'p2-4'}, 3: {2: 'p3-2', 3: 'p3-3', 4: 'p3-4'}};
        const bigs = {4: 'b4', 5: 'b5'};
        const widths = {2: 'w2', 3: 'w3', 4: 'w4', 6: 'w6'};
        const need = [0, 2, 3, 3];
        const rows = [];
        let run = [];
        let last = null;
        let solo = 0;

        const _place = (m, w) => {
            const n = m.n.length;
            const layout = n < 2 ? 'p1' : w > 5 ? layouts[n][solo++ % layouts[n].length] :
                n > 3 ? bigs[n] : parts[n][w];

            return Object.assign(m, {cls: `${widths[w]} ${layout}`});
        };
        const _lone = () => run.length === 1 && run[0].n.length === 1;
        const _row = (ms, tail) => {
            rows.push(ms);
            last = tail;
            run = [];
        };
        const _shared = (ms, tight) => {
            const w = ms.map(m => tight ? 2 : need[m.n.length]);
            const order = ms.map((m, i) => i).sort((a, b) => ms[b].n.length - ms[a].n.length);

            for (let spare = 6 - w.reduce((sum, v) => sum + v, 0), k = 0; spare > 0; spare--, k++) {
                w[order[k % order.length]]++;
            }

            _row(ms.map((m, i) => _place(m, w[i])), {run: ms});
        };
        const _flush = () => {
            if (run.length > 1) {
                _shared(run);
            }
            else if (run.length) {
                _row([_place(run[0], 6)], null);
            }
        };

        for (const m of months) {
            if (m.n.length > 3 && _lone()) {
                _row([_place(run[0], 2), _place(m, 4)], null);
            }
            else if (m.n.length > 3) {
                _flush();
                _row([_place(m, 6)], {big: m});
            }
            else {
                if (run.reduce((sum, x) => sum + need[x.n.length], 0) + need[m.n.length] > 6) {
                    _flush();
                }

                run.push(m);
            }
        }

        if (_lone() && last && last.big) {
            rows.pop();
            _row([_place(last.big, 4), _place(run[0], 2)], null);
        }
        else if (_lone() && last && last.run.length < 3) {
            last.run.push(run[0]);
            rows.pop();
            _shared(last.run, true);
        }

        _flush();

        return rows;
    }

    rebuildMonthRows() {

        delay(`gallery.months-${this.id}`, () => {
            const rows = this.groups.m;
            const fields = ['l', 'c', 'rest', 'cls', 'n', 'x'];

            this.filterMonthGroup();

            const keys = Object.keys(this.groups.m);

            if (`${keys}` === `${Object.keys(rows)}`) {

                for (const key of keys) {

                    if (JSON.stringify(rows[key].ms, fields) !== JSON.stringify(this.groups.m[key].ms, fields)) {

                        this.clearRenderCache(`m${key}`);
                        this.throttledListChange(key);
                    }
                }
            }
            else if (this.onpage && this.mode === 'm') {
                this.resetAndRender();
            }
            else {
                for (const key of Object.keys(this.renderCache)) {

                    if (key[0] === 'm') {
                        this.clearRenderCache(key);
                    }
                }
            }
        }, 100);
    }

    // lets Chunk block by 120 to optimise performance of dom rendering
    setGroupChunk(ts) {
        let key = '';
        let timeLabel = '';

        if (!this.lastAddedKeys[ts]) {
            const time = Math.abs(ts);
            const today = new Date();
            const days = Math.round((today.setHours(0, 0, 0, 0) / 1000 - time) / 86400);
            const thisYear = new Date(time * 1000).getFullYear() === today.getFullYear();

            key = ts.toFixed(5);
            this.lastAddedKeys[ts] = key;
            timeLabel = days === 0 || days === 1 ? l[days ? 1302 : 1301] :
                GalleryNodeBlock.getTimeString(time, thisYear ? 24 : 4);
        }
        else if (this.groups.a[this.lastAddedKeys[ts]]
            && this.groups.a[this.lastAddedKeys[ts]].n.length >= GalleryNodeBlock.maxGroupChunkSize) {
            key = (parseFloat(this.lastAddedKeys[ts]) - 0.00001).toFixed(5);
            this.lastAddedKeys[ts] = key;
        }
        else {
            key = this.lastAddedKeys[ts];
        }

        if (!this.groups.a[key]) {
            this.groups.a[key] = {l: timeLabel, c: 0, n: []};
        }

        return key;
    }

    setAllGroup(ts, h) {
        // Keep this one first, as setGroupChunk creates an initial chunk as well
        const key = this.setGroupChunk(ts);

        this.groups.a[ts.toFixed(5)].c++;

        this.groups.a[key].n.push(h);
        return key;
    }


    flatTargetAllGroup(ts) {

        ts = ts.toFixed(5);

        // if there is no beginning group, no point to do heavy lifting
        if (!this.groups.a[ts]) {
            return [];
        }

        const nodes = [];
        const groupKeys = Object.keys(this.groups.a);

        groupKeys.sort((a, b) => b - a);

        for (let i = 0; i < groupKeys.length; i++) {

            const ceiledKey = Math.ceil(groupKeys[i]).toFixed(5);

            if (ceiledKey === ts) {
                nodes.push(...this.groups.a[groupKeys[i]].n);

                delete this.groups.a[groupKeys[i]];
                this.clearRenderCache(`a${groupKeys[i]}`);
            }
            else if (ceiledKey - ts < 0) {
                break;
            }
        }

        this.lastAddedKeys = {};

        return nodes;
    }

    addToAllGroup(n, ts) {
        const monthKey = ts.toFixed(5);
        const month = this.groups.a[monthKey];

        if (month) {
            const sortFn = MegaGallery.sortFn;
            const getNode = h => mega.gallery.getNodeCache(h) || this.updNode[h];
            let chunkKey = monthKey;
            let chunk = month;

            // Skip to the right chunk
            while (chunk.n.length && sortFn(n, getNode(chunk.n[chunk.n.length - 1]), -1) >= 0) {
                const nextKey = (chunkKey - 0.00001).toFixed(5);

                if (!this.groups.a[nextKey]) {
                    break;
                }

                chunkKey = nextKey;
                chunk = this.groups.a[nextKey];
            }

            // Binary search to find the position within it
            let low = 0;
            let high = chunk.n.length;
            while (low < high) {
                const mid = low + high >> 1;
                if (sortFn(n, getNode(chunk.n[mid]), -1) < 0) {
                    high = mid;
                }
                else {
                    low = mid + 1;
                }
            }

            chunk.n.splice(low, 0, n.h);
            month.c++;

            const row = this.renderCache[`a${chunkKey}`];
            if (row) {
                const cell = this.renderNode(n.h);
                if (cell) {
                    const cells = row.getElementsByClassName('data-block-view');
                    row.querySelector('.content-block').insertBefore(cell, cells[low] || null);
                }
                else {
                    this.clearRenderCache(`a${chunkKey}`);
                    this.throttledListChange(chunkKey);
                }
            }

            let overflowed = false;
            // Push nodes into next chunks to stop gaps
            while (chunk.n.length > GalleryNodeBlock.maxGroupChunkSize) {
                overflowed = true;
                const moved = chunk.n.pop();
                const nextKey = (chunkKey - 0.00001).toFixed(5);
                const curRow = this.renderCache[`a${chunkKey}`];
                const curCells = curRow && curRow.getElementsByClassName('data-block-view');
                const cell = curCells && curCells[curCells.length - 1];

                if (!this.groups.a[nextKey]) {
                    this.groups.a[nextKey] = {l: '', c: 0, n: []};
                    if (this.dynamicList && this.mode === 'a' && !this.dynamicList.items.includes(nextKey)) {
                        this.dynamicList.insert(chunkKey, nextKey, this.onpage);
                    }
                }
                this.groups.a[nextKey].n.unshift(moved);

                const nextRow = this.renderCache[`a${nextKey}`];
                if (cell && nextRow) {
                    const cells = nextRow.getElementsByClassName('data-block-view');
                    nextRow.querySelector('.content-block').insertBefore(cell, cells[0] || null);
                }
                else if (cell) {
                    cell.remove();
                }

                chunkKey = nextKey;
                chunk = this.groups.a[nextKey];
            }

            if (overflowed && mega.gallery.hasWebAnimationsApi) {
                delay('gallery.shimmer-sync', () => {
                    const cells = this.galleryBlock.getElementsByClassName('shimmer');
                    for (let i = cells.length; i--;) {
                        const anims = cells[i].getAnimations();
                        for (let j = anims.length; j--;) {
                            anims[j].startTime = 0;
                        }
                    }
                });
            }

            delay(`gallery.month-count-${monthKey}`, () => {
                const header = this.renderCache[`a${monthKey}`];
                const title = header && header.querySelector('.timeline-date-title');

                if (title && title.lastElementChild) {
                    title.lastElementChild.textContent = mega.icu.format(l.items_count, month.c);
                }
            });
            return;
        }

        const flatNodes = this.flatTargetAllGroup(ts);

        flatNodes.push(n.h);
        flatNodes.sort(this.sortByMtime.bind(this));

        // Even only single node added, it can cause multiple group updated
        const reGrouped = {};

        flatNodes.forEach(h => {
            reGrouped[this.setAllGroup(ts, h)] = 1;
        });

        let reGroupedCount = Object.keys(reGrouped).length;

        if (this.dynamicList && this.mode === 'a') {

            const {items} = this.dynamicList;

            for (let i = 0; i < items.length; i++) {

                if (reGrouped[items[i]]) {

                    delete reGrouped[items[i]];
                    reGroupedCount--;

                    if (this.onpage) {
                        this.clearRenderCache(`y${items[i]}`);
                        this.throttledListChange(items[i]);
                    }

                    if (!reGroupedCount) {
                        break;
                    }
                }
            }

            // Adding new group
            if (reGroupedCount) {

                // New group can only one at a time
                const leftover = Object.keys(reGrouped)[0];
                let after;

                // If there is no nodes or there is node but it is earlier ts than first node place node at beginning
                if (!items[0] || items[0] - leftover < 0) {
                    after = 0;
                }
                // Else find suitable place to place new group.
                else {
                    after = items.find((item, i) => (items[i + 1] || -Infinity) - leftover < 0);
                }

                this.dynamicList.insert(after, leftover, this.onpage);
            }
        }
    }

    removeFromAllGroup(h, ts) {
        if (mega.gallery.getNodeCache(h)) {
            GalleryNodeBlock.revokeThumb(h);
        }

        const flatNodes = this.flatTargetAllGroup(ts).filter(nh => nh !== h);

        const reGrouped = {};

        flatNodes.forEach(nh => {
            reGrouped[this.setAllGroup(ts, nh)] = 1;
        });

        if (this.dynamicList && this.mode === 'a') {

            if (flatNodes.length === 0) {
                this.dynamicList.remove(ts.toFixed(5), this.onpage);

                return;
            }

            let last;

            this.dynamicList.items.forEach(group => {

                if (reGrouped[group]) {

                    last = group;

                    if (this.onpage) {
                        this.throttledListChange(group);
                    }
                }
            });

            // Clear empty group if exist.
            const leftover = (last - 0.00001).toFixed(5);

            if (this.dynamicList.items.includes(leftover)) {
                this.dynamicList.remove(leftover, this.onpage);
            }
        }
    }

    async addNodeToGroups(n) {
        if (
            n.fv // Improper file version
            || this.updNode[n.h] // The node is being added from another place
        ) {
            return;
        }

        this.updNode[n.h] = n;

        if (mega.gallery.tmpFa) {
            mega.gallery.tmpFa[n.h] = n;
        }

        const updatedGroup = this.getGroup(n);

        this.nodes[n.h] = updatedGroup[0];

        if (!this.dynamicList && this.onpage) {
            this.initDynamicList();
            this.dynamicList.initialRender();
        }

        // Do not change order, some function here is rely on result from another
        // This order should be keep this way in order to process data in order.
        this.addToAllGroup(n, updatedGroup[3]);
        this.rebuildMonthRows();
        this.addToYearGroup(n, updatedGroup[1]);

        if (this.dynamicList && this.onpage) {
            mega.gallery.fillMainView(this);
        }

        MegaGallery.sortViewNodes();

        delete this.updNode[n.h];

        this.throttledResize();
    }

    removeNodeFromGroups(n) {
        if (!this.nodes[n.h]) {
            return; // The node has been removed already
        }

        const updatedGroup = this.getGroup(n);

        delete this.nodes[n.h];

        // Do not change order, some function here is rely on result from another
        // This order should be keep this way in order to process data in order.
        this.removeFromAllGroup(n.h, updatedGroup[3]);
        this.rebuildMonthRows();
        this.removeFromYearGroup(n.h, updatedGroup[1]);

        if (this.dynamicList && M.currentCustomView.original === this.id) {
            mega.gallery.fillMainView(this);
        }

        MegaGallery.sortViewNodes();

        if (this.dynamicList && M.v.length === 0) {
            this.dropDynamicList();
            this.galleryBlock.classList.add('hidden');

            mega.gallery.showEmpty(M.currentdirid);
        }
        else if (this.rail) {
            this.throttledResize();
        }
    }

    // Special operation for d action packet which may lost node data already when reaching here
    removeNodeByHandle(h) {
        if (!this.nodes[h]) {
            return;
        }

        const n = mega.gallery.getNodeCache(h);

        if (n) {
            this.removeNodeFromGroups(n);
        }
        else {
            this.removeNodeFromGroups({ h, mtime: this.nodes[h] });
        }

        delay('gallery.reset-media-counts', mega.gallery.resetMediaCounts.bind(null, M.v));
    }

    // Update dom node names if changed
    updateNodeDetails(n) {

        const group = this.getGroup(n);
        const rcKeys = Object.keys(this.renderCache);

        for (let i = rcKeys.length; i--;) {
            if (rcKeys[i].startsWith(`y${group[1]}`) || rcKeys[i].startsWith(`m${group[2]}`) ||
                rcKeys[i].startsWith(`a${group[3]}`)) {

                const domNode = this.renderCache[rcKeys[i]].querySelector(`[id="${n.h}"]`);

                if (domNode) {
                    if (domNode.title !== n.name) {
                        domNode.title = n.name;
                    }

                    domNode.nodeBlock.isFav = n.fav;
                }
            }
        }
    }

    initDynamicList() {
        const container = document.querySelector('.gallery-view-scrolling');
        while (container.firstChild) {
            container.removeChild(container.firstChild);
        }

        this.slideShowCloseLister = mBroadcaster.addListener('slideshow:close', () => {
            delay('galleryCloseSlideShow', () => {
                this.inPreview = false;
            });
        });

        $('.fm-right-files-block').removeClass('emptied');
        $(`.fm-empty-${this.isDiscovery ? 'discovery' : this.id}`).addClass('hidden');
        this.galleryBlock.classList.remove('hidden');

        if (this.mode === 'a') {
            this.galleryBlock.classList.add(`zoom-${this.zoom}`);
        }

        this.dynamicList = new MegaDynamicList(container, {
            'contentContainerClasses': 'content px-4',
            'itemRenderFunction': this.renderGroup.bind(this),
            'itemHeightCallback': this.getGroupHeight.bind(this),
            'onResize': this.throttledResize.bind(this),
            'onScroll': this.throttledOnScroll.bind(this),
            'perfectScrollOptions': {
                'handlers': ['click-rail', 'drag-thumb', 'wheel', 'touch'],
                'minScrollbarLength': 20
            }
        });

        M.initShortcutsAndSelection(container);

        if (this.mode === 'a') {

            this.rail = new MegaScrubber({parentNode: this.galleryBlock, label: l.photos_timeline});

            this.rail.on('change', (ev, key) => {

                this.dynamicList.scrollToItem(key);
                this.throttledOnScroll();
            });

            this.rail.on('wheel', ev => {

                ev.preventDefault();
                this.dynamicList.scrollToYPosition(this.dynamicList.getScrollTop() + ev.originalEvent.deltaY);
            });

            $(container).rebind('scroll.galleryRail', () => {

                delay('gallery.rail-sync', () => {

                    if (this.rail) {
                        this.syncRail();
                    }
                }, 50);
            });

            this.updateRail();
        }
    }

    updateRail() {

        const keys = Object.keys(this.groups.a).sort((a, b) => b - a);
        const entries = [];

        for (let i = 0; i < keys.length; i++) {

            const {l: label, c} = this.groups.a[keys[i]];

            if (label) {
                entries.push({key: keys[i], ts: Math.abs(parseFloat(keys[i])), c});
            }
        }

        this.rail.entries = entries;
        this.syncRail();
    }

    syncRail() {

        const {listContainer: list, items, _offsets: offsets} = this.dynamicList;
        let i = items.length - 1;

        if (!list.scrollTop || list.scrollTop + list.clientHeight < list.scrollHeight - 1) {

            i = 0;

            while (i < items.length - 1 && offsets[items[i + 1]] <= list.scrollTop + 2) {
                i++;
            }
        }

        this.rail.active = Math.ceil(items[i]).toFixed(5);
    }

    render(keepMode) {
        if (keepMode) {
            this.setMode(mega.gallery.lastModeSelected, 2);
        }

        this.clearSelections();

        const rfBlock = $('.fm-right-files-block:not(.in-chat)', '.fmholder');
        const rightSectionControls = $('#media-section-right-controls', rfBlock);
        const galleryHeader = $('#media-section-controls', rfBlock).add(rightSectionControls);

        $('#media-tabs', rfBlock).removeClass('hidden');
        $('.gallery-tabs-bl', galleryHeader).removeClass('hidden');
        $('.gallery-section-tabs', galleryHeader).toggleClass('hidden', M.currentdirid === 'favourites');
        rfBlock.removeClass('hidden');
        $('.files-grid-view.fm, .fm-blocks-view.fm, .fm-empty-section', rfBlock).addClass('hidden');
        mega.ui.secondaryNav.updateGalleryLayout();

        if (M.gallery === 1) {
            mega.ui.secondaryNav.hideBreadcrumb();
        }

        mega.ui.secondaryNav.domNode.classList.remove('albums-grid-header');
        mega.ui.secondaryNav.updateInfoChipsAndViews();
        mega.ui.secondaryNav.updateSortOptions();
        mega.ui.secondaryNav.updateSmallNavButton(!M.isGalleryPage() && !M.isAlbumsPage());

        if (pfid && !M.v) {
            $('.fm-empty-section', rfBlock).removeClass('hidden');
        }

        if (window.selectionManager) {
            window.selectionManager.hideSelectionBar();
        }

        if (M.v.length > 0) {
            if (mega.gallery.emptyBlock) {
                mega.gallery.emptyBlock.hide();
            }

            this.initDynamicList();

            const keys = Object.keys(this.activeModeList).sort((a, b) => b - a);

            this.dynamicList.batchAdd(keys);
            this.dynamicList.initialRender();
            this.dynamicList.scrollToYPosition(this.scrollPosCache[this.mode].a);

            galleryHeader.removeClass('hidden');
            mega.gallery.periodControl.positionSlider();
        }
        else {
            onIdle(() => {
                if (!M.v.length) {
                    mega.gallery.showEmpty(M.currentdirid);
                    this.galleryBlock.classList.add('hidden');
                }
            });
        }

        tryCatch(() => {
            rightSectionControls.toggleClass('invisible', !M.v.length &&
                (this.id === 'photos' || this.id === 'images' || this.id === 'videos'));
            galleryHeader.toggleClass('hidden', !M.v.length &&
                mega.gallery.typeControl.getSelectedIndex() === 0 &&
                mega.gallery.titleControl.getSelectedIndex() === 0 &&
                (this.id === 'photos' || this.id === 'images' || this.id === 'videos'));
        })();

        if (this.mode === 'a') {
            $.selectddUIgrid = '.gallery-type-a .gallery-view-scrolling';
            $.selectddUIitem = 'a';

            $($.selectddUIgrid).selectable({
                filter: $.selectddUIitem,
                cancel: '.ps__rail-y, .ps__rail-x, a, .select-all-checkbox',
                start: (e) => {
                    const activeSearch = $.getActiveSearch();

                    if (activeSearch) {
                        activeSearch.blur();
                    }

                    $.hideContextMenu(e);
                    $.hideTopMenu();
                    $.selecting = true;
                },
                stop: () => {
                    $.selecting = false;
                    mega.ui.mInfoPanel.reRenderIfVisible($.selected);

                    if ($.selected.length) {
                        this.checkOuterBounbdaries();
                    }
                    else {
                        this.clearSelections();
                    }
                },
                selecting: (_, ui) => {
                    this.updateGroupSelect($(ui.selecting));
                },
                unselecting: (_, ui) => {
                    this.updateGroupSelect($(ui.unselecting));
                },
                appendTo: $.selectddUIgrid
            });
            $($.selectddUIgrid).trigger('selectablereinitialized');
        }
        else {
            const uiGrid = $('.gallery-view-scrolling');

            if (uiGrid.selectable('instance')) {
                uiGrid.selectable('destroy');
            }
        }

        if (M.onMediaView && !M.isGalleryPage() && mega.ui.secondaryNav) {
            // Bind scroll event for media discovery view since it has action buttons.
            const noScroll = mega.ui.secondaryNav.bindScrollEvents();
            if (noScroll && !mega.ui.secondaryNav.actionsHolder && !mega.ui.secondaryNav.isSmall) {
                mega.ui.secondaryNav.domNode.classList.remove('buttons-up');
                mega.ui.secondaryNav.domNode.querySelector('.fm-card-holder')
                    .before(mega.ui.header.domNode.querySelector('.fm-header-buttons'));
            }
        }
    }

    resetAndRender() {
        if (this.dynamicList && M.currentCustomView.original === this.id) {
            mega.gallery.fillMainView(this);
        }

        MegaGallery.sortViewNodes();

        this.clearRenderCache();
        this.dropDynamicList();

        this.render();
    }

    bindEvents() {
        const $galleryBlock = $(this.galleryBlock);

        this.trail = [];

        $(document).rebind('keydown.galleryTrail', e => {

            const typing = e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);

            if (typing || $.dialog || mega.ui.menu.visible || mega.ui.sheet.visible || window.slideshowid ||
                !this.onpage || e.ctrlKey || e.metaKey || e.altKey) {
                return;
            }

            if (e.key === 'Escape' && $.selected.length) {

                selectionManager.clear_selection();

                return false;
            }

            if ((e.key === 'Backspace' || e.key === 'Escape') && !$.selected.length && this.trail.length) {

                if (pfid) {
                    this.goBack();
                }
                else {
                    history.back();
                }

                return false;
            }
        });

        $galleryBlock.rebind('click.galleryView', '.data-block-view', e => {

            if (this.mode !== 'a') {

                if (e.detail > 1) {
                    return false;
                }

                const [, , month, day] = this.getGroup(mega.gallery.getNodeCache(e.currentTarget.id));

                if (this.mode === 'm') {
                    return this.openPeriod('a', day.toFixed(5), e.currentTarget.id);
                }

                return this.openPeriod('m', Object.keys(this.groups.m)
                    .find(k => this.groups.m[k].ms.some(m => m.k === month)), e.currentTarget.id, month);
            }

            const $eTarget = $(e.currentTarget);
            const h = $eTarget.attr('id');
            const isCtrl = e.ctrlKey || e.metaKey;

            if (e.shiftKey) {
                this.selectRange(e.currentTarget, isCtrl);
            }
            else if (isCtrl || $.selected.length || e.target.classList.contains('icon-check')) {
                if ($eTarget.hasClass('ui-selected')) {
                    selectionManager.remove_from_selection(h, false);
                    this.updateGroupSelect($eTarget);
                }
                else {
                    $.gridLastSelected = e.currentTarget;
                    selectionManager.add_to_selection(h, true);
                    this.updateGroupSelect($eTarget);
                }
            }
            else if (!(Date.now() - this.openedAt < 500)) {
                this.openPreview(e.currentTarget);
            }

            $.hideContextMenu(e);

            // If the side Info panel is visible, update the information in it
            mega.ui.mInfoPanel.reRenderIfVisible($.selected);

            return false;
        });

        $galleryBlock.rebind('contextmenu.galleryView', '.data-block-view', (e) => {

            if (this.mode !== 'a') {
                return false;
            }

            const { currentTarget: el } = e;

            if (el && (mega.gallery.getNodeCache(el.id)) && !$.selected.includes(el.id)) {
                selectionManager.clear_selection();
                this.clearSelections();
                selectionManager.add_to_selection(el.id);
                this.updateGroupSelect($(el));
            }

            $.hideContextMenu(e);
            M.contextMenuUI(e, 1);
        });

        $galleryBlock.rebind('click.galleryView', '.context-btn', e => {

            e.currentTarget.parentNode.dispatchEvent(new MouseEvent('contextmenu', e.originalEvent));

            return false;
        });

        $galleryBlock.rebind('click.galleryView', '.select-all-checkbox', e => {

            const row = e.currentTarget.closest('.content-row');
            const nodes = this.getGroupMonthNodes(row.id.replace('gallery-', ''));
            const select = !e.currentTarget.matches('.all-selected');

            for (let i = 0; i < nodes.length; i++) {
                if (select) {
                    selectionManager.add_to_selection(nodes[i], false);
                }
                else {
                    selectionManager.remove_from_selection(nodes[i], false);
                }
            }

            e.currentTarget.classList.remove('some-selected');
            e.currentTarget.classList.toggle('all-selected', select);

            return false;
        });

        $('.gallery-tab-lnk').rebind('click', e => {

            if (this.mode === e.currentTarget.attributes['data-folder'].value) {

                this.dynamicList.scrollToYPosition(0);
                this.throttledOnScroll();

                return false;
            }

            selectionManager.clear_selection();
            this.clearSelections();
            this.trail = [];

            const { value } = e.currentTarget.attributes['data-folder'];
            this.setMode(value, 1, true);
            this.render(false);
            if (value === 'y') {
                eventlog(501097);
            }
            else if (value === 'm') {
                eventlog(501098);
            }
            else if (value === 'a') {
                eventlog(501100);
            }
        });

        $('.gallery-view-zoom-control > button', mega.ui.secondaryNav.domNode).rebind('click.galleryZoom', e => {
            e.stopPropagation();
            $.hideContextMenu(e);

            if (!this.dynamicList) {
                // @todo dropDynamicList() shall $.off()..?
                return false;
            }

            this.$middleBlock = this.findMiddleImage();

            if (e.currentTarget.classList.contains('disabled')) {
                return false;
            }
            else if (e.currentTarget.classList.contains('zoom-in')) {
                this.setZoom(this.zoom - 1);
                eventlog(501101);
            }
            else if (e.currentTarget.classList.contains('zoom-out')) {
                this.setZoom(this.zoom + 1);
                eventlog(501102);
            }

            this.dynamicList.itemRenderChanged(false, true);

            if (this.$middleBlock) {
                const { blockTop } = this.getBlockTop(this.$middleBlock.attr('id'));
                this.shouldProcessScroll = false;
                this.dynamicList.scrollToYPosition(blockTop);
            }

            return false;

        });

        if (!this.beforePageChangeListener) {
            this.beforePageChangeListener = mBroadcaster.addListener('beforepagechange', tpage => {
                const pageId = String(self.page).replace('fm/', '');

                if (this.inPreview && (pageId.length < 5 ? M.RootID === M.currentdirid : pageId === M.currentdirid)) {
                    return;
                }

                this.dropDynamicList();

                // Clear render cache to free memory
                this.clearRenderCache();

                if (pfid && !tpage.startsWith('folder/')) {
                    mega.ui.secondaryNav.updateGalleryLayout(true);
                }

                // Clear thumbnails to free memory if target page is not gallery anymore
                mBroadcaster.removeListener(this.beforePageChangeListener);
                delete this.beforePageChangeListener;

                // Clear discovery when it's not applicable anymore
                if (
                    this.isDiscovery
                    && (
                        !M.gallery
                        || pfid
                        || M.currentdirid !== tpage
                    )
                ) {
                    delete mega.gallery.discovery;

                    if (mega.gallery.reporter.runId) {
                        mega.gallery.reporter.stop();
                    }
                }

                if (this.workerBranch) {
                    webgl.worker.detach(this.workerBranch);
                    delete this.workerBranch;
                }

                $(document).off('keydown.galleryTrail');
                if (this.slideShowCloseLister) {
                    mBroadcaster.removeListener(this.slideShowCloseLister);
                }
            });
        }

        $(window).rebind('popstate.galleryview', (ev) => {
            if (mega.gallery.titleControl) {
                mega.gallery.titleControl.hide();
            }

            if (!this.inPreview) {
                const { state = false } = ev.originalEvent || !1;

                if (state && state.galleryMode && this.onpage) {
                    const last = this.trail[this.trail.length - 1];

                    if (last && last.mode === state.galleryMode) {
                        this.goBack();
                    }
                    else {
                        this.trail = [];
                        this.setMode(state.galleryMode, undefined, true);
                        this.render(false);
                    }

                    this.inPreview = !!state.view;
                }
            }
        });
    }

    openPeriod(mode, key, tile, month) {

        this.trail.push({mode: this.mode, top: this.dynamicList.getScrollTop(), tile});
        this.openedAt = Date.now();
        this.setMode(mode, 1, true);
        this.render();

        onIdle(() => {
            this.dynamicList.scrollToItem(key);
            this.throttledOnScroll();
            this.ring(month ? this.galleryBlock.querySelector(`[data-month="${month}"]`) :
                document.getElementById(`gallery-${key}`));
        });

        return false;
    }

    openPreview(cell) {

        const h = cell.id;
        const {isVideo} = cell.nodeBlock;

        if (isVideo) {

            if (!isVideo.isVideo) {

                M.addDownload([h]);

                return;
            }

            $.autoplay = h;
        }

        // Close node Info panel as it's not applicable when opening Preview
        mega.ui.mInfoPanel.hide();

        this.inPreview = true;
        slideshow(h, false);
    }

    selectRange(cell, add) {

        const ids = M.v.map(n => n.h);
        const to = ids.indexOf(cell.id);
        const anchor = ids.indexOf($.gridLastSelected && $.gridLastSelected.id);
        const from = anchor < 0 ? to : anchor;
        const last = Math.max(from, to);

        if (anchor < 0) {
            $.gridLastSelected = cell;
        }

        if (!add) {

            selectionManager.clear_selection();
            this.clearSelections();
        }

        for (let i = Math.min(from, to); i <= last; i++) {
            selectionManager.add_to_selection(ids[i], false, i < last);
        }

        this.syncRenderedGroups();
    }

    goBack() {

        const {mode, top, tile} = this.trail.pop();

        this.setMode(mode, undefined, true);
        this.render();

        onIdle(() => {
            this.dynamicList.scrollToYPosition(top);
            this.throttledOnScroll();
            this.ring(document.getElementById(tile));
        });
    }

    ring(el) {

        if (this.landed) {
            this.landed.classList.remove('gallery-landed');
        }

        this.landed = el;

        if (el) {
            el.classList.add('gallery-landed');
            delay('gallery.landed', () => el.classList.remove('gallery-landed'), 1800);
        }
    }

    sortByMtime(ah, bh) {
        const a = typeof ah === 'string'
            ? mega.gallery.getNodeCache(ah) || this.updNode[ah]
            : ah;
        const b = typeof bh === 'string'
            ? mega.gallery.getNodeCache(bh) || this.updNode[bh]
            : bh;

        return MegaGallery.sortFn(a, b);
    }

    getGroupMonthNodes(id, group) {
        if (!group) {
            group = this.getGroupById(id);
        }

        if (!group) {
            return [];
        }

        const monthNodes = [...group.n];
        let nextKey = (id - 0.00001).toFixed(5);

        while (true) {
            const nextGroup = this.getGroupById(nextKey);

            if (!nextGroup || !nextGroup.n.length) {
                break;
            }

            monthNodes.push(...nextGroup.n);
            nextKey = (nextKey - 0.00001).toFixed(5);
        }

        return monthNodes;
    }

    renderGroupMonthHeader(id, group, contentBlock) {
        const monthNodes = this.getGroupMonthNodes(id, group);
        let allSelected = $.selected.length >= monthNodes.length; // Presuming, based on length
        let someSelected = false;
        const selSet = new Set($.selected);

        for (let i = 0; i < monthNodes.length; i++) {
            if (selSet.has(monthNodes[i])) {
                someSelected = true;
            }
            else if (allSelected) {
                allSelected = false;
            }

            if (someSelected && !allSelected) {
                break;
            }
        }

        const checkbox = document.createElement('i');
        checkbox.className = 'sprite-fm-mono icon-check sprite-fm-mono-after icon-minimise-after select-all-checkbox';

        if (someSelected) {
            checkbox.classList.add(allSelected ? 'all-selected' : 'some-selected');
        }

        const dateTitle = document.createElement('div');
        dateTitle.className = 'timeline-date-title custom-alpha';

        const dateLabel = document.createElement('div');
        dateLabel.className = 'timeline-date-label';
        dateLabel.textContent = group.l;

        const countLabel = document.createElement('div');
        countLabel.className = 'timeline-date-count';
        countLabel.textContent = mega.icu.format(l.items_count, monthNodes.length);

        dateTitle.appendChild(checkbox);
        dateTitle.appendChild(dateLabel);
        dateTitle.appendChild(countLabel);
        contentBlock.appendChild(dateTitle);
    }

    renderGroup(id) {
        const cacheKey = this.mode + id;

        if (!this.renderCache[cacheKey]) {
            const group = this.getGroupById(id);

            const groupWrap = this.contentRowTemplateNode.cloneNode(true);
            const contentBlock = groupWrap.querySelector('.content-block');

            groupWrap.classList.remove('template');
            groupWrap.id = `gallery-${id}`;

            this.renderCache[cacheKey] = groupWrap;

            if (!group) {
                return this.renderCache[cacheKey];
            }

            if (group.l && this.mode === 'a') {
                this.renderGroupMonthHeader(id, group, contentBlock);
            }

            for (let i = 0; i < group.n.length; i++) {

                const nodeElm = this.renderNode(group.n[i]);

                if (nodeElm) {
                    contentBlock.appendChild(nodeElm);
                }
            }

            if (this.mode === 'y') {
                this.renderNodeExtraYear(group, contentBlock);
            }
            else if (this.mode === 'm') {
                this.renderNodeExtraMonth(group, contentBlock);
            }
        }

        this.clearSelection(id);

        return this.renderCache[cacheKey];
    }

    renderNodeExtraYear(group, contentBlock) {

        const cells = contentBlock.getElementsByClassName('data-block-view');

        for (let i = 0; i < cells.length; i++) {
            this.renderPeriodTitle(cells[i], GalleryNodeBlock.getTimeString(Math.abs(group.ys[i]), 14), group.c[i]);
        }
    }

    renderNodeExtraMonth(group, contentBlock) {

        for (const month of group.ms) {
            const block = mCreateElement('section', {
                'class': `gallery-month ${month.cls}`,
                'data-month': month.k
            }, contentBlock);

            for (let i = 0; i < month.n.length; i++) {
                block.appendChild(contentBlock.firstChild).classList.toggle('extra', month.x[i]);
            }

            this.renderPeriodTitle(block.firstChild, month.l, month.c);

            if (month.rest) {
                mCreateElement('span', {'class': 'gallery-month-more'}, block.lastChild).textContent =
                    `+${mega.icu.format(l.days_chat_history_plural, month.rest)}`;
            }
        }
    }

    renderPeriodTitle(parent, label, count) {

        const block = mCreateElement('div', {'class': 'gallery-period'}, parent);
        const title = mCreateElement('span', {'class': 'gallery-period-title'}, block);

        mCreateElement('span', {}, title).textContent = label;
        mCreateElement('i', {'class': 'sprite-fm-mono icon-chevron-right-thin-outline'}, title);
        mCreateElement('span', {'class': 'gallery-period-count'}, block).textContent =
            mega.icu.format(l.items_count, count);

        return block;
    }

    // Selection Removal for cache
    clearSelection(id) {

        if ($.selected.length) {

            const selectedInCache = this.renderCache[this.mode + id].getElementsByClassName('ui-selected');

            for (var i = selectedInCache.length; i--;) {

                if (selectedInCache[i].id !== $.selected[0]) {
                    selectedInCache[i].classList.remove('ui-selected', 'ui-selecting');
                }
            }
        }
    }

    renderNode(h) {
        const node = mega.gallery.getNodeCache(h) || new MegaNode(this.updNode[h]);

        if (!node) {
            return;
        }

        const elm = new GalleryNodeBlock(node, this.mode);

        mega.gallery.setShimmering(elm.el);

        if (this.nodeBlockObserver) {
            this.nodeBlockObserver.observe(elm.el, this);
        }
        else {
            elm.fill(this.mode);
            MegaGallery.addThumbnails([elm]);
        }

        return elm.el;
    }

    getBlockTop(id) {
        const keys = Object.keys(this.activeModeList).sort((a, b) => b - a);
        let height = 0;
        let blockSize = 0;
        for (const key of keys) {
            const group = this.getGroupById(key);
            const index = group.n.indexOf(id);
            if (index === -1) {
                height += this.getGroupHeight(key);
            }
            else {
                const {columns, size} = this.getGrid();
                blockSize = size;
                height += Math.floor(index / columns) * blockSize;
                return {
                    blockSize: blockSize,
                    blockTop: height
                };
            }
        }
        return {
            blockSize: blockSize,
            blockTop: height
        };
    }

    getGroupHeight(id) {

        const group = this.getGroupById(id);

        if (this.mode === 'a') {
            const headerHeight = group.l ? 64 : 0;
            const {columns, size} = this.getGrid();

            return Math.ceil(group.n.length / columns) * size + headerHeight;
        }

        if (this.mode === 'y') {
            return (this.dynamicList.$content.width() - 36) / 4 + 12;
        }

        if (this.mode === 'm') {
            return Math.min(164, Math.max(116, window.innerWidth * 0.11)) * 2 + 20; // clamp(116px, 11vw, 164px)
        }
    }

    getGrid() {

        const width = this.dynamicList.$content.width();

        if (!this.grid || this.grid.width !== width || this.grid.zoom !== this.zoom) {

            const columns = GalleryNodeBlock.getColumns(this.zoom, width);

            this.grid = {width, zoom: this.zoom, columns, size: width / columns};
            this.galleryBlock.style.setProperty('--gallery-columns', columns);
        }

        return this.grid;
    }

    throttledResize() {
        delay('gallery.resizeListener', () => {
            if (this.dynamicList) {
                this.dynamicList.itemRenderChanged(false, true);
            }

            if (this.rail) {
                this.updateRail();
            }
        }, 100);
    }

    throttledOnScroll() {

        delay('gallery.onScroll', () => {
            if (!this.shouldProcessScroll) {
                this.shouldProcessScroll = true;
                return;
            }

            this.$middleBlock = null;

            if (this.dynamicList) {

                const actualScrollPos = this.dynamicList.getScrollTop();

                this.scrollPosCache[this.mode] = {
                    a: actualScrollPos,
                    s: actualScrollPos / this.dynamicList.$content.height()
                };
            }
        }, 100);
    }

    throttledListChange(gid) {
        delay(`gallery.listUpdate-${gid}`, () => {
            if (this.dynamicList) {
                this.dynamicList.itemChanged(gid);
            }
        }, 100);
    }

    setView() {
        const tempSubfolderMd = this.subfolderMd;
        this.subfolderMd = !mega.config.get('noSubfolderMd');

        if (this.nodes && this.subfolderMd === tempSubfolderMd) {
            mega.gallery.fillMainView(this);
            MegaGallery.sortViewNodes();

            return false;
        }

        if (d) {
            console.time(`MegaGallery: ${this.id}`);
        }

        M.v = [];
        this.nodes = {};
    }

    setViewAfter() {
        MegaGallery.sortViewNodes();
        mBroadcaster.sendMessage('mega:gallery:view:after');

        if (d) {
            console.timeEnd(`MegaGallery: ${this.id}`);
        }
    }

    get activeModeList() {
        return this.groups[this.mode];
    }

    getGroupById(id) {
        return this.activeModeList[id];
    }

    /**
     * @param {String} groupId Group row id
     * @returns {void}
     */
    updateGroupState(groupId) {
        if (this.mode !== 'a' || !groupId) {
            return;
        }

        delay(`gallery.check-select-${groupId}`, () => {
            const initGroupId = `${Math.ceil(groupId.replace('gallery-', ''))}.00000`;
            const monthNodes = this.getGroupMonthNodes(initGroupId);

            if (!monthNodes.length) {
                return;
            }

            const cacheBlock = this.renderCache[`a${initGroupId}`];
            const checkbox = cacheBlock && cacheBlock.querySelector('.select-all-checkbox');

            if (!checkbox) {
                return;
            }

            const selSet = new Set($.selected);
            let all = true;
            let some = false;
            let i = monthNodes.length;

            while (--i >= 0) {
                if (selSet.has(monthNodes[i])) {
                    some = true;
                }
                else {
                    all = false;
                }

                // All conditions met
                if (some && !all) {
                    break;
                }
            }

            checkbox.classList.remove('all-selected', 'some-selected');

            if (some) {
                checkbox.classList.add(all ? 'all-selected' : 'some-selected');
            }
        }, 100);
    }

    /**
     * @param {jQuery} $el Cell element
     * @returns {void}
     */
    updateGroupSelect($el) {
        if (this.mode !== 'a') {
            return;
        }

        const groupId = $el.closest('.content-row').attr('id');

        if (!groupId) {
            return;
        }

        this.updateGroupState(groupId);
    }

    /**
     * Sync selection state of rendered groups with current selection
     * @returns {void}
     */
    syncRenderedGroups() {
        const rows = this.galleryBlock.querySelectorAll(
            '.MegaDynamicList-content .content-row[id^="gallery-"]'
        );

        for (let i = 0; i < rows.length; i++) {
            this.updateGroupState(rows[i].id);
        }
    }

    enableGroupChecks() {
        const blocks = Object.values(this.renderCache);
        let i = blocks.length;

        while (--i >= 0) {
            const checkboxes = blocks[i].querySelectorAll('.select-all-checkbox');
            let j = checkboxes.length;

            while (--j >= 0) {
                checkboxes[j].classList.remove('some-selected');
                checkboxes[j].classList.add('all-selected');
            }
        }
    }

    clearSelections() {
        const blocks = Object.values(this.renderCache);
        let i = blocks.length;

        while (--i >= 0) {
            if (blocks[i].querySelector('.select-all-checkbox.all-selected, .select-all-checkbox.some-selected')) {
                this.updateGroupState(blocks[i].id);
            }

            const selected = blocks[i].querySelectorAll('.ui-selected');
            let j = selected.length;

            while (--j >= 0) {
                selected[j].classList.remove('ui-selected', 'ui-selecting');
            }
        }
    }

    cellInSelectArea(index, groupOffset, offset, perRow, cellSize, helperPos) {
        const { top, right, bottom, left } = helperPos;
        const offsetTop = groupOffset + offset + parseInt(index / perRow) * cellSize;
        const offsetLeft = (index % perRow) * cellSize;
        const rightEdge = offsetLeft + cellSize;
        const bottomEdge = offsetTop + cellSize;

        const fitVert = (offsetTop >= top && offsetTop <= bottom)
            || (bottomEdge >= top && bottomEdge <= bottom);
        const fitHoriz = (offsetLeft <= right && offsetLeft >= left)
            || (rightEdge >= left && rightEdge <= right);

        return (fitVert && (fitHoriz || offsetLeft < left && rightEdge > right))
            || fitHoriz && offsetTop < top && bottomEdge > bottom && fitHoriz;
    }

    checkOuterBounbdaries() {
        const sel = $($.selectddUIgrid).selectable('instance');

        if (!sel) {
            return;
        }

        const top = sel.helper[0].offsetTop;
        const left = sel.helper[0].offsetLeft;
        const right = left + sel.helper[0].offsetWidth;
        const bottom = top + sel.helper[0].offsetHeight;
        const scrollTop = this.dynamicList.getScrollTop();

        // No need to check, the drag select happened within the area
        if (top >= scrollTop && bottom <= scrollTop + this.dynamicList.listContainer.clientHeight) {
            return;
        }

        const {columns: perRow, size: cellSize} = this.getGrid();
        const itemKeys = Object.values(this.dynamicList.items);
        let i = itemKeys.length;

        while (--i >= 0) {
            const cache = this.renderCache[`a${itemKeys[i]}`];

            if (!cache) {
                continue; // Has not been rendered yet, so cannot be out by default
            }

            const groupOffset = this.dynamicList._offsets[itemKeys[i]];

            if (
                groupOffset > bottom
                || groupOffset + this.dynamicList._heights[itemKeys[i]] < top
            ) {
                continue; // The entire item is out of the reach
            }

            const group = this.getGroupById(itemKeys[i]);
            const offset = (group.l ? 64 : 0);
            const cells = cache.querySelectorAll('.data-block-view');

            for (let i = 0; i < cells.length; i++) {
                const cell = cells[i];

                if (this.cellInSelectArea(i, groupOffset, offset, perRow, cellSize, { top, right, bottom, left })) {
                    selectionManager.add_to_selection(cell.id);
                }
                else {
                    selectionManager.remove_from_selection(cell.id);
                    cell.classList.remove('ui-selected', 'ui-selecting');
                }
            }
        }
    }
}

class MegaTargetGallery extends MegaGallery {

    async setView() {
        if (super.setView() === false) {
            return false;
        }

        const handles = this.id === 'photos' ? MegaGallery.getCameraHandles()
            : this.subfolderMd ? M.getTreeHandles(this.id) : [this.id];
        let subs = [];

        if (self.fmdb) {
            await dbfetch.acquired(handles).catch(dump);
        }

        for (let i = handles.length; i--;) {
            const h = handles[i];
            const c = M.getChildren(h);

            if (c) {
                subs.push(...Object.keys(c));
            }
            else if (self.d) {
                console.warn(`Gallery cannot find folder ${h}`);
            }
        }

        const rubTree = array.to.object(M.getTreeHandles(M.RubbishID), true);

        subs = subs.filter(h => {
            const n = M.getNodeByHandle(h);

            return n
                && !n.t
                && !this.nodes[n.h]
                && !rubTree[h]
                && !rubTree[n.p]
                && !n.fv
                && M.isGalleryNode(n)
                && mega.sensitives.shouldShowNode(n);
        }).sort(this.sortByMtime.bind(this));

        for (const h of subs) {
            const n = M.getNodeByHandle(h);
            this.nodes[n.h] = this.setGroup(n)[0];
            M.v.push(n);
        }

        this.mergeYearGroup();
        this.filterMonthGroup();

        super.setViewAfter();
    }

    checkGalleryUpdate(n) {
        if (!M.isGalleryNode(n)) {
            return;
        }

        if (!M.v.length && n.p === M.currentdirid) {
            mega.ui.empty.clear();
        }

        if (pfid) {
            delay(`pfid_discovery:node_update${n.h}`, () => {
                if (M.currentdirid === n.p) {
                    if (this.nodes[n.h]) {
                        this.updateNodeDetails(n);
                    }
                    else {
                        this.addNodeToGroups(n);
                    }
                }
                else if (this.nodes[n.h]) {
                    this.removeNodeFromGroups(n);
                }
            });

            return;
        }

        if (!n.t) {
            const cameraTree = M.getTreeHandles(this.isDiscovery ? this.id : M.CameraId);
            const rubTree = M.getTreeHandles(M.RubbishID);

            if (!this.isDiscovery && M.SecondCameraId) {
                cameraTree.push(...M.getTreeHandles(M.SecondCameraId));
            }

            const isInCameraTree = cameraTree.includes(n.p);

            // Checking if this item in rubbish bin
            if (M.getTreeHandles(M.RubbishID).includes(n.p)) {
                this.removeNodeFromGroups(n);
            }
            // If it is target Camera folder and it is not in gallery view now add the node to gallery.
            else if (isInCameraTree && !this.nodes[n.h]) {
                this.addNodeToGroups(n);
            }
            // Checking if this item in rubbish bin
            else if (cameraTree && rubTree.includes(n.p)) {
                this.removeNodeFromGroups(n);
            }
            // If it is not target Camera folder but it is in gallery view now remove the node from gallery view.
            else if (!isInCameraTree && this.nodes[n.h]) {
                this.removeNodeFromGroups(n);
            }
            // Lets check this is name update
            else if (this.onpage && this.renderCache && this.nodes[n.h]) {
                this.updateNodeDetails(n);
            }
        }
    }
}

class MegaMediaTypeGallery extends MegaGallery {

    typeFilter(n, cameraTree) {
        if (!mega.gallery.sections[this.id]) {
            return false;
        }

        return mega.gallery.sections[this.id].filterFn(n, cameraTree);
    }

    async setView() {

        if (super.setView() === false) {
            return false;
        }

        const nodes = await mega.gallery.initialiseMediaNodes(this.typeFilter.bind(this));

        this.updNode = Object.create(null);

        // This sort is needed for building groups, do not remove
        nodes.sort(MegaGallery.sortFn);

        if (!Array.isArray(nodes)) {
            if (d) {
                console.timeEnd(`MegaGallery: ${this.id}`);
            }

            return;
        }

        for (var i = 0; i < nodes.length; i++) {
            var n = nodes[i];

            if (!this.nodes[n.h]) {
                this.nodes[n.h] = this.setGroup(n)[0];
            }
        }

        mega.gallery.fillMainView(this);

        this.mergeYearGroup();
        this.filterMonthGroup();

        super.setViewAfter();
    }

    checkGalleryUpdate(n) {
        const cameraTree = MegaGallery.getCameraHandles();

        if (!n.t && this.typeFilter(n, cameraTree)) {
            const ignoreHandles = array.to.object(
                [...M.getTreeHandles('shares'), ...M.getTreeHandles(M.RubbishID)],
                true
            );

            let toGallery = !ignoreHandles[n.p];

            if (this.id === 'favourites') {
                toGallery = toGallery && n.fav;
            }

            // If it is target is rubbish bin or shared folder and it is in gallery view delete the node from it.
            if (!toGallery && this.nodes[n.h]) {

                // If changed node is what currently viewing on slideshow and it's fav flag is removed, moving backwards
                if (this.dynamicList && this.onpage && sessionStorage.previewNode === n.h) {

                    const backItem = slideshow_steps().backward[0];

                    onIdle(() => {
                        slideshow(backItem, !backItem);
                    });
                }

                this.removeNodeFromGroups(n);
            }
            // If it is not target other folders and it is not in gallery view add the node to it.
            else if (toGallery && !this.nodes[n.h]) {
                this.addNodeToGroups(n);
            }
            // Lets check this is name update
            else if (this.onpage && this.renderCache && this.nodes[n.h]) {
                this.updateNodeDetails(n);

                if (mega.gallery.pendingFaBlocks[n.h] && n.fa.includes(':1*')) {
                    MegaGallery.addThumbnails(Object.values(mega.gallery.pendingFaBlocks[n.h]));
                    delete mega.gallery.pendingFaBlocks[n.h];
                }
            }

            delay('gallery.reset-media-counts', mega.gallery.resetMediaCounts.bind(null, M.v));
        }
    }
}

mega.gallery = Object.create(null);
mega.gallery.albumsRendered = false;
mega.gallery.publicSet = Object.create(null);
mega.gallery.titleControl = null;
mega.gallery.typeControl = null;
mega.gallery.periodControl = null;
mega.gallery.emptyBlock = null;
mega.gallery.lastModeSelected = 'a';
mega.gallery.pendingFaBlocks = {};
mega.gallery.pendingThumbBlocks = {};

/**
 * @TODO: Remove this check once we bump all browsers up to support this feature
 */
mega.gallery.hasWebAnimationsApi = typeof document.body.getAnimations === 'function';

Object.defineProperty(mega.gallery, 'albumsRendered', {
    get() {
        'use strict';
        return this._albumsRendered;
    },
    set(value) {
        'use strict';
        if (this._albumsRendered && value === false) {
            for (const id in this.albums.store) {
                const album = this.albums.store[id];

                if (album.cellEl) {
                    album.cellEl.dropBackground();
                }
            }
        }

        this._albumsRendered = value;
    }
});

Object.defineProperty(mega.gallery, 'nodeUpdated', {
    get() {
        'use strict';
        return this._nodeUpdated === undefined ? -0xFEEDFACE : this._nodeUpdated;
    },
    set(value) {
        'use strict';

        this._nodeUpdated = value;
    }
});

mega.gallery.secKeys = {
    cuphotos: 'camera-uploads-photos',
    cdphotos: 'cloud-drive-photos',
    cuimages: 'camera-uploads-images',
    cdimages: 'cloud-drive-images',
    cuvideos: 'camera-uploads-videos',
    cdvideos: 'cloud-drive-videos'
};

mega.gallery.fillMainView = (list, mapper) => {
    'use strict';

    if (list instanceof MegaGallery) {
        mapper = list.mainViewNodeMapper.bind(list);
        list = Object.keys(list.nodes);
    }
    const {length} = list;

    if (mapper) {
        list = list.map(mapper);
    }
    M.v = list.filter(Boolean);

    console.assert(M.v.length === length, 'check this... filtered invalid entries.');
};

mega.gallery.getNodeCache = h => {
    'use strict';
    return M.getNodeByHandle(h) || (mega.gallery.tmpFa && mega.gallery.tmpFa[h]) || undefined;
};

mega.gallery.hydrateSelection = (handles, quiet) => {
    'use strict';

    const hs = [];

    if (!quiet) {
        loadingDialog.show('hydrate-nodes');
    }

    for (let i = handles.length; i--;) {
        if (mega.gallery.getNodeCache(handles[i]) instanceof GalleryNode) {
            hs.push(handles[i]);
        }
    }

    if (!hs.length) {
        loadingDialog.hide('hydrate-nodes');
        return Promise.reject();
    }

    return dbfetch.node(hs).then(nodes => {
        const res = {};
        for (let i = nodes.length; i--;) {
            const n = mega.gallery.getNodeCache(nodes[i].h);

            // Fold the ufs-node into the row it stands for, so whoever holds the row gets it with no copy
            if (n instanceof GalleryNode) {
                Object.setPrototypeOf(Object.assign(n, nodes[i]), MegaNode.prototype);
            }
            res[nodes[i].h] = n;
        }
        return res;
    }).catch(dump).finally(() => quiet || loadingDialog.hide('hydrate-nodes'));
};

mega.gallery.hydrateSlideshow = (target, resume) => {
    'use strict';

    const n = typeof target === 'object' ? target : mega.gallery.getNodeCache(target);
    const h = mega.gallery.lnh = n && n.h || null;

    if (!h || !resume || !(n instanceof GalleryNode)) {
        return false;
    }

    const view = M.currentdirid;

    mega.gallery.hydrateSelection([h])
        .then(() => mega.gallery.lnh === h && M.getNodeByHandle(h) && M.currentdirid === view && resume(h)).catch(nop);

    return true;
};

mega.gallery.handleNodeRemoval = tryCatch((n) => {
    'use strict';

    if (M.albums) {
        mega.gallery.albums.onCDNodeRemove(n);
        mega.gallery.nodeUpdated = true;
    }
    else if (M.gallery) {
        mega.gallery.checkEveryGalleryDelete(n.h);
        mega.gallery.albums.onCDNodeRemove(n);
    }
    else {
        mega.gallery.nodeUpdated = true;
        mega.gallery.albumsRendered = false;
    }
});

/**
 * Checking if we want to see add to album option in the current viewing page
 * @returns {Boolean}
 */
mega.gallery.canShowAddToAlbum = () => {
    'use strict';

    const areas = {
        'shares': true,
        's4': true,
        [M.RubbishID]: true,
        [M.getNodeByHandle(M.BackupsId).p]: true
    };

    return !areas[M.currentrootid];
};

/**
     * Adding a loading icon to the cell
     * @param {HTMLElement} el DOM Element to add the loading icon to
     * @param {Boolean} isVideo Whether to attach loading icon as for a video or an image
     * @returns {void}
     */
mega.gallery.setShimmering = (el) => {
    'use strict';

    const img = el.querySelector('img');

    // Image is already loaded
    if (img && img.complete) {
        return;
    }

    el.classList.add('shimmer');

    if (mega.gallery.hasWebAnimationsApi) {
        requestAnimationFrame(() => {
            const anims = el.getAnimations();

            for (let i = 0; i < anims.length; i++) {
                anims[i].startTime = 0;
            }
        });
    }
};

/**
 * Removing the loading icon from the cell
 * @param {HTMLElement} el DOM Element to remove the loading icon from
 * @returns {void}
 */
mega.gallery.unsetShimmering = (el) => {
    'use strict';
    el.classList.remove('shimmer');
};

/**
 * Checking if the file is qualified to have a preview
 * @param {String|MegaNode|Object} n An ufs-node, or filename
 * @param {String} [ext] Optional filename extension
 * @returns {Number|String|Function|Boolean}
 */
mega.gallery.isPreviewable = (n, ext) => {
    'use strict';
    return (n instanceof GalleryNode ? M.isGalleryImage(n) : is_image3(n, ext)) || is_video(n);
};

mega.gallery.checkEveryGalleryUpdate = n => {

    'use strict';

    // If there is discovery under gallery it means user is on discovery page.
    // And if user move/delete the folder, let's just reset gallery.
    if (mega.gallery.discovery && mega.gallery.discovery.id === n.h) {

        mega.gallery.nodeUpdated = true;

        return galleryUI(n.h);
    }

    if (n.t && M.c[n.h]) {

        const childHandles = Object.keys(M.c[n.h]);

        for (let i = childHandles.length; i--;) {
            const n = mega.gallery.getNodeCache(childHandles[i]);

            if (n) {
                mega.gallery.checkEveryGalleryUpdate(n);
            }
        }

        return;
    }

    if (mega.gallery.discovery) {
        mega.gallery.discovery.checkGalleryUpdate(n);
    }

    const sectionKeys = Object.keys(mega.gallery.sections);

    for (let i = 0; i < sectionKeys.length; i++) {
        const key = sectionKeys[i];

        if (mega.gallery[key]) {
            mega.gallery[key].checkGalleryUpdate(n);
        }
    }
};

mega.gallery.checkEveryGalleryDelete = h => {

    'use strict';

    if (mega.gallery.discovery) {
        mega.gallery.discovery.removeNodeByHandle(h);
    }

    const sectionKeys = Object.keys(mega.gallery.sections);

    for (let i = 0; i < sectionKeys.length; i++) {
        const key = sectionKeys[i];

        if (mega.gallery[key]) {
            mega.gallery[key].removeNodeByHandle(h);
        }
    }
};

mega.gallery.handleNodeUpdate = tryCatch((n) => {
    'use strict';

    if (mega.gallery.tmpFa && !n.t) {

        n = M.d[n.h] || n;

        if (n.fa && n.s > 0 && ufsc.bitfield(n, fileext(n.name)) & (M.IS_VIDEO | M.IS_IMAGE)) {
            mega.gallery.tmpFa[n.h] = n;
        }
        else {
            delete mega.gallery.tmpFa[n.h];
        }
    }

    if (M.gallery) {
        mega.gallery.checkEveryGalleryUpdate(n);
        mega.gallery.albumsRendered = false;
    }
    else if (M.albums) {
        mega.gallery.albums.onCDNodeUpdate(n);
        mega.gallery.nodeUpdated = true;
    }
    else {
        mega.gallery.nodeUpdated = true;
        mega.gallery.albumsRendered = false;
    }
});

mega.gallery.clearMdView = () => {
    'use strict';
    mega.ui.secondaryNav.updateGalleryLayout(true);

    if (M.gallery) {
        $('.gallery-tabs-bl').addClass('hidden');
        mega.ui.secondaryNav.updateLayoutButton();

        assert(pfid);
        M.gallery = false;
    }
};

mega.gallery.resetAll = () => {
    'use strict';

    mega.gallery.modeBeforeReset = {};

    delete mega.gallery.discovery;

    const sectionKeys = Object.keys(mega.gallery.sections);

    for (let i = 0; i < sectionKeys.length; i++) {
        const key = sectionKeys[i];

        mega.gallery.modeBeforeReset[key] = mega.gallery[key] && mega.gallery[key].mode;

        if (mega.gallery[key]) {
            delete mega.gallery[key];
        }
    }

    mega.gallery.nodeUpdated = false;
};

mega.gallery.showEmpty = (type) => {
    'use strict';

    if (!mega.gallery.emptyBlock) {
        mega.gallery.emptyBlock = new GalleryEmptyBlock('.pm-main > .fm-right-files-block');
    }

    mega.gallery.emptyBlock.type = type;
    mega.gallery.emptyBlock.show();
};

/**
 * This is specifically a check for standard PNG/WEBP thumbnails.
 * Upon creation, thumnails for new PNG/GIF/SVG/WEBP are conveniently stored as PNG or WEBP files
 * @param {ArrayBuffer|Uint8Array} ab Image array buffer
 * @returns {Boolean}
 */
mega.gallery.arrayBufferContainsAlpha = (ab) => {
    'use strict';

    const fileData = webgl.identify(ab);

    if (!fileData || fileData.format !== 'PNG') {
        return false;
    }

    // The check is based on https://www.w3.org/TR/png/#table111
    // We know format field exists in the IHDR chunk. The chunk exists at
    // offset 8 +8 bytes (size, name) +8 (depth) & +9 (type)
    // So, if it is not type 4 or 6, that would mean alpha sample is not following RGB triple
    const transparentTypes = [4, 6];

    const abType = new DataView(ab.buffer || ab).getUint8(8 + 8 + 9);

    return transparentTypes.includes(abType);
};

/**
 * A method to make/load the thumbnails of specific size based on the list of handles provided
 * @param {Array} keys Handle+size key to fetch from local database or to generate.
 * Key example: `1P9hFJwb|w320` - handle is 1P9hFJwb, width 320px
 * @param {Function} [onLoad] Single image successful load callback
 * @param {Function} [onErr] Callback when a single image is failed to load
 * @returns {void}
 */
mega.gallery.generateSizedThumbnails = async(keys, onLoad, onErr) => {
    'use strict';

    const { dbLoading } = mega.gallery;

    if (!MegaGallery.workerBranch) {
        MegaGallery.workerBranch = await webgl.worker.attach();
    }

    if (dbLoading) {
        await dbLoading;
    }

    const { workerBranch } = MegaGallery;

    const isLocationCorrect = () => {
        if (pfid || M.isGalleryPage() || M.isAlbumsPage() || M.gallery) {
            return true;
        }

        console.log(`Cancelling the thumbnail request...`);
        return false;
    };

    const processBlob = (key, blob) => {
        webgl.readAsArrayBuffer(blob)
            .then((ab) => {
                ab.type = blob.type;
                if (isLocationCorrect()) {
                    onLoad(key, ab);
                }
                return mega.gallery.lru.set(key, ab);
            })
            .catch(dump);
    };

    const sizedThumbs = await mega.gallery.lru.bulkGet(keys).catch(dump) || false;
    const fetchTypes = [{}, {}];
    const faData = {};

    for (let i = 0; i < keys.length; i++) {
        if (!isLocationCorrect()) {
            return;
        }

        const key = keys[i];

        // Fetching already stored thumbnail
        if (sizedThumbs[key]) {
            onLoad(key, sizedThumbs[key]);
            continue;
        }

        const [fa, pxSize] = key.split('|w');
        const faBlocks = mega.gallery.pendingThumbBlocks[key];

        if (!faBlocks) {
            onErr(`Cannot work with blocks anymore for fa: ${fa}...`);
            continue;
        }

        const { node } = faBlocks[0];

        if (!node || !node.fa) {
            onErr(`The node ${node.h} either does not exist or is not a media file...`);
            continue;
        }

        const inThumbSize = pxSize <= MEGAImageElement.THUMBNAIL_SIZE;
        const ext = fileext(node.name || node, true, true);
        const type = inThumbSize || GalleryNodeBlock.allowsTransparent[ext] || ext === 'SVG' ? 0 : 1;

        faData[key] = {
            key,
            handle: node.h,
            byteSize: node.s,
            pxSize,
            inThumbSize,
            ext
        };

        fetchTypes[type][key] = node;
    }

    const isAbAvailable = ab => ab !== 0xDEAD && ab.byteLength > 0;

    const adjustBlobToConditions = async(key, thumbAB, type, size) => {
        let blob;

        const {
            handle,
            byteSize,
            inThumbSize,
            ext
        } = faData[key];

        // Checking if we can use the already received thumbAB, or we need to load the original
        if (
            byteSize < 8e6 // 8MB. The file size allows it to be fetched
            && (
                (!isAbAvailable(thumbAB) && type === 0) // Thumbnail is not available
                || (
                    !inThumbSize // Need bigger than the thumbnail
                    && mega.gallery.arrayBufferContainsAlpha(thumbAB) // AB contains transparent pixels
                    && GalleryNodeBlock.allowsTransparent[ext] // The image is designed to allow transparency
                )
            )
        ) {
            // The thumbnail and preview did not qualify for conditions, so original image must be fetched
            if (self.d) {
                console.warn(`adjustBlobToConditions: (down)loading original for ${handle}...`);
            }
            const original = await M.gfsfetch(handle, 0, -1).catch(dump);

            if (!isLocationCorrect()) {
                return;
            }

            if (original) {
                blob = await webgl.getDynamicThumbnail(original, {size, cIBitMap: 0}, workerBranch).catch(dump);
            }
        }

        return blob;
    };

    const processUint8 = async(ctx, key, thumbAB, type) => {
        if (!isLocationCorrect()) {
            return;
        }

        const abIsEmpty = !isAbAvailable(thumbAB);
        const {
            handle,
            pxSize
        } = faData[key];

        if (abIsEmpty && type === 1) { // Preview fetch is not successful
            api_getfileattr(
                { [key]: mega.gallery.getNodeCache(faData[key].handle) },
                0,
                (ctx1, key1, thumbAB1) => {
                    processUint8(ctx1, key1, thumbAB1, 0);
                }
            );

            onErr('The basic thumbnail image seems to be tainted...');
            return;
        }

        const size = parseInt(pxSize) | 0;

        let blob = await adjustBlobToConditions(key, thumbAB, type, size);

        if (!isLocationCorrect()) {
            return;
        }

        if (!blob && abIsEmpty) {
            console.warn('Could not fetch neither of the available image options...');
            return;
        }

        if (!blob) {
            blob = await webgl.getDynamicThumbnail(thumbAB.slice(0), size, workerBranch).catch(dump);

            if (!blob) {
                blob = new Blob([thumbAB], { type: 'image/webp' });

                if (!blob.size) {
                    blob = null;
                }
            }
        }

        if (!isLocationCorrect()) {
            return;
        }

        if (blob) {
            processBlob(key, blob);
        }
        else {
            onErr(`Could not generate dynamic thumbnail of ${size}px for ${handle}`);
        }
    };

    fetchTypes.forEach((nodes, type) => {
        if (!Object.keys(nodes).length) {
            return;
        }

        api_getfileattr(
            nodes,
            type,
            (ctx, key, thumbAB) => {
                processUint8(ctx, key, thumbAB, type);
            },
            (key) => {
                if (faData[key] && type) {
                    console.warn(`Could not receive preview image for ${key}, reverting back to thumbnail...`);

                    api_getfileattr(
                        { [key]: mega.gallery.getNodeCache(faData[key].handle) },
                        0,
                        (ctx1, key1, thumbAB1) => {
                            processUint8(ctx1, key1, thumbAB1, 0);
                        }
                    );
                }
            }
        );
    });
};

/**
 * Clearing the check, so the next time the DB will be re-requested
 */
mega.gallery.removeDbActionCache = () => {
    'use strict';
    mega.gallery.resetAll();
};

/**
 * @param {HTMLElement} menuNode The menu node to work with
 * @returns {Promise<void>}
 */
mega.gallery.updateMediaPath = async() => {
    'use strict';

    const { menuNode } = mega.ui.topmenu;

    if (!menuNode) {
        return;
    }

    if (!u_attr || pfid) {
        return;
    }

    const res = await mega.ccPrefs.getItem('web.locationPref.photos');

    if (typeof res !== 'string' || res.length === 0) {
        return;
    }

    const lnk = menuNode.querySelector('.media');

    if (lnk) {
        lnk.href = `/fm/${res}`;
        lnk.dataset.section = lnk.href;
        lnk.dataset.locationPref = res;
    }
};

async function galleryUI(id) {
    'use strict';

    if (self.d) {
        console.group(`Setting up gallery-view...`, M.currentdirid, id);
        console.time('gallery-ui');
    }

    loadingDialog.show('MegaGallery');

    if (mega.gallery.nodeUpdated) {
        mega.gallery.resetAll();
    }

    const $headerBlock = $('.gallery-tabs-bl', '#media-section-controls');
    let gallery = mega.gallery[M.currentdirid];

    $headerBlock.removeClass('hidden');
    $('#media-section-controls, #media-tabs', '.fm-right-files-block').removeClass('hidden');
    $('.fm-notification-block.new-feature-rewind-notification', '.fm-right-files-block').addClass('hidden');

    mega.ui.secondaryNav.hideBreadcrumb();
    mega.gallery.setTabs();

    if (!mega.gallery.typeControl) {
        mega.gallery.typeControl = new mega.gallery.GalleryTypeControl('.gallery-tabs-bl .gallery-section-title');
    }

    if (!mega.gallery.titleControl) {
        mega.gallery.titleControl = new mega.gallery.GalleryTitleControl('.gallery-tabs-bl .gallery-section-title');
    }

    if (!mega.gallery.sortmode) {
        const {n, d} = fmconfig.sortmodes && fmconfig.sortmodes.photos || {};

        mega.gallery.setSort(n, d > 0 ? 1 : -1);
    }

    M.sortmode = mega.gallery.sortmode;

    if (!mega.gallery.periodControl) {
        const parentNode = document.querySelector('#media-section-right-controls .gallery-section-tabs');

        mega.gallery.periodControl = new MegaTabGroup({
            slider: true,
            tabs: [{
                parentNode,
                text: l.gallery_years,
                tabid: 'y',
                componentClassname: 'mega-tab-option slider-tab gallery-tab-lnk gallery-tab-lnk-y',
                attr: {'data-folder': 'y'}
            }, {
                parentNode,
                text: l.gallery_months,
                tabid: 'm',
                componentClassname: 'mega-tab-option slider-tab gallery-tab-lnk gallery-tab-lnk-m',
                attr: {'data-folder': 'm'}
            }, {
                parentNode,
                text: l.gallery_all,
                tabid: 'a',
                componentClassname: 'mega-tab-option slider-tab gallery-tab-lnk gallery-tab-lnk-a',
                attr: {'data-folder': 'a'}
            }]
        });
    }

    $('.media-filter-reset', $headerBlock).rebind('click.galleryReset', () => {
        M.openFolder('photos');
        mega.gallery.titleControl.clearLocationPreference();
    });

    // cleanup existing (FM-side) MegaRender and such.
    M.v = [];
    $.selected = [];
    M.renderMain();
    delay.cancel('rmSetupUI');

    M.onTreeUIOpen(M.currentdirid);

    if (window.pfcol) {
        return mega.gallery.albums.initPublicAlbum();
    }

    if (pfid || M.gallery && !M.albums && !M.isGalleryPage()) {
        id = !id || typeof id !== 'string' ? M.currentdirid : id;
        if (id.startsWith('device-centre/')) {
            id = id.split('/')[2];
            mega.devices.ui.handleAddBtnVisibility();
        }
        $('.view-links', '.gallery-tabs-bl').removeClass('hidden');
    }
    else {
        $('.view-links', '.gallery-tabs-bl').addClass('hidden');
    }

    // This keeps the banner persistent when navigating from Recents to Gallery
    $('.fm-right-files-block').addClass('visible-notification');

    const section = mega.gallery.sections[M.currentdirid];
    const $mdProhibited = $([
        '.media-tabs',
        '.gallery-section-title *'
    ].join(','), '.fm-right-files-block');

    const rightSectionControls = document.getElementById('media-section-right-controls');
    if (id) {
        rightSectionControls.classList.add('wrap');
    }
    else {
        rightSectionControls.classList.remove('wrap');
    }
    // This is media discovery
    if (id) {
        if (!pfid) {
            mega.gallery.reporter.report(false, 'MD');
        }

        if (!M.getNodeByHandle(id) || M.getNodeRoot(id) === M.RubbishID) {

            M.openFolder(M.RootID);

            return loadingDialog.hide('MegaGallery');
        }

        mega.gallery.titleControl.title = M.getNodeByHandle(id).name;
        mega.gallery.titleControl.icon = 'images';
        mega.gallery.titleControl.isClickable = false;
        mega.gallery.titleControl.addTooltipToTitle();

        gallery = mega.gallery.discovery;
        $mdProhibited.addClass('hidden');
    }
    else if (section) {
        mega.gallery.titleControl.filterSection = M.currentdirid;
        mega.gallery.titleControl.title = section.title;
        mega.gallery.titleControl.icon = section.icon;
        mega.gallery.titleControl.removeTooltipFromTitle();
        mega.gallery.titleControl.toggleHighlight(M.currentdirid);
        mega.gallery.typeControl.updateTitle(section.root);
        $mdProhibited.removeClass('hidden');
    }

    if (!gallery) {
        if (!pfid) {
            await M.getCameraUploads().catch(nop);
        }

        if (id) {
            gallery = mega.gallery.discovery = new MegaTargetGallery(id);
        }
        else if (section) {
            gallery = mega.gallery[M.currentdirid] = new MegaMediaTypeGallery();
        }
    }

    if (gallery.id === 'favourites') {
        gallery.galleryBlock.classList.add('gallery-type-fav');
    }
    else {
        gallery.galleryBlock.classList.remove('gallery-type-fav');
    }

    gallery.setView().catch(dump).finally(() => {

        if (mega.gallery.modeBeforeReset && mega.gallery.modeBeforeReset[M.currentdirid]) {

            gallery.mode = mega.gallery.modeBeforeReset[M.currentdirid];
            mega.gallery.modeBeforeReset[M.currentdirid] = null;
        }

        gallery.setMode(gallery.mode || 'a', 2);
        gallery.render(true, true);
        gallery.bindEvents();

        loadingDialog.hide('MegaGallery');

        if (self.d) {
            console.timeEnd('gallery-ui');
            console.groupEnd();
        }

        if (M.v.length) {
            mega.ui.empty.clear();
        }

        mega.gallery.resetMediaCounts(M.v);

        if (id) {
            onIdle(fmtopUI);
        }
    });
}

mega.gallery.setSort = (n, d) => {
    'use strict';

    const fn = n === 'mtime' ? M.sortByModTimeFn2() : M.sortByMediaTsFn();

    mega.gallery.sortmode = {n: n === 'mtime' ? n : 'mts', d};
    MegaGallery.sortFn = (a, b) => fn(a, b, d);
};

mega.gallery.doSortTimeline = (n, d) => {
    'use strict';

    const gallery = mega.gallery.discovery || mega.gallery[M.currentdirid];

    if (gallery) {
        gallery.dropDynamicList();
    }

    mega.gallery.setSort(n, d);
    M.sortmode = mega.gallery.sortmode;
    fmsortmode('photos', M.sortmode.n, d);
    mega.gallery.resetAll();
    M.openFolder(M.currentdirid, true).catch(dump);
};

lazy(mega.gallery, 'sortCols', () => {
    'use strict';
    return freeze({mts: {viewed: true}, timeMd: {viewed: true}});
});

/**
 * @param {GalleryNodeBlock[]} nodeBlocks Array of objects encapsulating setThumb and node
 * @returns {void}
 */
MegaGallery.addThumbnails = (nodeBlocks) => {
    'use strict';

    if (!GalleryNodeBlock.thumbCache) {
        GalleryNodeBlock.thumbCache = Object.create(null);
    }

    const keys = [];
    const thumbBlocks = {};
    const { pendingFaBlocks, pendingThumbBlocks } = mega.gallery;
    const hydrateHandles = [];
    const hydrateBlocks = [];

    for (let i = 0; i < nodeBlocks.length; i++) {

        if (!nodeBlocks[i].node) {
            continue;
        }

        nodeBlocks[i].node = mega.gallery.getNodeCache(nodeBlocks[i].node.h) || nodeBlocks[i].node;

        const { h, fa } = nodeBlocks[i].node;

        // An index row carries no fa to fetch a thumbnail by, so it waits for the ufs-node below
        if (nodeBlocks[i].node instanceof GalleryNode) {
            hydrateHandles.push(h);
            hydrateBlocks.push(nodeBlocks[i]);
            continue;
        }

        /**
         * The element width to fetch with relation to dpx
         */
        const width = parseInt(nodeBlocks[i].el.clientWidth) | 0;
        const key = MegaGallery.getCacheKey(fa, width);

        // In case fa is not arrived yet, placing the node to the buffer
        if (!fa) {
            if (!pendingFaBlocks[h]) {
                pendingFaBlocks[h] = Object.create(null);
            }

            pendingFaBlocks[h][width] = nodeBlocks[i];
            continue;
        }
        else if (width <= MEGAImageElement.THUMBNAIL_SIZE) {
            const urlCache = thumbnails.get(fa);

            if (urlCache) {
                nodeBlocks[i].setThumb(urlCache, fa);
            }
            else if (thumbBlocks[h]) {
                thumbBlocks[h].push(nodeBlocks[i]);
            }
            else {
                thumbBlocks[h] = [nodeBlocks[i]];
            }
            continue;
        }

        if (GalleryNodeBlock.thumbCache[key]) {
            nodeBlocks[i].setThumb(GalleryNodeBlock.thumbCache[key], fa);
            continue;
        }

        if (!keys.includes(key)) {
            keys.push(key);
        }

        if (pendingThumbBlocks[key]) {
            pendingThumbBlocks[key].push(nodeBlocks[i]);
        }
        else {
            pendingThumbBlocks[key] = [nodeBlocks[i]];
        }

        // Stretch the image when loading
        if (nodeBlocks[i].thumb) {
            nodeBlocks[i].thumb.classList.add('w-full');
        }
    }

    if (hydrateHandles.length) {
        mega.gallery.hydrateSelection(hydrateHandles, true).then((hydrated = []) => {
            MegaGallery.addThumbnails(hydrateBlocks.filter(({node}) => hydrated[node.h]));
        }).catch(dump);
    }

    // Checking if there are any re-usable thumbnails available
    const thumbHandles = Object.keys(thumbBlocks);

    if (thumbHandles.length) {
        fm_thumbnails(
            'standalone',
            thumbHandles.map(mega.gallery.getNodeCache),
            ({ h, fa }) => {
                for (let i = 0; i < thumbBlocks[h].length; i++) {
                    thumbBlocks[h][i].setThumb(thumbnails.get(fa), fa);
                }
            }
        );
    }

    // All nodes are in pending state, no need to proceed
    if (!keys.length) {
        return;
    }

    mega.gallery.generateSizedThumbnails(
        keys,
        (key, arrayBuffer) => {
            // The image has been applied already
            if (!pendingThumbBlocks[key]) {
                return;
            }
            const weAreOnGallery = pfid || M.isGalleryPage() || M.isAlbumsPage() || M.gallery;

            if (d) {
                console.assert(weAreOnGallery, `This should not be running!`);
            }

            if (GalleryNodeBlock.thumbCache[key]) {
                for (let i = 0; i < pendingThumbBlocks[key].length; i++) {
                    pendingThumbBlocks[key][i]
                        .setThumb(GalleryNodeBlock.thumbCache[key], pendingThumbBlocks[key][i].node.fa);
                }

                delete pendingThumbBlocks[key];
                return;
            }

            if (weAreOnGallery) {
                const url = mObjectURL([arrayBuffer], arrayBuffer.type || 'image/jpeg');

                if (pendingThumbBlocks[key]) {
                    for (let i = 0; i < pendingThumbBlocks[key].length; i++) {
                        pendingThumbBlocks[key][i].setThumb(url, pendingThumbBlocks[key][i].node.fa);
                    }

                    delete pendingThumbBlocks[key];
                }

                if (!GalleryNodeBlock.thumbCache[key]) {
                    GalleryNodeBlock.thumbCache[key] = url;

                    const cachedKeys = Object.keys(GalleryNodeBlock.thumbCache);

                    if (cachedKeys.length > GalleryNodeBlock.thumbCacheSize) {
                        GalleryNodeBlock.revokeThumb(cachedKeys[0]);
                    }
                }
            }
            else {
                delete pendingThumbBlocks[key];
            }
        },
        (err) => {
            console.warn(`Cannot make thumbnail(s). Error: ${err}`);
        }
    );
};

MegaGallery.revokeThumbs = () => {
    'use strict';

    if (!GalleryNodeBlock.thumbCache) {
        return;
    }

    const keys = Object.keys(GalleryNodeBlock.thumbCache);

    for (let i = 0; i < keys.length; i++) {
        URL.revokeObjectURL(GalleryNodeBlock.thumbCache[keys[i]]);
    }

    GalleryNodeBlock.thumbCache = Object.create(null);
};

MegaGallery.getCacheKey = (prefix, width) => {
    'use strict';
    return width ? `${prefix}|w${parseInt(width)}` : prefix;
};

MegaGallery.handleIntersect = tryCatch((entries, gallery) => {
    'use strict';

    const toFetchAttributes = [];

    for (let i = 0; i < entries.length; i++) {
        const { isIntersecting, target: { nodeBlock } } = entries[i];

        if (!nodeBlock) {
            console.assert(false, 'MegaGallery.handleIntersect: nodeBlock not available.');
            continue;
        }

        if (isIntersecting) {
            if (!nodeBlock.isRendered) {
                nodeBlock.fill(gallery.mode);
                toFetchAttributes.push(nodeBlock);
            }

            if (Array.isArray($.selected) && $.selected.includes(nodeBlock.node.h)) {
                nodeBlock.el.classList.add('ui-selected');
            }

            if (gallery.blockSizeObserver) {
                gallery.blockSizeObserver.observe(nodeBlock.el);
            }
        }
        else if (gallery.blockSizeObserver) {
            gallery.blockSizeObserver.unobserve(nodeBlock.el);
        }
    }

    if (toFetchAttributes.length) {
        MegaGallery.addThumbnails(toFetchAttributes);
    }
});

MegaGallery.handleResize = SoonFc(200, (entries) => {
    'use strict';

    const toFetchAttributes = [];
    const fill = tryCatch((entry) => {
        const {contentRect, target: {nodeBlock}, target: {nodeBlock: {thumb}}} = entry;

        if (contentRect.width > thumb.naturalWidth) {
            toFetchAttributes.push(nodeBlock);
        }
    });

    for (let i = 0; i < entries.length; i++) {

        fill(entries[i]);
    }

    if (toFetchAttributes.length) {
        MegaGallery.addThumbnails(toFetchAttributes);
    }
});

lazy(mega.gallery, 'dbLoading', () => {
    'use strict';

    return LRUMegaDexie.create('gallery_thumbs', 200)
        .then((db) => {
            mega.gallery.lru = db;
        })
        .catch(dump)
        .finally(() => {
            delete mega.gallery.dbLoading;
        });
});

lazy(mega.gallery, 'sections', () => {
    'use strict';

    return {
        photos: {
            path: 'photos',
            icon: 'photos',
            root: 'photos',
            filterFn: (n) => M.isGalleryNode(n),
            title: l.gallery_all_locations
        },
        [mega.gallery.secKeys.cuphotos]: {
            path: mega.gallery.secKeys.cuphotos,
            icon: 'photos',
            root: 'photos',
            filterFn: (n, cameraTree) => M.isGalleryNode(n) && cameraTree && cameraTree.includes(n.p),
            title: l.gallery_camera_uploads
        },
        [mega.gallery.secKeys.cdphotos]: {
            path: mega.gallery.secKeys.cdphotos,
            icon: 'photos',
            root: 'photos',
            filterFn: (n, cameraTree) => M.isGalleryNode(n) && (!cameraTree || !cameraTree.includes(n.p)),
            title: l.gallery_from_cloud_drive
        },
        images: {
            path: 'images',
            icon: 'images',
            root: 'images',
            filterFn: n => M.isGalleryImage(n),
            title: l.gallery_all_locations
        },
        [mega.gallery.secKeys.cuimages]: {
            path: mega.gallery.secKeys.cuimages,
            icon: 'images',
            root: 'images',
            filterFn: (n, cameraTree) => cameraTree && cameraTree.includes(n.p) && M.isGalleryImage(n),
            title: l.gallery_camera_uploads
        },
        [mega.gallery.secKeys.cdimages]: {
            path: mega.gallery.secKeys.cdimages,
            icon: 'images',
            root: 'images',
            filterFn: (n, cameraTree) => (!cameraTree || !cameraTree.includes(n.p)) && M.isGalleryImage(n),
            title: l.gallery_from_cloud_drive
        },
        videos: {
            path: 'videos',
            icon: 'videos',
            root: 'videos',
            filterFn: n => M.isGalleryVideo(n),
            title: l.gallery_all_locations
        },
        [mega.gallery.secKeys.cuvideos]: {
            path: mega.gallery.secKeys.cuvideos,
            icon: 'videos',
            root: 'videos',
            filterFn: (n, cameraTree) => cameraTree && cameraTree.includes(n.p) && M.isGalleryVideo(n),
            title: l.gallery_camera_uploads
        },
        [mega.gallery.secKeys.cdvideos]: {
            path: mega.gallery.secKeys.cdvideos,
            icon: 'videos',
            root: 'videos',
            filterFn: (n, cameraTree) => (!cameraTree || !cameraTree.includes(n.p)) && M.isGalleryVideo(n),
            title: l.gallery_from_cloud_drive
        }
    };
});

lazy(mega.gallery, 'reporter', () => {
    'use strict';

    const intervals = {
        MD: {
            initEvt: 99900,
            favEvt: 99757,
            marks: [
                [10, 99753], // This timeout value is also being used for Fav reporter
                [30, 99754],
                [60, 99755],
                [180, 99756]
            ]
        },
        Album: {
            marks: [
                [10, 99931],
                [30, 99932],
                [60, 99933],
                [180, 99934]
            ]
        }
    };

    /**
     * The number to qualify as a favourite
     * @type {Number}
     */
    const timesOver = 3;

    const statsStorageKey = 'regularPageStats';

    /**
     * This one prevents events from sending same requests multiple times when leaving and coming back to the tab
     * or accidentally doubling events
     * @type {Number[]}
     */
    let passedSessionMarks = [];
    let sessionTimer = null;
    let favTimer = null;

    let fmStats = null;
    let disposeVisibilityChange = null;

    const fillStats = () => new Promise((resolve) => {
        if (fmStats !== null) {
            resolve(true);
            return;
        }

        M.getPersistentData(statsStorageKey).then((stats) => {
            if (stats) {
                fmStats = stats;
            }

            resolve(true);
        }).catch(() => {
            resolve(false);
        });
    });

    return {
        runId: 0,
        sameRun(runId) {
            return runId === this.runId && document.visibilityState !== 'hidden';
        },
        /**
         * @param {Boolean} isCarryOn Whether to carry on the paused session or not (e.g. when visibility changes)
         * @param {String} pageKey The page key to use for the reporting
         * @returns {void}
         */
        report(isCarryOn, pageKey) {
            const { initEvt, marks, favEvt } = intervals[pageKey];

            if (!isCarryOn && initEvt) {
                eventlog(initEvt);

                // We need to stop the previously initialised reporter's run if any
                if (this.runId) {
                    this.stop();
                }
            }

            this.runId = Date.now();
            const { runId } = this;

            disposeVisibilityChange = MComponent.listen(
                document,
                'visibilitychange',
                () => {
                    if (document.visibilityState === 'visible' && this.runId === runId) {
                        this.report(true, pageKey);
                    }
                }
            );

            sessionTimer = this.reportSessionMarks(marks[0][0], 0, runId, pageKey);

            if (favEvt) {
                favTimer = this.processSectionFavourite(runId, pageKey);
            }

            mBroadcaster.once('pagechange', () => {
                this.stop();
            });
        },
        /**
         * Sending time marks if the session time is surpassing a specific value
         * @param {Number} timeout
         * @param {Number} diff Timeout to the next mark
         * @param {Number} runId Current report run id to check
         * @param {String} pageKey The page key to use for the reporting
         */
        reportSessionMarks(timeout, diff, runId, pageKey) {
            const { marks } = intervals[pageKey];
            const eventIndex = marks.findIndex(([to]) => to === timeout);
            const timer = tSleep(timeout - diff);

            timer.then(
                () => {
                    if (!this.sameRun(runId)) {
                        sessionTimer = null;
                        return;
                    }

                    if (!passedSessionMarks.includes(timeout)) {
                        passedSessionMarks.push(timeout);

                        delay(
                            `gallery_stat_${marks[eventIndex][1]}`,
                            eventlog.bind(null, marks[eventIndex][1], `Session mark: ${pageKey} | ${timeout}s`)
                        );
                    }

                    const nextIndex = eventIndex + 1;
                    if (marks[nextIndex]) {
                        sessionTimer = this.reportSessionMarks(marks[nextIndex][0], timeout, runId, pageKey);
                    }
                    else {
                        sessionTimer = null;
                    }
                }
            );

            return timer;
        },
        /**
         * Report if user visited a specific section/page more than timesOver times
         * @param {Number} runId Current report run id to check
         * @param {String} pageKey The page key to use for the reporting
         */
        processSectionFavourite(runId, pageKey) {
            const { marks, favEvt } = intervals[pageKey];
            const timer = tSleep(marks[0][0]);

            timer.then(() => {
                if (!this.sameRun(runId)) {
                    favTimer = null;
                    return;
                }

                fillStats().then((status) => {
                    if (!status) {
                        fmStats = [];
                    }

                    let section = fmStats.find(({ name }) => name === pageKey);

                    if (section) {
                        section.count++;
                    }
                    else {
                        section = { name: pageKey, count: 1, reported: false };
                        fmStats.push(section);
                    }

                    if (!section.reported) {
                        if (section.count >= timesOver) {
                            section.reported = true;
                            delay(
                                `gallery_stat_${favEvt}`,
                                eventlog.bind(null, favEvt, `${pageKey} has been visited ${section.count} times`)
                            );
                        }

                        M.setPersistentData(statsStorageKey, fmStats).catch(() => {
                            console.error('Cannot save stats - the storage is most likely full...');
                        });
                    }
                });
            });

            return timer;
        },
        stop() {
            if (typeof disposeVisibilityChange === 'function') {
                disposeVisibilityChange();
            }

            this.runId = 0;
            passedSessionMarks = [];

            if (sessionTimer) {
                sessionTimer.abort();
            }

            if (favTimer) {
                favTimer.abort();
            }
        }
    };
});

lazy(mega.gallery, 'setTabs', () => {
    'use strict';

    /**
     * @param {0|1} section 0 - Media, 1 - Albums
     * @returns {void}
     */
    return (section = 0) => {
        let tabs = mega.gallery.mediaControl;

        if (!tabs) {
            const tabClasses = 'py-3 px-6';
            const container = document.querySelector('#media-tabs');
            tabs = new MTabs();

            container.prepend(tabs.el);

            tabs.el.classList.add('media-tabs', 'px-6', 'justify-start');
            tabs.tabs = [
                {
                    label: l.photos_timeline,
                    click: () => {
                        let loc = 'photos';
                        const { titleControl: tc } = mega.gallery;

                        if (tc && tc.mediaLink && tc.mediaLink.dataset.locationPref) {
                            loc = tc.mediaLink.dataset.locationPref;
                        }

                        loadSubPage(`fm/${loc}`);
                        mega.gallery.appendAppBanner(container);
                    },
                    classes: tabClasses
                },
                {
                    label: l.albums,
                    click: () => {
                        loadSubPage('fm/albums');

                        const banner = document.getElementById('media-banner');
                        if (banner) {
                            banner.parentNode.removeChild(banner);
                        }
                    },
                    classes: tabClasses
                }
            ];

            mega.gallery.mediaControl = tabs;

            if (!section) {
                mega.gallery.appendAppBanner(container);
            }
        }

        tabs.activeTab = section;
    };
});

lazy(mega.gallery, 'resetMediaCounts', () => {
    'use strict';

    /**
     * @param {MegaNode[]} [nodes] The nodes to use for count
     * @returns {void}
     */
    return () => {
        if (mega.ui.secondaryNav.cardComponent) {
            mega.ui.secondaryNav.cardComponent.update();
        }
    };
});

/**
 * @param {Function} [filterFn] Filter funtion to run against the nodes
 * @returns {MegaNode[]}
 */
mega.gallery.initialiseMediaNodes = async(filterFn) => {
    'use strict';

    const cameraTree = MegaGallery.getCameraHandles();
    let mNodes;

    if (fmdb && !fmdb.crashed && mega.loadReport.mode !== 2 && !mega.gallery.tmpFa) {

        mNodes = await dbfetch.media();
        const tmpFa = Object.create(null);

        for (let i = 0; i < mNodes.length; i++) {
            const row = mNodes[i];
            const n = M.d[row.h];
            if (n && n.mts === undefined) {
                n.mts = row.mts;
            }
            mNodes[i] = tmpFa[row.h] = n || row;
        }

        mega.gallery.tmpFa = tmpFa;
    }
    else if (mega.gallery.tmpFa) {
        mNodes = Object.values(mega.gallery.tmpFa);
    }
    else {
        mNodes = Object.values(M.d);
    }

    return mNodes.filter(n => n.s && mega.gallery.allowedInMedia(n, filterFn, cameraTree));
};

mega.gallery.allowedInMedia = (n, filterFn, ctree) => {
    'use strict';

    // Handed over by whoever is running a whole listing through this, so it is gathered but once
    const cameraTree = ctree || MegaGallery.getCameraHandles();

    if (!mega.gallery.cdTree) {
        mega.gallery.cdTree = freeze(array.to.object(M.getTreeHandles(M.RootID), true));
        queueMicrotask(() => {
            delete mega.gallery.cdTree;
        });
    }

    return mega.gallery.cdTree[n.p] && M.isGalleryNode(n)
        && mega.sensitives.shouldShowNode(n)
        && (!filterFn || filterFn(n, cameraTree));
};

mega.gallery.appendAppBanner = target => {
    'use strict';

    const timeout = 120 * 24 * 60 * 60; // 120 days
    const qr = `${staticpath}images/mega/go-qr.png`;
    const banner = target.querySelector('#media-banner');

    if (banner) {
        banner.parentNode.removeChild(banner);
    }

    /**
     * @param {HTMLElement} target DOM node to attach to
     * @param {*} configKey Config key to use for refusal storage
     * @param {*} title Banner title
     * @param {*} txt Banner text
     * @param {*} btnTxt Banner action btn text
     * @param {*} onClick Banner action
     * @returns {void}
     */
    const renderBanner = (target, configKey, title, txt, btnTxt, onClick) => {
        const refused = mega.config.get(configKey) | 0;

        if (refused && (refused + timeout) * 1000 > Date.now()) {
            return;
        }

        const banner = mCreateElement(
            'div',
            {
                class: 'transition-max-h max-h-0 overflow-y-hidden',
                id: 'media-banner'
            }
        );

        target.append(banner);

        const titleEl = mCreateElement('div', { class: 'heading' });
        titleEl.textContent = title;

        const txtEl = mCreateElement('div', { class: 'hint pt-1' });
        txtEl.textContent = txt;

        const card = mCreateElement('div', { class: 'flex flex-row items-center gap-6 p-6' }, banner);
        const main = mCreateElement('div', { class: 'flex-1 flex flex-row items-center gap-3' }, card);
        const platform = mCreateElement('div', { class: 'platform flex flex-row items-center gap-2' });
        const actions = mCreateElement('div', { class: 'flex flex-row items-center gap-3 white-space-nowrap' }, card);

        mCreateElement('i', { class: 'sprite-fm-mono icon-mobile' }, platform);
        platform.append(l.cu_banner_platform);
        mCreateElement('img', { class: 'qr', src: qr }, main);
        mCreateElement('div', { class: 'flex-1 flex flex-column gap-1' }, [platform, titleEl, txtEl], main);

        MegaButton.factory({
            parentNode: actions,
            text: btnTxt,
            componentClassname: 'secondary fat',
            onClick
        });

        MegaInteractable.factory({
            parentNode: actions,
            type: 'icon',
            icon: 'sprite-fm-mono icon-dialog-close-thin cursor-pointer',
            onClick: () => {
                mega.config.set(configKey, Date.now() / 1000 >>> 0);
                banner.classList.remove('max-h-100');
            }
        });

        banner.classList.add('max-h-100');
    };

    if (!pfid && !M.CameraId) {
        renderBanner(target, 'cudlh', l.cu_banner_heading, l.cu_banner_scan, l.get_the_app, () => {
            const steps = [l.cu_how_andr_p1, l.cu_how_andr_p2, l.cu_how_andr_p3, l.cu_how_andr_p4, l.cu_how_andr_p5];
            const list = mCreateElement('ol', { class: 'flex-1' });

            for (let i = 0; i < steps.length; i++) {
                const txt = escapeHTML(steps[i]).replace('[B]', '<b>').replace('[/B]', '</b>');

                mCreateElement('li', null, [parseHTML(txt)], list);
            }

            const footer = mCreateElement('div', { class: 'flex flex-row-reverse gap-2' });

            MegaButton.factory({
                parentNode: footer,
                text: l.ok_button,
                componentClassname: 'normal'
            }).on('click.remove', () => {
                mega.ui.sheet.hide();
            });

            MegaButton.factory({
                parentNode: footer,
                text: l.copy_app_link,
                componentClassname: 'secondary',
                onClick: () => copyToClipboard('https://mega.nz/go', l[7677])
            });

            const options = {
                name: 'how-to-cu',
                title: l.cu_dialog_title,
                subtitle: l.cu_dialog_scan,
                contents: [mCreateElement('div', { class: 'flex flex-row' }, [
                    mCreateElement('img', { class: 'qr', src: qr }),
                    list
                ])],
                showClose: true,
                footer: {
                    slot: [footer]
                }
            };
            mega.ui.sheet.show(options);
        });
    }
};
