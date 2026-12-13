mBroadcaster.once('startMega', () => {
    'use strict';

    const provider = 1; // CJ (one for now...)
    const validPeriod = 86400 * 30; // event ID valid for 30 days (in seconds)

    const parse = tryCatch((v) => JSON.parse(v), false);

    /**
     * Promote sessionStorage entries to localStorage once the user has consented to analytics.
     * No-op if none of the keys are set in sessionStorage.
     *
     * @param {...string} keys sessionStorage keys to promote.
     * @returns {void}
     */
    const toLocalStorage = (...keys) => {
        if (!keys.some((k) => sessionStorage[k])) {
            return;
        }
        if ('csp' in window) {
            csp.init().then(() => {
                // @todo shall we force showing the dialog, when the user may previously dismissed granting 'analyze'?..
                if (csp.has('analyze')) {
                    for (const key of keys) {
                        if (sessionStorage[key]) {
                            localStorage[key] = sessionStorage[key];
                            delete sessionStorage[key];
                        }
                    }
                }
            });
        }
        else if (d) {
            console.warn('CSP unexpectedly not available');
        }
    };

    for (const type of ['uTagUTM', 'uTagMTM']) {
        if (window[type]) {
            sessionStorage[type] = JSON.stringify({
                ts: unixtime(),
                tags: window[type],
            });
        }
    }

    toLocalStorage('uTagUTM', 'uTagMTM');

    for (const type of ['uTagUTM', 'uTagMTM']) {
        const storage = localStorage[type] ? localStorage : sessionStorage;
        if (storage[type]) {
            const tag = parse(storage[type]);

            if (!tag || !tag.ts || unixtime() - tag.ts > 86400 * 90) {
                delete storage[type];
            }
        }
    }

    /**
     * Try to get the event from web storage. If the event doesn't exist or
     * is older than the valid period, return null.
     *
     * @returns {object|null} event object or null if not valid.
     */
    const getEvent = () => {
        const storage = localStorage.eAff ? localStorage : sessionStorage;

        let event = storage.eAff;
        if (!event) {
            return null;
        }

        event = parse(event);
        if (!event || !event.provider || !event.id) {
            delete storage.eAff; // Remove the unexpected
            return null;
        }

        // If date exists check expiry
        if (event.ts && Math.floor(Date.now() / 1000) - event.ts > validPeriod) {
            // Remove expired event data
            delete storage.eAff;
            return null;
        }

        return event;
    };

    /**
     * Clear the event from local and session storage.
     *
     * @returns {void}
     */
    const clearEvent = () => {
        delete sessionStorage.eAff;
        delete localStorage.eAff;
    };

    // Initialise the cookie settings ahead of signing in, doing it meanwhile may prompt to reconfigure them.
    const gdata = parse(sessionStorage.gAdsAttr || localStorage.gAdsAttr);
    const adCookies = gdata && gdata.obref && 'csp' in window && csp.init().catch(dump);

    /**
     * Save the event to the user's attribute, then clear the stored value from storage.
     *
     * @param {object} eAff External affiliate object
     *
     * @returns {void}
     */
    const setAttr = () => {

        const eAff = getEvent();

        if (eAff) {
            const attr = `${eAff.ts},${eAff.provider},${eAff.id}`;

            mega.attr.set2(null, 'eaffid', attr, mega.attr.PRIVATE_UNENCRYPTED, true).then(clearEvent).catch(nop);
        }

        // gAds attr setting
        if (gdata && typeof gdata === 'object') {
            gdata.ts = gdata.gclts;
            delete gdata.gclts;

            Promise.resolve(adCookies).then(() => {

                // obref is only sent while advertising cookies are accepted.
                if (!(adCookies && csp.has('ad'))) {
                    delete gdata.obref;
                }

                return mega.attr.set2(null, 'etrac', JSON.stringify(gdata), mega.attr.PRIVATE_UNENCRYPTED, true);
            }).then(() => {
                delete sessionStorage.gAdsAttr;
                delete localStorage.gAdsAttr;
            }).catch(nop);
        }
    };

    const dropObref = async() => {

        // Our own action packets do not refresh u_attr, ^!etrac may have been written since 'ug'.
        delete u_attr['^!etrac'];

        const etrac = parse(await mega.attr.get(u_handle, 'etrac', mega.attr.PRIVATE_UNENCRYPTED, true));

        if (etrac && etrac.obref) {

            delete etrac.obref;

            await mega.attr.set2(null, 'etrac', JSON.stringify(etrac), mega.attr.PRIVATE_UNENCRYPTED, true);
        }
    };

    mBroadcaster.addListener('csp:settingsSaved', () => u_handle && !csp.has('ad') && dropObref().catch(nop));

    if (sessionStorage.cjevent) {
        sessionStorage.eAff = JSON.stringify({
            provider,
            ts: unixtime(),
            id: sessionStorage.cjevent
        });
        delete sessionStorage.cjevent;

        toLocalStorage('eAff');
    }

    toLocalStorage('gAdsAttr');

    if (!u_type) {
        mBroadcaster.once('login2', () => {
            setAttr();
        });
    }
    else {
        setAttr();

        // ^!csp as given by 'ug', 8 = advertising cookies.
        // not calling csp.init to avoid showing cookie dialog to every user unnecessarily.
        if (!gdata && Object(parse(u_attr['^!etrac'])).obref && !(u_attr['^!csp'] & 8)) {
            dropObref().catch(nop);
        }
    }
});
