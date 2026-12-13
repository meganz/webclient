/** @property mega.ui.mNodeFilter */
lazy(mega.ui, 'mNodeFilter', () => {
    'use strict';

    // DOM caches
    let $fmFilterChipsWrapper;
    let $resetFilterChips;

    // For modified date calculation, use today's date
    const today = new Date();
    const currentYearStart = new Date(today.getFullYear(), 0, 1);
    const lastYearStart = new Date(today.getFullYear() - 1, 0, 1);
    const lastYearEnd =  new Date(today.getFullYear() - 1, 11, 31, 23, 59, 59);

    const selectedFilters = {
        value: 0,
        data: null
    };

    // Available filters
    const filters = {
        type: {
            title: l.filter_chip_type,
            selection: false,
            eid: 99941,
            shouldShow() {
                if (M.albums || M.onDeviceCenter && mega.devices.ui.getRenderSection() === 'device-centre-folders') {
                    return false;
                }
                return !['shares', 'out-shares', 'file-requests'].includes(M.currentdirid) &&
                    M.currentCustomView.subType !== 'container';
            },
            match(n) {
                if (n.t) {
                    if (this.selection.includes('bucket')) {
                        return M.getS4NodeType(n) === 'bucket';
                    }
                    return this.selection.includes('folder') && M.getS4NodeType(n) !== 'bucket';
                }

                const fext = fileext(n.name, false, true);
                if (!fext) {
                    return false;
                }

                if (this.selection.includes('other')) {
                    if (!this.types) {
                        this.types = this.menu.map(e => e.data).filter(Boolean).flat();
                    }
                    return !ext[fext] || !this.types.includes(ext[fext][0]);
                }

                return ext[fext] && this.selection.includes(ext[fext][0]);
            },
            menu: [
                {
                    icon: 'folder-thin-outline',
                    label: l.filter_chip_type_folder,
                    data: ['folder'],
                    eid: 99950,
                    chipLabel: l.filtered_chip_folder,
                },
                {
                    icon: 'image-01-thin-outline',
                    label: l.filter_chip_type_images,
                    data: ['image'],
                    eid: 99943,
                    chipLabel: l.filtered_chip_image,
                },
                {
                    icon: 'film-thin',
                    label: l.filter_chip_type_video,
                    data: ['video'],
                    eid: 99946,
                    chipLabel: l.filtered_chip_video,
                },
                {
                    icon: 'mic-thin-outline',
                    label: l.filter_chip_type_audio,
                    data: ['audio'],
                    eid: 99945,
                    chipLabel: l.filtered_chip_audio,
                },
                {
                    icon: 'file-text-thin-outline',
                    label: l.filter_chip_type_documents,
                    data: ['word', 'open-office', 'text'],
                    eid: 99944,
                    chipLabel: l.filtered_chip_documents,
                },
                {
                    icon: 'pdf-thin-outline',
                    label: l.filter_chip_type_pdf,
                    data: ['pdf'],
                    eid: 99947,
                    chipLabel: l.filtered_chip_pdf,
                },
                {
                    icon: 'play-square-thin-outline',
                    label: l.filter_chip_type_presentation,
                    data: ['powerpoint'],
                    eid: 99948,
                    chipLabel: l.filtered_chip_presentation,
                },
                {
                    icon: 'file-spreadsheet-thin-outline',
                    label: l.filter_chip_type_spreadsheets,
                    data: ['spreadsheet', 'excel'],
                    eid: 99949,
                    chipLabel: l.filtered_chip_spreadsheets,
                },
                {
                    icon: 'file-02-thin-outline',
                    label: l.filter_chip_type_other,
                    data: ['other'],
                    eid: 99951,
                    chipLabel: l.filtered_chip_other,
                },
            ]
        },

        mtime: {
            title: l.filter_chip_mdate,
            selection: false,
            eid: 99953,
            shouldShow() {
                if (M.albums || M.onDeviceCenter && mega.devices.ui.getRenderSection() === 'device-centre-folders') {
                    return false;
                }
                return !['shares', 'out-shares', 'file-requests'].includes(M.currentdirid) &&
                    M.currentCustomView.subType !== 'container';
            },
            match(n) {
                if (n.t) {
                    return false;
                }
                const nodeMtime = (n.mtime || n.ts) * 1000;

                // Date range
                if (this.selection && this.selection.min && this.selection.max) {
                    return nodeMtime >= this.selection.min && nodeMtime <= this.selection.max;
                }

                return this.selection < 0 ? nodeMtime < currentYearStart : nodeMtime >= this.selection;
            },
            menu: [
                {
                    eid: 99957,
                    label: l.filter_chip_mdate_today,
                    get data() {
                        // Set hours to 12am today
                        return new Date().setHours(0, 0 ,0 ,0);
                    },
                    chipLabel: l.filtered_chip_mtime_today,
                },
                {
                    eid: 99958,
                    label: l.filter_chip_mdate_seven,
                    get data() {
                        return new Date().setDate(today.getDate() - 7);
                    },
                    chipLabel: l.filtered_chip_mtime_seven,
                },
                {
                    eid: 99959,
                    label: l.filter_chip_mdate_thirty,
                    get data() {
                        return new Date().setDate(today.getDate() - 30);
                    },
                    chipLabel: l.filtered_chip_mtime_thirty,
                },
                {
                    eid: 99960,
                    label: l.filter_chip_mdate_year,
                    get data() {
                        return currentYearStart;
                    },
                    chipLabel: l.filtered_chip_mtime_year,
                },
                {
                    eid: 99961,
                    label: l.filter_chip_mdate_older,
                    get data() {
                        return -1;
                    },
                    chipLabel: l.filtered_chip_mtime_older
                }
            ]
        },

        dateadded: {
            title: l['17445'],
            selection: false,
            eid: 500018,
            shouldShow() {
                return !M.isAlbumsPage(2);
            },
            match(n) {

                const nodeAddedTime = n.ts * 1000;

                // Date range
                if (this.selection && this.selection.min && this.selection.max) {
                    return nodeAddedTime >= this.selection.min && nodeAddedTime <= this.selection.max;
                }

                return this.selection < 0 ? nodeAddedTime < currentYearStart : nodeAddedTime >= this.selection;
            },
            menu: [
                {
                    eid: 99995,
                    label: l.filter_chip_mdate_today,
                    get data() {
                        // Set hours to 12am today
                        return new Date().setHours(0, 0 ,0 ,0);
                    },
                    chipLabel: l.filtered_chip_date_today,
                },
                {
                    eid: 500013,
                    label: l.filter_chip_mdate_seven,
                    get data() {
                        return new Date().setDate(today.getDate() - 7);
                    },
                    chipLabel: l.filtered_chip_date_seven,
                },
                {
                    eid: 500014,
                    label: l.filter_chip_mdate_thirty,
                    get data() {
                        return new Date().setDate(today.getDate() - 30);
                    },
                    chipLabel: l.filtered_chip_date_thirty,
                },
                {
                    eid: 500015,
                    label: l.filter_chip_mdate_year,
                    get data() {
                        return currentYearStart;
                    },
                    chipLabel: l.filtered_chip_date_year,
                },
                {
                    eid: 500016,
                    label: l.filter_chip_mdate_older,
                    get data() {
                        return -1;
                    },
                    chipLabel: l.filtered_chip_date_older,
                }
            ]
        },

        location: {
            title: l['17818'],
            selection: false,
            eid: 99979,
            shouldShow() {
                return !!M.search
                    && !folderlink
                    && !$('button.search-chip', '.searcher-wrapper').length
                    && !['shares', 'out-shares', 'file-requests'].includes(M.currentdirid);
            },
            match(n) {

                // Get root dir name (or handle) e.g. what M.currentrootid would give if in a specific area
                const root = M.getNodeRoot(n.h);

                if (this.selection.includes(mega.devices.rootId)) {

                    // Building the device folder tree is "expensive",  reuse it only for this filtering pass
                    if (!this.dcMatch) {
                        this.dcMatch = mega.devices.ui.getSearchFilterFn();
                        queueMicrotask(() => {
                            this.dcMatch = false;
                        });
                    }

                    if (this.dcMatch(n)) {
                        return true;
                    }
                }

                // Match nodes in Cloud Drive, Favourites, Rubbish bin, Incoming shares,
                // or Outgoing shares (NB: Outgoing shares (includes the external links - for now)
                if ((this.selection.includes('cloud') && root === M.RootID) ||
                    (this.selection.includes('favourites') && n.fav) ||
                    (this.selection.includes('rubbish') && root === M.RubbishID) ||
                    (this.selection.includes('incoming') && root === 'shares') ||
                    (this.selection.includes('outgoing') && M.su[n.h]) ||
                    (this.selection.includes('s4') && M.getNodeRoot(n.h) === 's4')
                ) {

                    return true;
                }

                // Match recently created (not exactly the same list as fm/recents, could potentially use
                // getRecentActionsList() but it's not loaded before searching so n.recent is not populated)
                if (this.selection.includes('recents')) {

                    const currentTimestamp = unixtime();
                    const recentsThreshold = currentTimestamp - (60 * 60 * 24 * 7 * 12);    // 12 weeks (3 months)

                    // If the created timestamp is more than x weeks ago, include it
                    if (n.ts >= recentsThreshold) {
                        return true;
                    }
                }

                return false;
            },
            menu: [
                {
                    icon: 'mega-thin-solid',
                    label: l.all_mega,
                    data: null,
                    chipLabel: l.filtered_chip_all_mega,
                    eid: 99980
                },
                {
                    icon: 'cloud-drive',
                    label: l['164'],
                    data: ['cloud'],
                    chipLabel: l.filtered_chip_cloud,
                    eid: 99981
                },
                {
                    icon: 'devices-thin-outline',
                    label: l.device_centre,
                    data: [mega.devices.rootId],
                    chipLabel: l.filtered_device_centre,
                    eid: 501442
                },
                {
                    icon: 'recents-filled',
                    label: l['20141'],
                    data: ['recents'],
                    chipLabel: l.filtered_chip_recents,
                    eid: 99982
                },
                {
                    icon: 'favourite-filled',
                    label: l.gallery_favourites,
                    data: ['favourites'],
                    chipLabel: l.filtered_chip_faves,
                    eid: 99983
                },
                {
                    icon: 'bin-filled',
                    label: l['168'],
                    data: ['rubbish'],
                    chipLabel: l.filtered_chip_bin,
                    eid: 99985
                },
                {
                    icon: 'folder-incoming-share',
                    label: l['5542'],
                    data: ['incoming'],
                    chipLabel: l.filtered_chip_inshare,
                    eid: 99986
                },
                {
                    icon: 'folder-outgoing-share',
                    label: l['5543'],
                    data: ['outgoing'],
                    chipLabel: l.filtered_chip_outshare,
                    eid: 99987
                },
                {
                    icon: 'bucket-triangle-thin-outline',
                    label: l.obj_storage,
                    data: ['s4'],
                    chipLabel: l.filtered_chip_s4,
                    eid: 99987
                }
            ]
        },

        datetaken: {
            title: l.date_taken,
            selection: false,
            shouldShow() {
                return M.isAlbumsPage(2);
            },
            match(n) {
                return filters.dateadded.match.call(this, {ts: M.getNodeMediaTs(n) / 1000});
            },
            menu: [
                {
                    label: l.filter_chip_mdate_today,
                    get data() {
                        return new Date().setHours(0, 0, 0, 0);
                    },
                    chipLabel: l.filtered_chip_taken_today
                },
                {
                    label: l.filter_chip_mdate_seven,
                    get data() {
                        return new Date().setDate(today.getDate() - 7);
                    },
                    chipLabel: l.filtered_chip_taken_seven
                },
                {
                    label: l.filter_chip_mdate_thirty,
                    get data() {
                        return new Date().setDate(today.getDate() - 30);
                    },
                    chipLabel: l.filtered_chip_taken_thirty
                },
                {
                    label: l.filter_chip_mdate_year,
                    get data() {
                        return currentYearStart;
                    },
                    chipLabel: l.filtered_chip_taken_year
                },
                {
                    label: l.filter_chip_mdate_older,
                    get data() {
                        return -1;
                    },
                    chipLabel: l.filtered_chip_taken_older
                }
            ]
        }
    };
    if (u_attr && u_attr.s4) {
        filters.type.menu.splice(-1, 0, {
            icon: 'bucket-objects-thin-outline',
            label: l.filter_chip_type_buckets,
            data: ['bucket'],
            eid: 501134,
            chipLabel: l.filtered_chip_buckets
        });
    }
    Object.setPrototypeOf(filters, null);

    /**
     * The filter chip dropdown component
     * @extends MMenuSelect
     */
    class FilterChip extends MMenuSelect {

        /**
         * Create a FilterChip.
         * @param {String} name static filter identifier.
         * @param {String} ctxPrefix the context of where the filter chips are used (e.g. 'fm', 'dc')
         *                           the HTML classes should match this prefix
         * @param {jQuery} $chipsWrapper - jQuery object, points to the filter chip container
         * @param {Object} filters - Contains the info, labels, and event handlers for each filter
         * @param {Object} selectedFilters - Wrapper to hold the currently selected option bitfield
         */
        constructor(name, ctxPrefix, $chipsWrapper, filters, selectedFilters) {
            super(null, ['hide-radio-on']);

            this.filters = filters;

            this.selectedFilters = selectedFilters || { value: 0, data: null };
            this.$filterChipsWrapper = $chipsWrapper;
            this.$qMarkTooltipTemplate = $('.tooltip-question-mark-template', this.$filterChipsWrapper);
            this.$selectedMarkTemplate = $('.selected-mark-template', this.$filterChipsWrapper);
            this.$element = $(`.${ctxPrefix}-filter-chip-${name}`, this.$filterChipsWrapper);
            this.$text = $(`.${ctxPrefix}-filter-chip-button-text`, this.$element);

            this.$filterChips = $(`.${ctxPrefix}-filter-chips`, this.$filterChipsWrapper);
            this.$resetFilterChips = $(`.${ctxPrefix}-filter-reset`, this.$filterChips);

            Object.defineProperty(this, 'name', {value: name});
            Object.defineProperty(this, 'ident', {value: 1 << Object.keys(this.filters).indexOf(name)});
            Object.defineProperty(this, 'ctx', {value: this.filters[name]});

            const head = mCreateElement('div', { 'class': 'filter-title-block' }, [
                mCreateElement('div', { 'class': 'filter-title-text' }, [document.createTextNode(this.ctx.title)]),
            ]);
            this.clearButton = new MegaButton({
                parentNode: head,
                type: 'text',
                componentClassname: 'filter-clear underline-offset-4 hidden',
                text: l.filter_chip_clear,
                onClick: () => {
                    this.onItemSelect(this.selectedIndex);
                }
            });
            this.el.prepend(head);
            this.el.classList.add('filter-chip-drop');

            // @todo make this 'click' still optional for our purpose in MMenuSelect(?)
            for (let i = this.ctx.menu.length; i--;) {
                this.ctx.menu[i].click = nop;
            }
            this.options = this.ctx.menu;
            this.selectedIndex = -1;

            const position = () => {
                let {x, bottom, width} = this.$element.get(0).getBoundingClientRect();
                bottom += 9;
                if (document.body.classList.contains('rtl')) {
                    x += width;
                }
                if (this.isShowing) {
                    this.setPositionByCoordinates(x, bottom);
                }
                else {
                    this.show(x, bottom);
                }
            };
            this.$element.rebind(`click.filterByType${name}`, () => {
                if (this.ctx.eid) {
                    eventlog(this.ctx.eid);
                }

                position();

                // If no item has been selected yet, reset to the default state
                if (this.selectedIndex === -1) {
                    this.$text.text(this.ctx.title);
                    this.$element.removeClass('selected');
                }
                if (name === 'location') {
                    $('a .icon-devices-thin-outline', this.el).parent()
                        .toggleClass('hidden', !mega.devices.ui.hasDevices);
                }
                if (name === 'type' && u_attr && u_attr.s4) {
                    if (M.search || M.currentdirid === 'public-links' || M.currentdirid === 'faves') {
                        $('a .icon-bucket-objects-thin-outline', this.el).parent().removeClass('hidden');
                    }
                    else {
                        $('a .icon-bucket-objects-thin-outline', this.el).parent().addClass('hidden');
                    }
                }
            });

            if (document.body.classList.contains('rtl')) {
                window.addEventListener('resize', SoonFc(90, () => {
                    if (this.isShowing) {
                        position();
                    }
                }));
            }

            const handleResetBy = tryCatch(() => {
                this.resetToDefault();
                if (M.search) {
                    pushHistoryState(true, {
                        ...history.state,
                        searchFilters: null
                    });
                }
            });
            this.$resetFilterChips.rebind(`click.resetFilterBy${name}`, handleResetBy);
            handleResetBy();
        }

        /**
         * Sets the options for the filter chip and updates the checkmark for each option.
         * @param {Array} list - The list of options
         */
        set options(list) {
            super.options = list;

            for (let i = 0; i < this._options.length; i++) {
                const $checkmark = this.$selectedMarkTemplate.clone();
                $checkmark.removeClass('selected-mark-template hidden');
                $(this._options[i].el).safeAppend($checkmark.prop('outerHTML'));
            }
        }

        /**
         * Resets the filter to its default state.
         *
         * @returns {undefined}
         */
        resetToDefault() {
            this.selectedIndex = -1;

            for (let i = 0; i < this._options.length; i++) {
                this._options[i].deselectItem();
                this._options[i].el.classList.remove('selected');
            }

            this.selectedFilters.value &= ~this.ident;
            this.selectedFilters.data = null;

            this.ctx.selection = false;
            this.$text.text(this.ctx.title);
            this.$element.removeClass('selected');

            if (!this.selectedFilters.value) {
                this.$resetFilterChips.addClass('hidden');
            }

            if (this.ctx.shouldShow) {

                this.$element.toggleClass('hidden', !this.ctx.shouldShow());
            }
            this.clearButton.hide();
        }

        /**
         * Handles the selection of an item.
         * @param {number} index - The index of the selected item.
         * @param {Object} item - The selected item object.
         * @param {Function} clickFn - Onclick function, not used here.
         * @param {Boolean} [preventReload] - Prevents reload after selection.
         *
         * @returns {undefined}
         */
        onItemSelect(index, item, clickFn, preventReload) {

            if (index === this.selectedIndex) {
                this.resetToDefault();
                if (M.search) {
                    const {state} = history;
                    tryCatch(() => {
                        if (state.searchFilters && state.searchFilters[this.name]) {
                            const newState = {
                                ...state,
                                searchFilters: {
                                    ...state.searchFilters,
                                    [this.name]: null,
                                    value: selectedFilters.value
                                }
                            };

                            if (Object.keys(newState.searchFilters).length === 0) {
                                delete newState.searchFilters;
                            }

                            pushHistoryState(true, newState);
                        }
                    })();
                }
                if (!preventReload) {
                    if (folderlink && String(M.currentdirid).startsWith('search/')) {
                        M.fmSearchNodes(M.currentdirid.replace('search/', ''));
                    }
                    else {
                        M.openFolder(M.currentdirid, true);
                    }
                }
                if (this.autoDismiss) {
                    this.hide(true);
                }
                return;
            }

            if (item) {
                item.el.classList.add('selected');

                for (let i = 0; i < this._options.length; i++) {
                    if (item.el !== this._options[i].el) {
                        this._options[i].deselectItem();
                        this._options[i].el.classList.remove('selected');
                    }
                }

            }

            this.selectedIndex = index;

            if (this.autoDismiss) {
                this.hide(true);
            }

            const entry = this.ctx.menu[index];
            if (entry.eid) {
                eventlog(entry.eid, JSON.stringify([1, !!pfid | 0, M.getPath(M.currentdirid).length]));
            }
            this.ctx.selection = entry.data;

            this.selectedFilters.value |= this.ident;
            this.selectedFilters.data = freeze({ name: this.name, index });
            this.$text.text(this.ctx.menu[index].chipLabel || this.ctx.menu[index].label);
            this.$element.addClass('selected');
            this.$resetFilterChips.removeClass('hidden');
            tryCatch(() => {
                if (history.state.searchString) {
                    const baseSearchFilters = history.state.searchFilters || Object.create(null);
                    pushHistoryState(true, {
                        ...history.state,
                        searchFilters: {
                            ...baseSearchFilters,
                            [this.name]: {
                                data: freeze({ index, }),
                            },
                            value: this.selectedFilters.value
                        }
                    });
                }
            })();

            // @todo instead of going all through openFolder() we may want to filterBy(search|parent) + renderMain()
            if (!preventReload) {
                const isSearch = String(M.currentdirid).startsWith('search/');

                if (folderlink && isSearch) {
                    M.fmSearchNodes(M.currentdirid.replace('search/', ''));
                }
                else {
                    M.openFolder(M.currentdirid, true);
                }

                if (isSearch) {
                    mega.ui.searchbar.reinitiateSearchTerm();
                }
            }
            this.clearButton.show();
        }
    }

    // Public API.
    return freeze({
        /**
         * The Filter Chip Component, to be used in other modules
         */
        FilterChipComponent: FilterChip,
        /**
         * Sets up the chips, checking the current page and initializing the type filter chip if applicable.
         * @param {Object} overloadedFilters An optional object containing filters to overload the default selections.
         *
         * @returns {undefined}
         */
        initSearchFilter(overloadedFilters) {
            const $searchCount = $('.fm-search-count', '.fm-right-files-block .fm-right-header');
            overloadedFilters = overloadedFilters || Object.create(null);
            $fmFilterChipsWrapper = $('.fm-filter-chips-wrapper', '.fm-right-files-block');
            $resetFilterChips = $('.fm-filter-reset', $fmFilterChipsWrapper);

            $fmFilterChipsWrapper.removeClass('hidden');

            for (const name in filters) {
                const ctx = filters[name];

                if (!ctx.component) {
                    const selectedFiltersToUse = overloadedFilters[name] || selectedFilters;
                    ctx.component = new FilterChip(name, 'fm', $fmFilterChipsWrapper, filters, selectedFiltersToUse);
                }
                else if (overloadedFilters[name]) {
                    ctx.component.show(-1000, -1000); // render offscreen. will get hidden by the click
                    const {index} = overloadedFilters[name].data;
                    const i = ctx.component._options[index];
                    ctx.component.onItemSelect(index, i, null, true);
                }
            }

            tryCatch(() => {
                if (Object.keys(overloadedFilters).length !== 0) {
                    const toSet = Object.keys(overloadedFilters)
                        .reduce((acc, c) => {
                            if (c === 'value') {
                                acc.value = overloadedFilters[c];
                                return acc;
                            }
                            if (overloadedFilters[c]) {
                                acc.data = { name: c, ...overloadedFilters[c].data };
                            }
                            return acc;
                        }, { data: null, value: 0 });
                    mega.ui.mNodeFilter.selectedFilters.value = toSet.value;
                    mega.ui.mNodeFilter.selectedFilters.data = toSet.data;
                    pushHistoryState(true, {
                        ...history.state,
                        searchFilters: overloadedFilters
                    });
                }
            })();

            $resetFilterChips.rebind('click.resetFilters', () => {
                if (String(M.currentdirid).startsWith('search/')) {
                    const search = $('.topbar-searcher', $(pmlayout));
                    const chipBtn = $('button.search-chip', search);
                    const location = mega.ui.searchbar.locationFn(chipBtn.length && chipBtn.attr('data-location'));

                    const term = $.trim($('.js-filesearcher', search).val());

                    M.v = M.getFilterBy(M.getFilterBySearchFn(term, location));
                    M.appendSearchDevices(term);
                    M.renderMain();

                    mega.ui.searchbar.reinitiateSearchTerm();
                    M.updateSearchCount({target: $searchCount});
                }
                else {
                    M.openFolder(M.currentdirid, true);
                }
            });
        },
        filters,
        match(n) {

            if (n.name && n.p !== 'contacts' && !(n.s4 && M.getS4NodeType(n) === 'container')) {

                for (const name in filters) {
                    const ctx = filters[name];

                    if (ctx.selection && !ctx.match(n)) {

                        return false;
                    }
                }

                return true;
            }

            return false;
        },
        resetFilterSelections(stash) {

            if (!stash) {

                for (const name in filters) {
                    const ctx = filters[name];

                    if (ctx.component) {
                        ctx.component.resetToDefault();
                    }
                }
            }

            const hidden = !this.viewEnabled;

            if (hidden) {
                $fmFilterChipsWrapper =
                    $fmFilterChipsWrapper || $('.fm-filter-chips-wrapper', '.fm-right-files-block');
                $fmFilterChipsWrapper.addClass('hidden');
            }
            else {
                this.initSearchFilter();
            }

            if (M.search && !stash && window.history && history.state && history.state.searchFilters) {
                this.reapplyFilterSelections(history.state.searchFilters);
            }
        },
        get selectedFilters() {
            return selectedFilters;
        },
        get viewEnabled() {
            return !(M.gallery
                || M.chat
                || M.currentrootid === 's4' && !['container', 'bucket'].includes(M.currentCustomView.subType)
                || String(M.currentdirid).startsWith('user-management')
                || pfcol
                || mega.devices.ui.getRenderSection() === 'device-centre-devices');
        },
        reapplyFilterSelections(filterSelections) {
            this.initSearchFilter(filterSelections);
        },
    });
});
