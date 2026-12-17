/**
 * Common functionality for both the Pro pages (Step 1 and Step 2). Some functions e.g.
 * getProPlanName() and getPaymentGatewayName() may be used from other places not just the Pro pages.
 */
var pro = {

    /** An array of the possible membership plans from the API */
    membershipPlans: [],
    conversionRate: 0,
    businessPlanData: null,     // Business plan data from the API

    lastLoginStatus: -99, // a var to store the user login status when prices feteched

    /** The last payment provider ID used */
    lastPaymentProviderId: null,

    /* Constants for the array indexes of the membership plans (these are from the API 'utqa' response) */
    UTQA_RES_INDEX_ID: 0,
    UTQA_RES_INDEX_ACCOUNTLEVEL: 1,
    UTQA_RES_INDEX_STORAGE: 2,
    UTQA_RES_INDEX_TRANSFER: 3,
    UTQA_RES_INDEX_MONTHS: 4,
    UTQA_RES_INDEX_PRICE: 5,
    UTQA_RES_INDEX_CURRENCY: 6,
    UTQA_RES_INDEX_MONTHLYBASEPRICE: 7,
    UTQA_RES_INDEX_LOCALPRICE: 8,
    UTQA_RES_INDEX_LOCALPRICECURRENCY: 9,
    UTQA_RES_INDEX_LOCALPRICECURRENCYSAVE: 10,
    UTQA_RES_INDEX_ITEMNUM: 11,
    //
    //
    // These slots are used by flexi, documentation needed for correct naming
    //
    //
    UTQA_RES_INDEX_EXTRAS: 16,

    /* Constants for special Pro levels */
    ACCOUNT_LEVEL_STARTER: 11,
    ACCOUNT_LEVEL_BASIC: 12,
    ACCOUNT_LEVEL_ESSENTIAL: 13,
    ACCOUNT_LEVEL_PRO_LITE: 4,
    ACCOUNT_LEVEL_PRO_I: 1,
    ACCOUNT_LEVEL_PRO_II: 2,
    ACCOUNT_LEVEL_PRO_III: 3,
    ACCOUNT_LEVEL_PRO_FLEXI: 101,
    ACCOUNT_LEVEL_BUSINESS: 100,

    /* Account levels for features. If new combinations are added, please make the order in the name alphabetical */
    ACCOUNT_LEVEL_FEATURE: 99999,
    ACCOUNT_LEVEL_FEATURE_VPN: 100000,  // VPN
    ACCOUNT_LEVEL_FEATURE_PWM: 100001,  // Password Manager
    ACCOUNT_LEVEL_FEATURE_P_V: 100002,  // Combination of VPN and Password Manager

    /* Account statuses for Business and Pro Flexi accounts */
    ACCOUNT_STATUS_EXPIRED: -1,
    ACCOUNT_STATUS_ENABLED: 1,
    ACCOUNT_STATUS_GRACE_PERIOD: 2,

    /* Number of bytes for conversion, as we recieve GB for plans, and use bytes for sizing */
    BYTES_PER_GB: 1024 * 1024 * 1024,
    BYTES_PER_TB: 1024 * 1024 * 1024 * 1024,

    // If storage amount cannot be found for an achivement, fall back to using 5 GB
    ACH_FALLBACK_GB: 5,

    // Plans that have a single duration. {key: planAccountLevel, value: durationAvailable}
    singleDurationPlans: null,

    bfStandalone: null,

    blockPlans: null,

    taxInfo: null,

    taxCountry: null,

    anyDiscount: false,

    usedDiscountCode: null,

    // Ignore discounts of less that 2%
    minimumAcknowledgedDiscount: 2,

    membershipPlansCacheStale: false,

    // Set while the plans are scanned, see setLocalCurrency; false when EUR is all that is quoted
    localCurrency: false,

    // Resolved on first read, see the displayEuro accessors below
    _displayEuro: null,

    /**
     * Off by default so prices stay local; held in sessionStorage so propay inherits the choice.
     * @returns {Boolean} True while euro prices are on display.
     */
    get displayEuro() {
        'use strict';

        if (this._displayEuro === null) {
            this._displayEuro = sessionStorage.getItem('pro.displayEuro') === '1';
        }

        return this._displayEuro;
    },

    /**
     * @param {Boolean} euro Whether to display euro prices rather than local ones.
     */
    set displayEuro(euro) {
        'use strict';

        this._displayEuro = !!euro;
        sessionStorage.setItem('pro.displayEuro', this._displayEuro ? '1' : '0');
    },

    /**
     * Determines if a Business or Pro Flexi account is expired or in grace period
     * @param {Number} accountStatus The account status e.g. from u_attr.b.s (Business) or u_attr.pf.s (Pro Flexi)
     * @returns {Boolean} Returns true if the account is expired or in grace period
     */
    isExpiredOrInGracePeriod: function(accountStatus) {
        'use strict';

        return [this.ACCOUNT_STATUS_EXPIRED, this.ACCOUNT_STATUS_GRACE_PERIOD].includes(accountStatus);
    },

    applyDevSettings() {

        'use strict';

        // Avoid checking localStorage repeatedly if dev options are not enabled
        const allowLocal = localStorage.blockLocal !== '1';
        const blockFreeTrial = localStorage.blockFreeTrial
            && new Set(localStorage.blockFreeTrial.split(',').map(n => +n));
        const blockSpecificPlans = localStorage.blockSpecificPlans && JSON.parse(localStorage.blockSpecificPlans);

        if (!allowLocal) {
            pro.localCurrency = false;
        }

        pro.membershipPlans = pro.membershipPlans.map((plan) => {
            if (!allowLocal) {
                plan[pro.UTQA_RES_INDEX_LOCALPRICE] = null;
                plan[pro.UTQA_RES_INDEX_LOCALPRICECURRENCY] = null;
                plan[pro.UTQA_RES_INDEX_LOCALPRICECURRENCYSAVE] = null;
            }

            if (pro.blockPlans && pro.blockPlans.has(plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL])) {
                return null;
            }

            if (blockFreeTrial && blockFreeTrial.has(plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL])) {
                plan[pro.UTQA_RES_INDEX_EXTRAS].trial = false;
            }

            if (blockSpecificPlans
                && (blockSpecificPlans[plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL]] === plan[pro.UTQA_RES_INDEX_MONTHS])) {
                return null;
            }

            return plan;

        }).filter(p => p);
    },

    /**
     * Records the currency a plan is quoted in alongside EUR, so the pricing page does not rescan.
     * A local currency of EUR is the same offer twice over, so there is still no choice.
     *
     * @param {Array} plan Plan as stored in pro.membershipPlans.
     * @returns {void}
     */
    setLocalCurrency(plan) {
        'use strict';

        const currency = plan[pro.UTQA_RES_INDEX_LOCALPRICECURRENCY];

        if (!pro.localCurrency && currency && currency !== 'EUR'
            && plan[pro.UTQA_RES_INDEX_PRICE]
            && plan[pro.UTQA_RES_INDEX_LOCALPRICE]) {

            pro.localCurrency = currency;
        }
    },

    resetCaching() {
        'use strict';
        pro.localCurrency = false;
        pro.singleDurationPlans = Object.create(null);
        pro.planSearch.reset();
        pro.anyDiscount = false;
        pro.planObjects.reset();
    },

    divideAllBy100(obj, excl) {
        'use strict';
        if (!obj || obj.dividedBy100) {
            return obj;
        }

        excl = excl || [];

        for (const key of Object.keys(obj)) {
            if (!excl.includes(key)) {
                obj[key] /= 100;
            }
        }

        obj.dividedBy100 = true;

        return obj;
    },

    /**
     * Prices a Pro Flexi activation for the account's current usage: the base plan plus enough
     * blocks to cover the larger of the storage and transfer overage, at that overage's own block
     * rate; a tie is 'both', at the storage rate. Summed from the API's own prices, exact - they can carry
     * fractions of a cent, and the card and the sale round where they show or send.
     * @param {Object} usage Bytes used now: {storage, transfer}.
     * @param {Object} rates The plan's utqa sections {base, storage, transfer}: sizes in GB (s, t),
     *     prices in cents (p with tax, pn before tax, lp / lpn local).
     * @param {Boolean} taxed Whether tax applies (pro.taxInfo), so pn is the pre-tax price.
     * @returns {Object|false} false when neither usage is over the base; otherwise
     *     {overage: 'storage'|'transfer'|'both', blocks: {storage, transfer}, usedBytes, baseBytes, extraBytes,
     *     quota: {storage, transfer}, euro: {base, extra, net, tax, gross}, local: {base, extra, net, tax,
     *     gross}} - blocks over the base for each usage, sizes in bytes, amounts in currency units, base
     *     and extra before tax.
     */
    calcFlexiActivation(usage, rates, taxed) {
        'use strict';

        const GB = pro.BYTES_PER_GB;
        const {base, storage, transfer} = rates;
        const blocksOver = (used, baseGB, blockGB) => {
            return used > baseGB * GB ? Math.ceil((used - baseGB * GB) / (blockGB * GB)) : 0;
        };

        const storageBlocks = blocksOver(usage.storage, base.s, storage.s);
        const transferBlocks = blocksOver(usage.transfer, base.t, transfer.t);
        const chargedBlocks = Math.max(storageBlocks, transferBlocks);

        if (!chargedBlocks) {
            return false;
        }

        let overage = 'both';
        if (storageBlocks !== transferBlocks) {
            overage = storageBlocks > transferBlocks ? 'storage' : 'transfer';
        }
        const [block, blockGB] = overage === 'transfer' ? [transfer, transfer.t] : [storage, storage.s];

        // Without tax, or with no pre-tax price sent, the whole price is net
        const priceOf = (section, local) => {
            const useLocal = local && section.lp !== undefined;
            const gross = useLocal ? section.lp : section.p;
            const preTax = useLocal ? section.lpn : section.pn;

            return {gross, net: taxed && preTax !== undefined ? preTax : gross};
        };

        const amounts = (local) => {
            const basePrice = priceOf(base, local);
            const blockPrice = priceOf(block, local);
            const net = basePrice.net + chargedBlocks * blockPrice.net;
            const gross = basePrice.gross + chargedBlocks * blockPrice.gross;

            return {
                base: basePrice.net / 100,
                extra: chargedBlocks * blockPrice.net / 100,
                net: net / 100,
                tax: (gross - net) / 100,
                gross: gross / 100,
            };
        };

        return {
            overage,
            blocks: {storage: storageBlocks, transfer: transferBlocks},
            usedBytes: overage === 'both' ? Math.max(usage.storage, usage.transfer) : usage[overage],
            baseBytes: base.s * GB,
            extraBytes: chargedBlocks * blockGB * GB,
            quota: {
                storage: (base.s + chargedBlocks * storage.s) * GB,
                transfer: (base.t + chargedBlocks * transfer.t) * GB,
            },
            euro: amounts(false),
            local: amounts(true),
        };
    },

    async getTargetedDiscountInfo() {
        'use strict';

        const dcis = [];

        if (!u_attr || !u_attr.mkt || !u_attr.mkt.dc) {
            return dcis;
        }

        const codes = u_attr.mkt.dc;
        const requests = [];

        for (let i = codes.length; i--;) {
            if (codes[i].dc !== pro.usedDiscountCode) {
                requests.push(api.send({a: 'dci', v: 2, dc: codes[i].dc, extra: 1}).catch(nop));
            }
        }

        const responses = await Promise.all(requests);
        const now = Date.now() / 1000;

        for (let i = responses.length; i--;) {
            if (responses[i] && responses[i].ex > now) {
                dcis.push(responses[i]);
            }
        }

        return dcis;
    },

    /**
     * Load pricing plan information from the API. The data will be loaded into 'pro.membershipPlans'.
     * @param {Function} loadedCallback The function to call when the data is loaded
     */
    async loadMembershipPlans(loadedCallback, force, countryCode, taxNumber, state) {
        "use strict";

        // Set default
        loadedCallback = loadedCallback || function() { };

        // membershipPlansCacheStale: an out-of-band utqa (business) has flipped pro.taxInfo
        // since the last full fetch, or a purchase may have changed the offers.
        // A discount can end at any moment, so a discounted result is always refetched.
        if (!force && !pro.membershipPlansCacheStale && !pro.anyDiscount && pro.membershipPlans.length > 0
            && !(!pro.lastLoginStatus && u_type > 0)) {
            loadedCallback();
        }
        else {
            pro.membershipPlansCacheStale = false;
            // Get the membership plans.
            const payload = {a: 'utqa', nf: (d && localStorage.utqav) || +mega.utqav, p: 1, ft: 1};

            if (countryCode) {
                payload.cc = countryCode;
            }
            if (taxNumber !== undefined) {
                payload.tn = taxNumber;
            }
            if (state) {
                payload.state = state;
            }

            await api.req({a: 'uq', pro: 1, gc: 1})
                .then(({result: {balance}}) => {
                    if (balance) {
                        balance = balance.length && parseFloat(balance[0][0]);

                        if (balance >= 4.99 && balance <= 9.98) {
                            payload.r = 1;
                        }
                    }
                })
                .catch(dump);

            return api.req(payload)
                .then(({result: results}) => {
                    pro.resetCaching();

                    // The rest of the webclient expects this data in an array format
                    // [api_id, account_level, storage, transfer, months, price, currency, monthlybaseprice]
                    var plans = [];
                    var maxPlan = null;
                    var minPlan = null;
                    var lmbps = {};
                    const durationsChecked = new Set();

                    pro.blockPlans = d && localStorage.blockPlans
                        && new Set(localStorage.blockPlans.split(',').map(n => +n));

                    const {txn, tx, txva, l, txe, txcc} = results[0];

                    const conversionRate = l.lc === "EUR" ? 1 : l.exch;

                    const taxInfo = !!(txn && +tx) && (txva !== undefined) && !txe && {
                        taxName: txn,
                        taxPercent: tx / 100,
                        variant: txva,
                        taxCountry: txcc,
                    };

                    pro.taxInfo = taxInfo;

                    // Country the plans were priced for, set even at 0% tax where taxInfo is false.
                    pro.taxCountry = txcc || false;

                    for (var i = 1; i < results.length; i++) {

                        let discount = 0;

                        if (results[i].m === 1) {
                            lmbps[results[i].mbp] = results[i].lp;
                        }
                        else {
                            discount = lmbps[results[i].mbp] * results[i].m - results[i].lp;
                        }

                        results[i].f = results[i].f || false;
                        results[i].trial = results[i].trial || false;

                        if (results[i].al === pro.ACCOUNT_LEVEL_FEATURE) {
                            if (results[i].insdis) {
                                results[i].insdis = false;
                            }
                            if (!results[i].f) {
                                console.error('Feature level plan without features given from API', results[i]);
                                continue;
                            }
                            results[i].al += pro.getStandaloneBits(results[i].f);
                        }

                        // Check if the plan only has a single duration
                        const planDuration = results[i].m;
                        const planLevel = results[i].al;
                        if (durationsChecked.has(planLevel)) {
                            delete pro.singleDurationPlans[planLevel];
                        }
                        else {
                            pro.singleDurationPlans[planLevel] = planDuration;
                            durationsChecked.add(planLevel);
                        }

                        const trialStrings = this.featureInfo[results[i].al + '-trial'];
                        const featureStrings = this.featureInfo[results[i].al];

                        results[i].featureStrings = featureStrings || false;
                        results[i].trialStrings = trialStrings || false;
                        results[i].insdis = results[i].insdis || false;

                        // Api may return a discount that does not match, for now ignore non matching discounts
                        if (results[i].insdis && (results[i].insdis.dm !== results[i].m)) {
                            results[i].insdis = false;
                            eventlog(500941, true);
                        }

                        pro.anyDiscount |= !!results[i].insdis;

                        // If this is Pro Flexi, the data is structured similarly to business, so set that manually
                        if (results[i].al === pro.ACCOUNT_LEVEL_PRO_FLEXI) {

                            const {sto, trns, ba} = results[i].bd;
                            const {p, pn, lp, lpn} = (ba || Object.create(null));

                            let localStoragePrice;
                            let euroStoragePrice;
                            let localTransferPrice;
                            let euroTransferPrice;

                            // localPrice may be undefined, this is expected, and can cause bugs if changed
                            const localPrice = (taxInfo && lpn) ? lpn : lp;
                            const price = (taxInfo && pn) ? pn : p;

                            if (sto) {
                                const {p, pn, lp, lpn} = sto;
                                localStoragePrice = (taxInfo && lpn) ? lpn : lp;
                                euroStoragePrice = (taxInfo && pn) ? pn : p;
                            }
                            if (trns) {
                                const {p, pn, lp, lpn} = trns;
                                localTransferPrice = (taxInfo && lpn) ? lpn : lp;
                                euroTransferPrice = (taxInfo && pn) ? pn : p;
                            }

                            plans.push([
                                results[i].id,              // id
                                results[i].al,              // account level
                                results[i].bd.ba.s,         // base storage
                                results[i].bd.ba.t,         // base transfer
                                results[i].m,               // months
                                price  / 100,  // base price
                                results[0].l.c,             // currency
                                price  / 100,  // monthly base price
                                localPrice / 100,  // local base price
                                results[0].l.lc,            // local price currency
                                0,                          // local price save
                                results[i].it,              // item (will be 1 for business / Pro Flexi)
                                euroStoragePrice / 100,  // extra storage rate
                                localStoragePrice / 100, // extra storage local rate
                                euroTransferPrice / 100,  // extra transfer rate
                                localTransferPrice / 100,    // extra transfer local rate
                                {                       // Extra information about the plan from API, such as features
                                    f: results[i].f,    // Features object, or false if none
                                    trial: results[i].trial,
                                    trialStrings: results[i].trialStrings,
                                    featureStrings: results[i].featureStrings,
                                    taxInfo: !!(taxInfo && p && pn)
                                        && {p, pn, lp, lpn},
                                    insdis: results[i].insdis,
                                },
                            ]);
                        }
                        else {
                            // Otherwise for PRO I - III and PRO Lite set as so
                            const {pn, lpn, p, lp, mbp, mbpn} = results[i];
                            const price = (taxInfo && pn) ? pn : p;
                            // localPrice may be undefined, this is expected, and can cause bugs if changed
                            const localPrice = (taxInfo && lpn) ? lpn : lp;
                            plans.push([
                                results[i].id,          // id
                                results[i].al,          // account level
                                results[i].s,           // storage
                                results[i].t,           // transfer
                                results[i].m,           // months
                                price / 100,            // price
                                results[0].l.c,         // currency
                                results[i].mbp / 100,   // monthly base price
                                localPrice / 100,       // local price
                                results[0].l.lc,        // local price currency
                                discount / 100,         // local price save
                                results[i].it,          // item (will be 0 for user)
                                undefined,              // Slot used by flexi only
                                undefined,              // Slot used by flexi only
                                undefined,              // Slot used by flexi only
                                undefined,              // Slot used by flexi only
                                {                       // Extra information about the plan from API, such as features
                                    f: results[i].f,    // Features object, or false if none
                                    trial: results[i].trial,
                                    trialStrings: results[i].trialStrings,
                                    featureStrings: results[i].featureStrings,
                                    taxInfo: !!(taxInfo && p && pn && (mbp !== undefined) && (mbpn !== undefined))
                                        && {p, pn, mbp, mbpn, lp, lpn},
                                    insdis: results[i].insdis,
                                },
                            ]);
                        }
                        if (!pro.blockPlans || !pro.blockPlans.has(results[i].al)) {
                            const currentPlan = plans[plans.length - 1];
                            pro.setLocalCurrency(currentPlan);
                            pro.planObjects.createPlanObject(currentPlan, results[i]);
                            pro.planSearch.addPlanToSearch(currentPlan);
                            if (results[i].m === 1 && results[i].it !== 1) {
                                if (!maxPlan || maxPlan[2] < results[i].s) {
                                    maxPlan = currentPlan;
                                }
                                if (!minPlan || minPlan[2] > results[i].s) {
                                    minPlan = currentPlan;
                                }
                            }
                        }
                    }

                    pro.instantDiscounts.checkSharedDiscounts();

                    // Store globally
                    pro.membershipPlans = plans;
                    if (d && localStorage.useDevOptions) {
                        pro.applyDevSettings();
                    }

                    // Re-apply across every utqa reload; ignoreTrial is cleared on full reload.
                    if (pro.propay.ignoreTrial.size) {
                        for (let i = 0; i < pro.membershipPlans.length; i++) {
                            if (pro.propay.ignoreTrial.has(
                                pro.membershipPlans[i][pro.UTQA_RES_INDEX_ACCOUNTLEVEL])) {
                                pro.membershipPlans[i][pro.UTQA_RES_INDEX_EXTRAS].trial = false;
                            }
                        }
                    }

                    pro.lastLoginStatus = u_type;
                    pro.maxPlan = maxPlan;
                    pro.minPlan = minPlan;
                    pro.conversionRate = conversionRate;
                    pro.filter.dynamic.singleDurationPlans = new Set(
                        // Sets are made from numbers, so convert the keys back to numbers
                        Object.keys(pro.singleDurationPlans).map(level => level | 0));

                    // Initialize the filtered plans
                    pro.initFilteredPlans();

                    // Run the callback function
                    loadedCallback();
                });
        }
    },

    instantDiscounts: {
        shared: false,

        checkSharedDiscounts() {
            'use strict';

            delete pro.instantDiscounts.shared;
            lazy(pro.instantDiscounts, 'shared', () => {

                if (!pro.membershipPlans.length) {
                    console.assert(!d, 'No plans to check shared discounts');
                    return false;
                }

                let anyDiscount1 = false;
                let anyDiscount12 = false;
                let matchingDiscount1 = null;
                let matchingDiscount12 = null;

                // For now only support instant discounts on the pro tab
                for (const plan of pro.plansInSet('proTab')) {
                    const duration = plan[pro.UTQA_RES_INDEX_MONTHS];
                    if (!plan[pro.UTQA_RES_INDEX_EXTRAS].insdis) {
                        if (duration === 1) {
                            matchingDiscount1 = false;
                        }
                        else {
                            matchingDiscount12 = false;
                        }
                        continue;
                    }

                    if (duration === 1) {
                        anyDiscount1 = true;
                        if (matchingDiscount1 === null) {
                            matchingDiscount1 = plan[pro.UTQA_RES_INDEX_EXTRAS].insdis;
                        }
                        else if (matchingDiscount1
                            && (matchingDiscount1.dg !== plan[pro.UTQA_RES_INDEX_EXTRAS].insdis.dg)
                            || (matchingDiscount1.dp !== plan[pro.UTQA_RES_INDEX_EXTRAS].insdis.dp)) {
                            matchingDiscount1 = false;
                        }
                    }
                    else {
                        anyDiscount12 = true;
                        if (matchingDiscount12 === null) {
                            matchingDiscount12 = pro.getPlanObj(plan).correlatedPlan
                                && plan[pro.UTQA_RES_INDEX_EXTRAS].insdis;
                        }
                        else if (matchingDiscount12
                            && (matchingDiscount12.dg !== plan[pro.UTQA_RES_INDEX_EXTRAS].insdis.dg)
                            || (matchingDiscount12.dp !== plan[pro.UTQA_RES_INDEX_EXTRAS].insdis.dp)
                            || !pro.getPlanObj(plan).correlatedPlan) {
                            matchingDiscount12 = false;
                        }
                    }
                }

                return {
                    anyDiscount1,
                    anyDiscount12,
                    matchingDiscount1: matchingDiscount1 || false,
                    matchingDiscount12: matchingDiscount12 || false,
                };
            });
        },
    },

    /**
     * Calculate the savings of a given percentage savings
     * @param {Array} percentageSavings An array of percentages
     * @param {?Boolean} asMult Whether to return the multiplier or the savings percentage
     * @param {?Boolean} shouldRound Whether to round the calculated savings percentage
     * @param {?Boolean} givenDecimals Whether the percentages are given in decimals or not
     * @returns {Number} The savings percentage. Returned as a decimal
     */
    calculateSavings(percentageSavings, asMult, shouldRound, givenDecimals) {
        'use strict';

        if (shouldRound === undefined) {
            shouldRound = true;
        }

        let multiplier = percentageSavings.reduce((acc, curr) => {
            return acc * (1 - (curr ? curr / (givenDecimals ? 1 : 100) : 0));
        }, 1) * 100;

        if (shouldRound) {
            multiplier = Math.round(multiplier);
        }

        return (asMult ? multiplier : 100 - multiplier) / 100;
    },

    /**
     * Get the discount information for a given plan
     * @param {Array} plan The plan array
     * @returns {Object | false} The discount information or false if no discount is available
     */
    getDiscount(plan) {
        'use strict';
        if (!plan || !plan[pro.UTQA_RES_INDEX_EXTRAS] || !plan[pro.UTQA_RES_INDEX_EXTRAS].insdis) {
            return false;
        }

        return plan[pro.UTQA_RES_INDEX_EXTRAS].insdis;
    },

    /**
     * Redirect to the site.
     * @param {String} topage Redirect to this page of our site.
     */
    redirectToSite: function(topage) {
        'use strict';

        // On mobile just load the main account page as there is no payment history yet
        topage = topage || (is_mobile ? 'fm/account' : 'fm/account/plan');

        // Make sure it fetches new account data on reload
        // and redirect to account page to show purchase
        if (M.account) {
            M.account.lastupdate = 0;

            // If pro page is opened from account/plan update M.currentdirid to force call openfolder
            M.currentdirid = String(M.currentdirid).substr(0, 7) === 'account' ? false : M.currentdirid;
        }

        loadSubPage(topage);
    },

    /**
     * Show the payment result of success or failure after coming back from a provider
     * @param {String} verifyUrlParam The URL parameter e.g. 'success' or 'failure'
     */
    showPaymentResult: function(verifyUrlParam) {
        'use strict';

        var $backgroundOverlay = $('.fm-dialog-overlay');
        var $pendingOverlay = $('.payment-result.pending.alternate');
        var $failureOverlay = $('.payment-result.failed');

        // Show the overlay
        $backgroundOverlay.removeClass('hidden').addClass('payment-dialog-overlay');

        // On successful payment
        if (verifyUrlParam === 'success') {

            // Show the success
            $pendingOverlay.removeClass('hidden');

            insertEmailToPayResult($pendingOverlay);

            if (!u_type || u_type !== 3) {
                $pendingOverlay.find('.payment-result-button, .payment-close').addClass('hidden');
            }
            else {
                $pendingOverlay.find('.payment-result-button, .payment-close').removeClass('hidden');

                // Add click handlers for 'Go to my account' and Close buttons
                $pendingOverlay.find('.payment-result-button, .payment-close').rebind('click', function () {

                    // Hide the overlay
                    $backgroundOverlay.addClass('hidden').removeClass('payment-dialog-overlay');
                    $pendingOverlay.addClass('hidden');

                    pro.redirectToSite();
                });
            }
        }
        else {
            // Show the failure overlay
            $failureOverlay.removeClass('hidden');

            // On click of the 'Try again' or Close buttons, hide the overlay
            $failureOverlay.find('.payment-result-button, .payment-close').rebind('click', function() {

                // Hide the overlay
                $backgroundOverlay.addClass('hidden').removeClass('payment-dialog-overlay');
                $failureOverlay.addClass('hidden');
                if (u_attr && u_attr.b) {
                    loadSubPage('registerb');
                }
                else {
                    loadSubPage('pro');
                }
            });
        }
    },

    /**
    * Update the state when a payment has been received to show their new Pro Level
    * @param {Object} actionPacket The action packet {'a':'psts', 'p':<prolevel>, 'r':<s for success or f for failure>}
    */
    processPaymentReceived: function (actionPacket) {

        // Check success or failure
        var success = (actionPacket.r === 's') ? true : false;

        // Add a notification in the top bar
        notify.notifyFromActionPacket(actionPacket);

        // If their payment was successful, redirect to account page to show new Pro Plan
        if (success) {

            // Upgraded via /s4-trial link
            if (sessionStorage.s4trial) {
                delete sessionStorage.s4trial;
                eventlog(501461);
            }

            // Make sure it fetches new account data on reload
            if (M.account) {
                M.account.lastupdate = 0;
            }

            // Hide Converted2Free banner
            M.convertedToFreeBanner(1);

            // Don't show the plan expiry dialog anymore for this session
            alarm.planExpired.lastPayment = null;
            if (is_mobile) {
                const banner = document.componentSelector('.payment-banner');
                if (banner) {
                    banner.hide();
                }
            }
            else {
                const banner = mega.ui.secondaryNav.bannerHolder.querySelector('.new-banner');
                if (banner) {
                    banner.classList.add('hidden');
                }
            }

            // If last payment was Bitcoin, we need to redirect to the account page
            if (pro.lastPaymentProviderId === bitcoinDialog.gatewayId) {
                loadSubPage('fm/account/plan');
            }
        }
    },

    /**
     * Get a string for the payment plan number
     * @param {Number} planNum The plan number e.g. 1, 2, 3, 4, 100, 101, undefined
     * @returns {String} The plan name i.e. Pro I, Pro II, Pro III, Pro Lite, Business, Pro Flexi, Free (default)
     */
    getProPlanName: function(planNum) {

        switch (planNum) {
            case 1:
                return l[5819];                                 // Pro I
            case 2:
                return l[6125];                                 // Pro II
            case 3:
                return l[6126];                                 // Pro III
            case 4:
                return l[8413];                                 // Pro Lite
            case 11:
                return l.plan_name_starter;                     // Starter
            case 12:
                return l.plan_name_basic;                       // Basic
            case 13:
                return l.plan_name_essential;                   // Essential
            case 100:
                return l[19530];                                // Business
            case 101:
                return l.pro_flexi_name;        // Pro Flexi
            case pro.ACCOUNT_LEVEL_FEATURE_VPN: // 100000
                return l.mega_vpn;              // VPN
            case pro.ACCOUNT_LEVEL_FEATURE_PWM: // 100001
                return l.mega_pwm;              // Password Manager
            default:
                return l[1150];                 // Free
        }
    },

    /**
     * Returns the name of the gateway / payment provider and display name. The API will only
     * return the gateway ID which is unique on the API and will not change.
     *
     * @param {Number} gatewayId The number of the gateway/provider from the API
     * @returns {Object} Returns an object with two keys, the 'name' which is a unique string
     *                   for the provider which can be used for displaying icons etc, and the
     *                   'displayName' which is the translated name for that provider (however
     *                   company names are not translated).
     */
    getPaymentGatewayName(givenId, gatewayOpt) {
        'use strict';
        let walletType;
        let gatewayId;

        if (Array.isArray(givenId)) {
            gatewayId = givenId[0];
            walletType = givenId[1];
        }
        else {
            gatewayId = givenId;
        }


        var gateways = {
            0: {
                name: 'voucher',
                displayName: l[487]     // Voucher code
            },
            1: {
                name: 'paypal',
                displayName: l[1233]    // PayPal
            },
            2: {
                name: 'apple',
                displayName: 'Apple'
            },
            3: {
                name: 'google',
                displayName: 'Google'
            },
            4: {
                name: 'bitcoin',
                displayName: l[6802]    // Bitcoin
            },
            5: {
                name: 'dynamicpay',
                displayName: l[7109]    // UnionPay
            },
            6: {
                name: 'fortumo',
                displayName: l[7219] + ' (' + l[7110] + ')'    // Mobile (Fortumo)
            },
            7: {
                name: 'stripe',
                displayName: l[7111]    // Credit Card
            },
            8: {
                name: 'perfunctio',
                displayName: l[7111]    // Credit Card
            },
            9: {
                name: 'infobip',
                displayName: l[7219] + ' (Centilli)'    // Mobile (Centilli)
            },
            10: {
                name: 'paysafecard',
                displayName: 'paysafecard'
            },
            11: {
                name: 'astropay',
                displayName: 'AstroPay'
            },
            12: {
                name: 'reserved',
                displayName: 'reserved' // TBD
            },
            13: {
                name: 'windowsphone',
                displayName: l[8660]    // Windows Phone
            },
            14: {
                name: 'tpay',
                displayName: l[7219] + ' (T-Pay)'       // Mobile (T-Pay)
            },
            15: {
                name: 'directreseller',
                displayName: l[6952]    // Credit card
            },
            16: {
                name: 'ecp',                    // E-Comprocessing
                displayName: l[6952] + ' (ECP)' // Credit card (ECP)
            },
            17: {
                name: 'sabadell',
                displayName: 'Sabadell'
            },
            19: {
                name: 'Stripe2',
                displayName: l[6952] + ' (Stripe)' // Credit card (Stripe)
            },
            999: {
                name: 'wiretransfer',
                displayName: l[6198]    // Wire transfer
            }
        };

        const wallets = {
            'google_pay': {
                name: 'google',
                displayName: 'Google Pay',
            },
            'apple_pay': {
                name: 'apple',
                displayName: 'Apple Pay',
            },
            'ideal': {
                name: 'ideal',
                displayName: 'iDEAL',
            },
        };

        if (wallets[walletType]) {
            return wallets[walletType];
        }

        // If the gateway option information was provided we can improve the default naming in some cases
        if (typeof gatewayOpt !== 'undefined') {
            if (typeof gateways[gatewayId] !== 'undefined') {
                // Subgateways should always take their subgateway name from the API if provided
                gateways[gatewayId].name =
                    (gatewayOpt.type === 'subgateway') ? gatewayOpt.gatewayName : gateways[gatewayId].name;

                // Direct reseller still requires the translation from above to be in its name
                if (gatewayId === 15 && gatewayOpt.type !== 'subgateway') {
                    gateways[gatewayId].displayName = gateways[gatewayId].displayName + " " + gatewayOpt.displayName;
                }
                else {
                    gateways[gatewayId].displayName =
                        (gatewayOpt.type === 'subgateway') ? gatewayOpt.displayName : gateways[gatewayId].displayName;
                }

                // If in development and on staging, add some extra info for seeing which provider E.g. ECP/Sabadell/AP
                // mega.flags.bid can be passed from API to ask us to turn on "extra info" showing for providers.
                if (d && (apipath === 'https://staging.api.mega.co.nz/' || mega.flags.bid)) {
                    gateways[gatewayId].displayName += ' (via ' + gateways[gatewayId].name + ')';
                }
            }
        }

        // If the gateway exists, return it
        if (typeof gateways[gatewayId] !== 'undefined') {
            return gateways[gatewayId];
        }

        // Otherwise return a placeholder for currently unknown ones
        return {
            name: 'unknown',
            displayName: 'Unknown'
        };
    },

    /**
     * Returns the event ID for the payment method.
     *
     * @param {String} gatewayCode The code of the gateway/provider from the API
     * @returns {Number} the event ID to log clicks against.
     */
    getPaymentEventId: (gatewayCode) => {
        'use strict';

        switch (gatewayCode) {
            case 'ecpVI': // Visa - ECP
            case 'stripeVI': // Visa - Stripe
                return 500359;
            case 'ecpMC': // Mastercard - ECP
            case 'stripeMC': // Mastercard - Stripe
                return 500360;
            case 'stripeAE': // American Express - Stripe
                return 500361;
            case 'stripeJC': // JCB - Stripe
                return 500362;
            case 'stripeUP': // China UnionPay - Stripe
                return 500363;
            case 'Stripe': // Stripe
                return 500364;
            case 'bitcoin': // Bitcoin
                return 500365;
            case 'voucher': // Voucher code
                return 500366;
            default: // return 500374 if a particular gateway isn't tied to an event ID
                return 500374;
        }
    },

    /**
     * Update the pro page depending on if the user can see the "exclusive offer" tab
     * (mini plans) or not.
     *
     * If they can, fill in the empty low tier plan feature table cells (plan title and
     * storage and transfer quotas).
     *
     * Otherwise, delete the low tier plans flag, hide the "exclusive offer" tab and
     * show the user a dialog/sheet.
     *
     * @param {Boolean} canSeeMiniPlans
     * @returns {void}
     */
    updateLowTierProPage(canSeeMiniPlans) {
        'use strict';

        if (canSeeMiniPlans) {
            pro.proplan2.updateTabs();
        }
        else {
            const showProPlansTab = () => {
                delete window.mProTab;

                $('.tabs-module-block#pr-exc-offer-tab', '.individual-team-tab-container').addClass('hidden');
                $('.tabs-module-block#pr-individual-tab', '.individual-team-tab-container').trigger('click');
            };

            if (is_mobile) {
                mega.ui.sheet.show({
                    name: 'cannot-view-offer',
                    type: 'modal',
                    showClose: false,
                    preventBgClosing: true,
                    contents: l.cannot_view_offer,
                    actions: [
                        {
                            type: 'normal',
                            text: l[81], // OK
                            onClick: () => {
                                mega.ui.sheet.hide();
                                showProPlansTab();
                            }
                        }
                    ]
                });
            }
            else {
                const cannotViewOfferDialog = new mega.ui.Dialog({
                    'className': 'cannotviewoffer-dialog',
                    'closable': false,
                    'closableByOverlay': false,
                    'focusable': false,
                    'expandable': false,
                    'requiresOverlay': true,
                    'buttons': []
                });
                cannotViewOfferDialog.rebind('onBeforeShow', function() {
                    $('header p', this.$dialog).text(l.cannot_view_offer);

                    $('button.ok-close', this.$dialog).rebind('click.closeDialog', () => {
                        cannotViewOfferDialog.hide();
                        showProPlansTab();
                    });
                });

                cannotViewOfferDialog.show();
            }
        }
    },

    // These are indented to this level to keep the pro object cleaner, and they should not be directly accessed outside
    // of functions in pro. pro.getPlanObj should be used to retreive them instead.
    planObjects: {
        planKeys: Object.create(null),
        planTypes: Object.create(null),

        reset() {
            'use strict';
            pro.planObjects.planKeys = Object.create(null);
            pro.planObjects.planTypes = Object.create(null);
        },

        /**
         * A live getter rather than lazy(), as the displayed currency changes without a reload.
         *
         * @param {Object} target Plan object to define the property on.
         * @param {String} name Name of the displayed property.
         * @param {String} localKey Property holding the local variant.
         * @param {String} euroKey Property holding the euro variant.
         * @returns {void}
         */
        defineDisplayed(target, name, localKey, euroKey) {
            'use strict';

            Object.defineProperty(target, name, {
                get: () => target[pro.displayEuro ? euroKey : localKey],
                configurable: true,
            });
        },

        createPlanObject(plan, planFromApi) {
            'use strict';
            const {defineDisplayed} = pro.planObjects;
            const key = plan[pro.UTQA_RES_INDEX_ID] + plan[pro.UTQA_RES_INDEX_ITEMNUM];

            const taxInfo = (pro.taxInfo || plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL] === pro.ACCOUNT_LEVEL_BUSINESS)
                && plan[pro.UTQA_RES_INDEX_EXTRAS].taxInfo;

            delete pro.planObjects.planKeys[key];

            let type1info = (plan[pro.UTQA_RES_INDEX_ITEMNUM] === 1) && !!planFromApi;

            if (type1info) {
                const {bd} = planFromApi || false;
                const {ba, sto, trns, us} = bd || false;

                // Clone so callers on the same deduped api response don't share divides.
                type1info = {
                    trns: pro.divideAllBy100(trns && {...trns}),
                    ba: pro.divideAllBy100(ba && {...ba}),
                    us: pro.divideAllBy100(us && {...us}),
                    sto: pro.divideAllBy100(sto && {...sto}),
                };
            }

            // Raw cents and GB, copied before anything can divide them in place
            const rawBd = plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL] === pro.ACCOUNT_LEVEL_PRO_FLEXI
                && type1info && planFromApi.bd;
            const flexiRates = rawBd && {base: {...rawBd.ba}, storage: {...rawBd.sto}, transfer: {...rawBd.trns}};

            lazy(pro.planObjects.planKeys, key, () => {

                const thisPlan = {
                    key,                    // Plan key
                    _saveUpTo: null,        // Stores the saveUpTo percentage of the plan, in case given by another plan
                    _saveUpToPrecise: null, // Stores the saveUpTo percentage with decimal places
                    _correlatedPlan: null,  // Stores the correlated plan, in case given by another plan
                    _durationOptions: null,     // Stores the duration options available in the plan
                    _maxCorrPriceEur: null,
                    planArray: plan,
                    id: plan[pro.UTQA_RES_INDEX_ID],
                    itemNum: plan[pro.UTQA_RES_INDEX_ITEMNUM],
                    level: plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL],
                    months: plan[pro.UTQA_RES_INDEX_MONTHS],
                    storage: plan[pro.UTQA_RES_INDEX_STORAGE] * pro.BYTES_PER_GB,
                    transfer: plan[pro.UTQA_RES_INDEX_TRANSFER] * pro.BYTES_PER_GB,
                    priceEuro: plan[pro.UTQA_RES_INDEX_PRICE],
                    currencyEuro: plan[pro.UTQA_RES_INDEX_CURRENCY],

                    // Local prices fall back to euro for plans the API did not quote locally
                    priceLocal: plan[pro.UTQA_RES_INDEX_LOCALPRICE] || plan[pro.UTQA_RES_INDEX_PRICE],
                    currencyLocal: plan[pro.UTQA_RES_INDEX_LOCALPRICECURRENCY]
                        || plan[pro.UTQA_RES_INDEX_CURRENCY],
                    save: plan[pro.UTQA_RES_INDEX_LOCALPRICECURRENCYSAVE] || false,
                    monthlyBasePrice: plan[pro.UTQA_RES_INDEX_MONTHLYBASEPRICE] || false,
                    hasLocal: !!plan[pro.UTQA_RES_INDEX_LOCALPRICECURRENCY],
                    features: plan[pro.UTQA_RES_INDEX_EXTRAS].f,
                    trial: plan[pro.UTQA_RES_INDEX_EXTRAS].trial,
                    featureStrings: pro.featureInfo[plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL]],
                    baseTransfer: plan[pro.UTQA_RES_INDEX_TRANSFER]
                        && ((plan[pro.UTQA_RES_INDEX_TRANSFER] / plan[pro.UTQA_RES_INDEX_MONTHS])
                            * pro.BYTES_PER_GB),
                    transferCost: type1info
                        && ((pro.taxInfo && (type1info.trns.lpn || type1info.trns.pn))
                            || (type1info.trns.lp || type1info.trns.p)),
                    isPlanObj: true,
                    minUsers: plan[pro.UTQA_RES_INDEX_EXTRAS].minUsers || false,
                };

                lazy(thisPlan, 'name', () => pro.getProPlanName(thisPlan.level));
                lazy(thisPlan, 'trialStrings', () => thisPlan.trial && pro.featureInfo[thisPlan.level + '-trial']);
                lazy(thisPlan, 'featureBits', () => thisPlan.features && pro.getStandaloneBits(thisPlan.features));
                lazy(thisPlan, 'taxInfoLocal', () => {
                    return pro.getStandardisedTaxInfo(taxInfo, thisPlan.level === pro.ACCOUNT_LEVEL_BUSINESS);
                });

                // Built once rather than per read, as tax info is read on every price render
                lazy(thisPlan, 'taxInfoEuro', () => {
                    const info = thisPlan.taxInfoLocal;

                    return info && {
                        taxAmount: info.taxAmountEuro,
                        taxedPrice: info.taxedPriceEuro,
                        taxAmountEuro: info.taxAmountEuro,
                        taxedPriceEuro: info.taxedPriceEuro,
                    };
                });

                // Local rather than displayed, so lazy() cannot cache these past a currency change
                lazy(thisPlan, 'taxedPriceEuro', () => {
                    return thisPlan.taxInfoLocal ? thisPlan.taxInfoLocal.taxedPriceEuro : thisPlan.priceEuro;
                });
                lazy(thisPlan, 'taxedPriceLocal', () => {
                    return thisPlan.taxInfoLocal ? thisPlan.taxInfoLocal.taxedPrice : thisPlan.priceLocal;
                });

                lazy(thisPlan, 'instantDiscount', () => {
                    const planDiscountInfo = plan[pro.UTQA_RES_INDEX_EXTRAS].insdis;

                    return planDiscountInfo && {
                        code: planDiscountInfo.dc,
                        name: planDiscountInfo.dn,
                        percentage: +planDiscountInfo.dp,
                        group: planDiscountInfo.dg,
                    } || false;
                });

                lazy(thisPlan, 'correlatedPlan', () => {
                    if (thisPlan._correlatedPlan === null) {
                        let correlatedPlan = false;
                        const arrCorrPlan = pro.membershipPlans.find((searchPlan) => {
                            return ((searchPlan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL] === thisPlan.level)
                                && (searchPlan[pro.UTQA_RES_INDEX_MONTHS] !== thisPlan.months));
                        });
                        if (arrCorrPlan) {
                            const planObj = pro.getPlanObj(arrCorrPlan);
                            planObj._correlatedPlan = thisPlan;
                            correlatedPlan = planObj;
                        }
                        thisPlan._correlatedPlan = correlatedPlan;
                    }
                    return thisPlan._correlatedPlan;
                });

                lazy(thisPlan, 'durationOptions', () => {
                    if (thisPlan._durationOptions === null) {
                        const { membershipPlans: plans, UTQA_RES_INDEX_ACCOUNTLEVEL } = pro;
                        thisPlan._durationOptions = [];
                        let i = plans.length;

                        while (--i >= 0) {
                            if (plans[i][UTQA_RES_INDEX_ACCOUNTLEVEL] === thisPlan.level) {
                                thisPlan._durationOptions.push(plans[i]);
                            }
                        }

                        // Sorting by UTQA_RES_INDEX_MONTHS
                        thisPlan._durationOptions.sort(([,,,,a], [,,,,b]) => a - b);
                    }

                    return thisPlan._durationOptions;
                });

                lazy(thisPlan, 'monthlyPlan', () => {
                    if (thisPlan.months === 1) {
                        return thisPlan;
                    }
                    return pro.getPlanObj(thisPlan.level, 1);
                });

                lazy(thisPlan, 'yearlyPlan', () => {
                    if (thisPlan.months === 12) {
                        return thisPlan;
                    }
                    return pro.getPlanObj(thisPlan.level, 12);
                });

                lazy(thisPlan, 'saveUpToPrecise', () => {
                    if (thisPlan._saveUpToPrecise === null) {
                        let saveUpToPrecise = false;
                        if (thisPlan.correlatedPlan && thisPlan.yearlyDiscount > 0) {
                            const thisMonthlyPrice = thisPlan.priceEuro / thisPlan.months;
                            const corrMonthlyPrice = thisPlan.correlatedPlan.priceEuro / thisPlan.correlatedPlan.months;
                            saveUpToPrecise = percentageDiff(thisMonthlyPrice, corrMonthlyPrice, 1);
                            thisPlan.correlatedPlan._saveUpToPrecise = saveUpToPrecise;
                        }
                        thisPlan._saveUpToPrecise = saveUpToPrecise;
                    }
                    return thisPlan._saveUpToPrecise;
                });

                lazy(thisPlan, 'saveUpTo', () => {
                    // Round to within 0.05 then find the floor.
                    return Math.floor(Math.round(thisPlan.saveUpToPrecise * 10) / 10);
                });

                lazy(thisPlan, 'hasYearlyDiscount', () => {
                    return thisPlan.months === 12
                        && thisPlan.saveUpToPrecise
                        && (thisPlan.saveUpToPrecise >= pro.minimumAcknowledgedDiscount);
                });

                lazy(thisPlan, 'maxCorrPriceEuro', () => {
                    if (thisPlan._maxCorrPriceEur === null) {
                        // map by UTQA_RES_INDEX_PRICE
                        thisPlan._maxCorrPriceEur = Math.max(...thisPlan.durationOptions.map(([,,,,,p]) => p));

                        if (thisPlan.correlatedPlan) {
                            thisPlan.correlatedPlan._maxCorrPriceEur = thisPlan._maxCorrPriceEur;
                        }
                    }

                    return thisPlan._maxCorrPriceEur;
                });

                // Local, to agree with thisPlan.save and to keep lazy() from caching a displayed price
                lazy(thisPlan, 'yearlyDiscount', () => {
                    if (thisPlan.save) {
                        return thisPlan.save;
                    }
                    if ((thisPlan.months === 1) || !thisPlan.correlatedPlan) {
                        return false;
                    }
                    const baseYearly = thisPlan.correlatedPlan.priceLocal * 12;

                    // Multiply by 100 and then divide by 100 to avoid floating point issues as JS hates decimals
                    return (baseYearly * 100 - thisPlan.priceLocal * 100) / 100;
                });

                lazy(thisPlan, 'yearlyDiscountInfo', () => {
                    if (thisPlan.months !== 12) {
                        return false;
                    }
                    const monthlyPlan = thisPlan.monthlyPlan;

                    if (!monthlyPlan) {
                        return false;
                    }
                    let mPrice;
                    let yPrice;
                    let mPriceEuro;
                    let yPriceEuro;

                    // The l* and e* fields mean local and euro, so read from those sides directly
                    const mPriceN = monthlyPlan.priceLocal;
                    const yPriceN = thisPlan.priceLocal;
                    const mPriceEuroN = monthlyPlan.priceEuro;
                    const yPriceEuroN = thisPlan.priceEuro;

                    if (thisPlan.taxInfoLocal && monthlyPlan.taxInfoLocal) {
                        mPrice = monthlyPlan.taxInfoLocal.taxedPrice;
                        yPrice = thisPlan.taxInfoLocal.taxedPrice;
                        mPriceEuro = monthlyPlan.taxInfoLocal.taxedPriceEuro;
                        yPriceEuro = thisPlan.taxInfoLocal.taxedPriceEuro;
                    }
                    else {
                        mPrice = monthlyPlan.priceLocal;
                        yPrice = thisPlan.priceLocal;
                        mPriceEuro = monthlyPlan.priceEuro;
                        yPriceEuro = thisPlan.priceEuro;
                    }

                    return {
                        pd: thisPlan.saveUpTo,
                        m: thisPlan.months,
                        al: thisPlan.level,
                        md: true,
                        ltp: mPrice * 12,
                        ltpn: mPriceN * 12,
                        etp: mPriceEuro * 12,
                        etpn: mPriceEuroN * 12,
                        txva: pro.taxInfo.variant,
                        txn: pro.taxInfo.taxName,
                        tx: pro.taxInfo.taxAmount,
                        ldtp: yPrice,
                        ldtpn: yPriceN,
                        edtp: yPriceEuro,
                        edtpn: yPriceEuroN,
                        lda: mPrice * 12 - yPrice,
                        eda: mPriceEuro * 12 - yPriceEuro,
                        ldan: mPriceN * 12 - yPriceN,
                        edan: mPriceEuroN * 12 - yPriceEuroN,
                        isYearlyDiscount: true,
                    };
                });

                // The shown half of each local/euro pair above, see pro.displayEuro
                defineDisplayed(thisPlan, 'price', 'priceLocal', 'priceEuro');
                defineDisplayed(thisPlan, 'currency', 'currencyLocal', 'currencyEuro');
                defineDisplayed(thisPlan, 'taxInfo', 'taxInfoLocal', 'taxInfoEuro');
                defineDisplayed(thisPlan, 'taxedPrice', 'taxedPriceLocal', 'taxedPriceEuro');

                if (flexiRates) {
                    /**
                     * @param {Object} usage Bytes used now: {storage, transfer}.
                     * @returns {Object|false} See pro.calcFlexiActivation.
                     */
                    thisPlan.getActivationPricing = (usage) => {
                        return pro.calcFlexiActivation(usage, flexiRates, !!pro.taxInfo);
                    };
                }

                // Compose undiscounted pricing for a given duration: each full 12 months at the
                // yearly plan's price, the remainder at the monthly plan's price. Falls back to
                // months x monthly when no yearly plan exists, or when `ignoreYearlyBundle` is
                // set (used when the yearly-vs-monthly savings should surface as a discount).
                thisPlan.getComposedPricing = (months, ignoreYearlyBundle) => {
                    const monthly = thisPlan.monthlyPlan || thisPlan;
                    const yearly = !ignoreYearlyBundle && months >= 12
                        ? thisPlan.yearlyPlan
                        : false;
                    const years = yearly ? Math.floor(months / 12) : 0;
                    const extra = months - years * 12;
                    const compose = (prop) => ((yearly && yearly[prop]) || 0) * years
                        + monthly[prop] * extra;
                    return {
                        price: compose('price'),
                        priceEuro: compose('priceEuro'),
                        taxedPrice: compose('taxedPrice'),
                        taxedPriceEuro: compose('taxedPriceEuro'),

                        // The local side as the API quoted it, for combining with its l* amounts
                        priceLocal: compose('priceLocal'),
                        taxedPriceLocal: compose('taxedPriceLocal'),
                    };
                };

                /**
                 * @param {Boolean} useMonthlyPrice Whether to price the plan duration monthly.
                 * @param {Number} months Number of months to price.
                 * @returns {Object} price and taxedPrice in the displayed currency, plus both in euro.
                 */
                thisPlan.getPricing = (useMonthlyPrice, months) => {
                    let plan;
                    if (useMonthlyPrice === undefined) {
                        useMonthlyPrice = true;
                    }

                    plan = thisPlan.monthlyPlan;
                    months = months || (useMonthlyPrice ? thisPlan.months : 1);

                    // If there is no monthly plan, use the regular plan's pricing
                    if (!plan) {
                        useMonthlyPrice = false;
                        months = 1;
                        plan = thisPlan;
                    }

                    // The API bills a duration over a year that is not a whole number of years as one
                    // yearly plan per full 12 months plus a monthly plan per leftover month, so match that.
                    const remainingMonths = months % 12;
                    const yearlyPlan = (remainingMonths && months > 12 && thisPlan.yearlyPlan) || false;
                    const years = (months - remainingMonths) / 12;

                    const combine = (get) => yearlyPlan
                        ? get(yearlyPlan) * years + get(plan) * remainingMonths
                        : get(plan) * months;

                    const price = combine((p) => p.price);
                    const priceEuro = combine((p) => p.priceEuro);
                    const taxedPrice = plan.taxInfo
                        ? combine((p) => (p.taxInfo ? p.taxInfo.taxedPrice : p.price))
                        : price;
                    const taxedPriceEuro = plan.taxInfoLocal
                        ? combine((p) => (p.taxInfoLocal ? p.taxInfoLocal.taxedPriceEuro : p.priceEuro))
                        : priceEuro;

                    return {
                        price,
                        priceEuro,
                        taxedPrice,
                        taxedPriceEuro,
                    };
                };

                thisPlan.getInstantDiscountInfo = async(countryCode, taxNumber, currencyCountry, state) => {
                    if (!thisPlan.instantDiscount) {
                        thisPlan.fullDiscountInfo = false;
                        return false;
                    }

                    // Key by params so a Personal <-> Business tab switch (different tax context)
                    // refetches instead of reusing the previous context's discount amounts.
                    const cacheKey = `${countryCode || ''}:${taxNumber || ''}:${state || ''}:${currencyCountry || ''}`;
                    if (thisPlan.fullDiscountInfoKey === cacheKey && thisPlan.fullDiscountInfo !== undefined) {
                        return thisPlan.fullDiscountInfo;
                    }

                    const discountInfo = thisPlan.instantDiscount;

                    // `cc` = user's selected billing country, `curcc` = IP currency country.
                    // Server falls back to IP when curcc is omitted. `state` accompanies `tn` for
                    // tax validation checks in state-scoped countries (US/CA).
                    const payload = {a: 'dci', dc: discountInfo.code, extra: true, v: 2};
                    if (countryCode) {
                        payload.cc = countryCode;
                    }
                    if (currencyCountry) {
                        payload.curcc = currencyCountry;
                    }
                    if (taxNumber !== undefined) {
                        payload.tn = taxNumber;
                    }
                    if (state) {
                        payload.state = state;
                    }
                    const result = await api.req(payload).catch(dump);

                    thisPlan.fullDiscountInfoKey = cacheKey;

                    if (!result || (result < 0)) {
                        thisPlan.fullDiscountInfo = false;
                        return false;
                    }

                    const res = result.result;

                    if (res.al === pro.ACCOUNT_LEVEL_FEATURE) {
                        res.al += pro.getStandaloneBits(res.f);
                    }

                    if (res && res.al && res.pd) {
                        thisPlan.fullDiscountInfo = res;
                        return res;
                    }

                    thisPlan.fullDiscountInfo = false;
                    return false;
                };

                /**
                 * Checks if the plan is in a filter, returns boolean or level of the plan in the filter.
                 * @param {string} filter - The name of the filter to check
                 * @param {?string} returnType - Desired return type. Will return boolean if not specified.
                 * @returns {number | boolean} - Returns if the plan is in the filter,
                 * as the level of the plan if specified, or as a boolean if not.
                 */
                thisPlan.isIn = (filter, returnType) => {
                    if (returnType === 'asLevel') {
                        return pro.filter.simple[filter].has(thisPlan.level) ? thisPlan.level : 0;
                    }
                    return pro.filter.simple[filter].has(thisPlan.level);
                };

                thisPlan.getFormattedPrice = pro.getFormattedPrice.bind(null, thisPlan);

                return thisPlan;
            });
        },

        createBusinessPlanObject(plan) {
            'use strict';

            const {id, al, bd, m, l, it} = plan;

            const key = id + it;
            const planObj = pro.getPlanObj(false, false, key);
            if (planObj) {
                return planObj;
            }

            const {ba, sto, trns, us, minu} = (bd || Object.create(null));

            const {p, pn, lp, lpn} = us;

            const taxInfo = (p && pn) && {
                p: p * minu,
                pn: pn * minu,
                lp: (lp || p) * minu,
                lpn: (lpn || pn) * minu
            };

            const price = (taxInfo ? pn : p) * minu;
            const localPrice = ((taxInfo && lpn) ? lpn : lp) * minu;

            const bussinessPlanArray = [
                id, al,
                ba.s, ba.t, m, price, l.c, price, localPrice, l.lc, 0, it,
                sto.p, sto.lp, trns.p, trns.lp,
            ];

            bussinessPlanArray[pro.UTQA_RES_INDEX_EXTRAS] = {
                taxInfo,
                trial: false,
                trialStrings: false,
                featureStrings: pro.featureInfo[pro.ACCOUNT_LEVEL_BUSINESS],
                insdis: false,
                minUsers: minu,
            };

            this.createPlanObject(bussinessPlanArray);

            return pro.getPlanObj(false, false, key);
        },
    },

    /**
     * Returns the price of the plan formatted as a string
     * @param {string} display - The display type of the price
     * @param {Boolean} returnEuro - If the price should be returned in Euro
     * @param {boolean} noDecimals - If the price should be returned without decimals
     * @param {number} months - The number of months to return the price for
     * @param {object} options - Extra options to format what price is shown and how
     * @returns {string} - The formatted price
     */
    getFormattedPrice: (plan, display, returnEuro, noDecimals, months, options) => {
        'use strict';

        options = options || Object.create(null);

        const monthMultiplier = +(months || plan.months) / plan.months;

        let localPrice = returnEuro ? plan.priceEuro : plan.price;

        if (options.includeTax && plan.taxInfo) {
            const {taxedPriceEuro, taxedPrice} = plan.taxInfo;
            localPrice = (plan.taxInfo && (returnEuro ? taxedPriceEuro : taxedPrice))
                || localPrice;
        }
        else if (options.useTaxAmount) {
            const {taxAmount, taxAmountEuro} = plan.taxInfo;
            localPrice = plan.taxInfo && (returnEuro ? taxAmountEuro : taxAmount);

            if (typeof localPrice !== 'number') {
                localPrice = returnEuro ? plan.priceEuro : plan.price;
            }
        }

        return formatCurrency(
            localPrice * monthMultiplier,
            returnEuro ? plan.currencyEuro : plan.currency,
            display,
            noDecimals
        );
    },

    initFilteredPlans() {
        'use strict';
        const pf = pro.filter;
        const superFilterKeys = Object.keys(pf.superSet);

        for (let i = 0; i < superFilterKeys.length; i++) {
            const key = superFilterKeys[i];
            const subsets = pf.superSet[key];
            let allItems = [];

            for (let j = 0; j < subsets.length; j++) {
                allItems = ([...allItems, ...pf.simple[subsets[j]]]);
            }

            pf.simple[superFilterKeys[i]] = new Set(allItems);
        }

        const simpleFilterKeys = Object.keys(pf.simple);
        const invertedFilterKeys = Object.keys(pf.inverted);
        const dynamicFilterKeys = Object.keys(pf.dynamic);

        // If a non-simple filter has already been used, it will also already be in simple filters
        const setUp = new Set();

        // For monthly (1), yearly (12), and combined (23)
        for (let i = 1; i < 24; i += 11) {
            const months = i < 13 ? i : false;
            const monthsTag = months
                ? months === 1 ? 'M' : 'Y'
                : '';


            for (let j = 0; j < simpleFilterKeys.length; j++) {
                setUp.add(simpleFilterKeys[j] + monthsTag);

                // Set up basic plan sub-arrays (is in account level group, and right num months)
                lazy(pf.plans, simpleFilterKeys[j] + monthsTag, () => pro.membershipPlans.filter((plan) => {
                    if (months) {
                        return pro.filter.simple[simpleFilterKeys[j]].has(plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL])
                            && plan[pro.UTQA_RES_INDEX_MONTHS] === months;
                    }
                    return pro.filter.simple[simpleFilterKeys[j]].has(plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL]);
                }));
            }

            for (let j = 0; j < invertedFilterKeys.length; j++) {
                if (setUp.has(invertedFilterKeys[j] + monthsTag)) {
                    continue;
                }
                setUp.add(invertedFilterKeys[j] + monthsTag);

                // Set up inverted plan sub-arrays (is in all minus specified, correct num months(via allX))
                lazy(pf.plans, invertedFilterKeys[j] + monthsTag, () =>
                    pro.filter.plans[`all${monthsTag}`].filter((plan) =>
                        pro.filter.simple[invertedFilterKeys[j]].has(plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL])
                    )
                );
            }

            // TODO: Create all filters in a loop as they work the same. Will have large testing scope.
            for (let j = 0; j < dynamicFilterKeys.length; j++) {
                if (setUp.has(dynamicFilterKeys[j] + monthsTag)) {
                    continue;
                }
                setUp.add(dynamicFilterKeys[j] + monthsTag);

                lazy(pf.plans, dynamicFilterKeys[j] + monthsTag, () =>
                    pro.filter.simple[`all${monthsTag}`].filter((plan) =>
                        pro.filter.dynamic[dynamicFilterKeys[j]](plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL])
                    )
                );
            }
        }

        const getMinStoragePlan = (plans) => {
            if (!plans || !plans.length) {
                return false;
            }
            let currentMin = plans[0];
            for (let i = 1; i < plans.length; i++) {
                if (plans[i][pro.UTQA_RES_INDEX_STORAGE] < currentMin[pro.UTQA_RES_INDEX_STORAGE]) {
                    currentMin = plans[i];
                }
            }
            return currentMin;
        };

        // TODO: Update Min lazys to use getMinStoragePlan, when it will not require extra QA to do so
        lazy(pro.filter, 'miniMin', () => {
            const plans = pro.filter.plans.miniPlans;
            if (!plans.length) {
                return false;
            }
            let currentMin = plans[0];
            for (let i = 1; i < plans.length; i++) {
                if (plans[i][pro.UTQA_RES_INDEX_STORAGE] < currentMin[pro.UTQA_RES_INDEX_STORAGE]) {
                    currentMin = plans[i];
                }
            }
            return currentMin;
        });

        lazy(pro.filter, 'excMin', () => {
            const plans = pro.filter.plans.excTab;
            return getMinStoragePlan(plans);
        });
    },

    /**
     * Given a plan array, a plan key (id + itemnum), or the account level/number of months, returns objectified plan
     * @param {Array | number} plan - takes in the full plan array, or the account level
     * @param {number | string} [months = 1] - the number of months of the plan if account level is given
     * @returns {Object | boolean} - returns the same plan but as an object, or false if none found
     */
    getPlanObj(plan, months, key) {
        'use strict';

        const anyDuration = !months;

        if (key) {
            return pro.planObjects.planKeys[key] || false;
        }

        if (!plan) {
            if (d) {
                console.error('getPlanObj called with no plan or key');
            }
            return false;
        }

        if (!pro.membershipPlans.length) {
            console.assert(!d, 'getPlanObj called before membershipPlans were loaded.');
            return;
        }
        const {planTypes} = pro.planObjects;
        months |= 0;
        let type;
        if (typeof plan === 'number' || typeof plan === 'string') {
            plan |= 0;
            type = plan + '_' + months;
            if (planTypes[type]) {
                return planTypes[type];
            }
            if (plan === pro.ACCOUNT_LEVEL_BUSINESS && pro.businessPlanData) {
                key = pro.businessPlanData.id + pro.businessPlanData.it;
                return pro.planObjects.planKeys[key] || false;
            }

            plan = pro.membershipPlans.find((searchPlan) => {
                return ((searchPlan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL] === plan)
                    && (anyDuration || searchPlan[pro.UTQA_RES_INDEX_MONTHS] === months));
            });
        }

        if (typeof plan === 'object') {
            key = plan[pro.UTQA_RES_INDEX_ID] + plan[pro.UTQA_RES_INDEX_ITEMNUM];
        }
        // If plan level and duration given, cache it as may be used again
        if (type) {
            planTypes[type] = pro.planObjects.planKeys[key];
        }
        return pro.planObjects.planKeys[key] || false;
    },

    getStandardisedTaxInfo(planTaxInfo, type) {
        'use strict';

        type = type |= 0;

        if ((pro.taxInfo === false) || (typeof planTaxInfo !== 'object')) {
            return false;
        }
        if (planTaxInfo.taxInfoObj !== undefined) {
            return planTaxInfo.taxInfoObj;
        }

        if (Array.isArray(planTaxInfo)) {
            planTaxInfo = planTaxInfo[pro.UTQA_RES_INDEX_EXTRAS].taxInfo;
            if (typeof planTaxInfo !== 'object') {
                return false;
            }
        }

        let taxInfoObj = false;

        if (planTaxInfo.taxAmount && planTaxInfo.taxedPrice) {
            planTaxInfo.taxInfoObj = planTaxInfo;
        }

        // {"p": 574, "pn": 499, "mbp": 574, "mbpn": 499, "lp": 1088, "lpn": 946};
        else {
            // divideAllBy100 is idempotent via its dividedBy100 flag, so repeated calls on the
            // same planTaxInfo scale exactly once.
            const {p, pn, lp, lpn} = type === 0 ? pro.divideAllBy100(planTaxInfo) : planTaxInfo;

            if (pn && p) {
                const taxedPriceEuro = p;
                const taxAmountEuro = taxedPriceEuro - pn;
                const taxedPrice = lp || taxedPriceEuro;
                const taxAmount = (lp - lpn) || taxAmountEuro;

                taxInfoObj = {
                    taxAmount,
                    taxedPrice,
                    taxAmountEuro,
                    taxedPriceEuro,
                };
            }
        }

        planTaxInfo.taxInfoObj = taxInfoObj;
        return taxInfoObj;
    },

    /**
     * When it is unknown what type we will receive for a plan, this function will always return the plan level as num
     * @param {Array | Object | string | number} plan - The plan or plan level to return the plan level of
     * @returns {number} - the plan level number
     */
    getPlanLevel(plan) {
        'use strict';
        if (typeof plan === 'number') {
            return plan;
        }
        else if (Array.isArray(plan)) {
            plan = plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL];
        }
        else if (typeof plan === 'object') {
            plan = plan.level;
        }
        return plan | 0;
    },

    /**
     * Checks if the given plan/plan level is in the given filter
     * @param {Array | Object | string | number} plan
     * @param {string} [filter = 'all'] filter - the filter to check the plan against
     * @returns {boolean} - If the plan is in the filter
     */
    planInFilter(plan, filter) {
        'use strict';
        const filterSet = pro.filter.simple[filter || 'all'];
        if (!filterSet) {
            if (d) {
                console.error('Invalid filter: ' + filter);
            }
            return false;
        }
        return filterSet.has(pro.getPlanLevel(plan));
    },

    /**
     * Takes an object and returns the number representation of the bitfield of the features. Unique per feature set
     * @param {Object} features - The object containing the features
     * @returns {number} - The standalone bits
     */
    getStandaloneBits(features) {
        'use strict';
        if (features === false) {
            return 0;
        }
        if (!features || typeof features !== 'object') {
            console.assert(!d, `Invalid features object given to getStandaloneBits: ${features}`);
            return 0;
        }
        const featureNames = Object.keys(features);
        return featureNames.reduce((featureBits, feature) => {
            return featureBits | pro.bfStandalone[feature.toUpperCase()];
        }, 0);
    },

    /**
     *
     * @param {string} type - The name of the plan set to retrive
     * @param {?number} duration - The duration of the plan set to retrieve
     * @returns {Array} - The array of plans in the set
     */
    plansInSet(type, duration) {
        'use strict';
        const durationString = duration ? (duration === 1 ? 'M' : 'Y') : '';
        return pro.filter.plans[type + durationString];
    },

    planSearch: {
        searchedPlans: Object.create(null),
        addPlanToSearch(plan) {
            'use strict';
            const planLevel = plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL];
            const planDuration = plan[pro.UTQA_RES_INDEX_MONTHS];
            const planKey = planLevel + (planDuration ? '_' + planDuration : '');
            if (!pro.planSearch.searchedPlans[planLevel]) {
                pro.planSearch.searchedPlans[planLevel] = plan;
            }
            pro.planSearch.searchedPlans[planKey] = plan;
        },
        reset() {
            'use strict';
            pro.planSearch.searchedPlans = Object.create(null);
        }
    },
    getPlan(planLevel, months) {
        'use strict';
        planLevel |= 0;
        const searchKey = planLevel + (months ? '_' + months : '');

        return pro.planSearch.searchedPlans[searchKey] || false;
    },

    sortPlansByStorage(planObjs) {
        'use strict';
        if (!Array.isArray(planObjs) || !planObjs.length) {
            return planObjs;
        }

        return planObjs.sort((a, b) => {
            a = pro.getPlanObj(a);
            b = pro.getPlanObj(b);
            if (a.level === pro.ACCOUNT_LEVEL_PRO_FLEXI) {
                return 1;
            }
            if (b.level === pro.ACCOUNT_LEVEL_PRO_FLEXI) {
                return -1;
            }
            if (a.storage === b.storage) {
                return a.level - b.level;
            }
            return a.storage - b.storage;
        });
    },

    /**
     * Sorts the plan levels by storage, with flexi then business at the end
     * @param {Array} planLevels - The plan levels to sort
     * @returns {Array} - The sorted plan levels
     */
    sortPlans(planLevels, businessLast) {
        'use strict';

        if (businessLast === undefined) {
            businessLast = true;
        }

        if (!Array.isArray(planLevels)) {
            return [];
        }

        const variablePlans = pro.filter.simple.variableStorage;

        return [...planLevels].sort((a, b) => {
            a = +a;
            b = +b;

            const aIsVariable = variablePlans.has(a);
            const bIsVariable = variablePlans.has(b);

            if (aIsVariable && bIsVariable) {
                return b - a;
            }

            if (aIsVariable) {
                return 1;
            }
            if (bIsVariable) {
                return -1;
            }

            const aObj = pro.getPlanObj(a);
            const bObj = pro.getPlanObj(b);

            if (!aObj || !bObj) {
                if (d) {
                    console.error(`No plan obj found for plan ${aObj ? b : a} ${bObj ? '' : 'or ' + b}`);
                }
                return a - b;
            }

            return aObj.storage - bObj.storage;
        });
    },

    getPlanOfDurationOrLower(planLevel, duration) {
        'use strict';
        const firstPlanOfLevel = pro.getPlanObj(planLevel);
        if (!firstPlanOfLevel) {
            return false;
        }

        return firstPlanOfLevel.durationOptions.reduce((acc, plan) => {
            plan = pro.getPlanObj(plan);
            if (plan && (plan.months <= duration) && (plan.months > acc.months)) {
                return plan;
            }
            return acc;
        }, firstPlanOfLevel) || false;
    },
};

lazy(pro, 'yearlyDiscountPercentage', () => {
    'use strict';
    if (!pro.membershipPlans.length) {
        console.error('yearlyDiscountPercentage called before membershipPlans were loaded.');
        return 0;
    }

    const minYearlyDiscount = Math.min(...pro.filter.plans.proTabY
        .map(p => pro.getPlanObj(p).saveUpToPrecise)
        .filter((d) => d && d >= pro.minimumAcknowledgedDiscount)
    );
    console.assert(
        minYearlyDiscount >= 16 && minYearlyDiscount <= 17,
        `Yearly discount percentage is expected to be 16. Got ${minYearlyDiscount}`
    );
    return minYearlyDiscount;
});

/**
 * Contains the filtering functions, filter types, and plans
 * @property pro.filter
 */
lazy(pro, 'filter', () => {
    'use strict';
    const pf = {

        // contains the filtered plan arrays
        plans: Object.create(null),

        // These are intended to be used in a similar way to transifex strings
        // If 2 arrays are the same but have a different context, please keep them separate.
        // This is to make future updating as straightforward as possible.
        simple: {

            // validPurchases: 11, 12, 13, 4, 1, 2, 3, 101 - plans that are valid to purchase via propay_X
            // Excludes any plans that are not directly purchasable at the url /propay_X. e.g., Business
            validPurchases:
                new Set([
                    pro.ACCOUNT_LEVEL_STARTER, pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL,
                    pro.ACCOUNT_LEVEL_PRO_LITE, pro.ACCOUNT_LEVEL_PRO_I, pro.ACCOUNT_LEVEL_PRO_II,
                    pro.ACCOUNT_LEVEL_PRO_III, pro.ACCOUNT_LEVEL_PRO_FLEXI
                ]),

            validFeatures: new Set([
                pro.ACCOUNT_LEVEL_FEATURE_VPN, pro.ACCOUNT_LEVEL_FEATURE_PWM,
            ]),

            // all: 11, 12, 13, 4, 1, 2, 3, 101, 100 - all currently available plans
            // Excludes any plans that the webclient is not yet ready to support.
            all:
                new Set([
                    pro.ACCOUNT_LEVEL_STARTER, pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL,
                    pro.ACCOUNT_LEVEL_PRO_LITE, pro.ACCOUNT_LEVEL_PRO_I, pro.ACCOUNT_LEVEL_PRO_II,
                    pro.ACCOUNT_LEVEL_PRO_III, pro.ACCOUNT_LEVEL_PRO_FLEXI, pro.ACCOUNT_LEVEL_BUSINESS
                ]),

            // storageTransferDialogs: 11, 12, 13, 4, 1, 2, 3, 101 - plans that should be shown in the storage
            // and transfer upsell dialogs as the min recommended plan
            storageTransferDialogs:
                new Set([
                    pro.ACCOUNT_LEVEL_PRO_LITE, pro.ACCOUNT_LEVEL_PRO_I, pro.ACCOUNT_LEVEL_PRO_II,
                    pro.ACCOUNT_LEVEL_PRO_III, pro.ACCOUNT_LEVEL_PRO_FLEXI
                ]),

            // lowStorageQuotaPlans: 11, 12, 13, 4 - plans that should have their monthly price shown
            // in the storage upsell dialogs
            lowStorageQuotaPlans:
                new Set([
                    pro.ACCOUNT_LEVEL_STARTER, pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL,
                    pro.ACCOUNT_LEVEL_PRO_LITE
                ]),

            // miniPlans: 11 - mini plans available to targeted users
            miniPlans:
                new Set([
                    pro.ACCOUNT_LEVEL_STARTER
                ]),

            // ninetyDayRewind: 11, 12, 13, 4 - plans that have up to 90 days rewind instead of up to 180 days
            ninetyDayRewind:
                new Set([
                    pro.ACCOUNT_LEVEL_STARTER, pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL,
                    pro.ACCOUNT_LEVEL_PRO_LITE
                ]),

            // proPlans: 4, 1, 2, 3, 101 - plans that are in the group "pro"
            proPlans:
                new Set([
                    pro.ACCOUNT_LEVEL_PRO_LITE, pro.ACCOUNT_LEVEL_PRO_I, pro.ACCOUNT_LEVEL_PRO_II,
                    pro.ACCOUNT_LEVEL_PRO_III, pro.ACCOUNT_LEVEL_PRO_FLEXI
                ]),

            // core 12, 13, 4, 1, 2, 3
            // - plans with a set amount of storage and transfer and are available to most or all users
            core:
                new Set([
                    pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL, pro.ACCOUNT_LEVEL_PRO_LITE,
                    pro.ACCOUNT_LEVEL_PRO_I, pro.ACCOUNT_LEVEL_PRO_II, pro.ACCOUNT_LEVEL_PRO_III
                ]),

            // recommend: 1, 2, 3 - plans that are able to be recommended to users
            recommend:
                new Set([
                    pro.ACCOUNT_LEVEL_PRO_I, pro.ACCOUNT_LEVEL_PRO_II, pro.ACCOUNT_LEVEL_PRO_III
                ]),

            // Plans that can show on the pricing page that come under the exclusive offers tab
            excTab: new Set([
                pro.ACCOUNT_LEVEL_STARTER,
            ]),

            // Plans that can show on the pricing page that come under the pro/individual tab
            proTab: new Set([
                pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL, pro.ACCOUNT_LEVEL_PRO_LITE,
                pro.ACCOUNT_LEVEL_PRO_I, pro.ACCOUNT_LEVEL_PRO_II, pro.ACCOUNT_LEVEL_PRO_III,
            ]),

            // Plans that can show on the pricing page that come under the MEGA VPN tab
            vpnTab: new Set([
                pro.ACCOUNT_LEVEL_FEATURE_VPN,
            ]),

            // Plans that can show on the pricing page that come under the MEGA PWM tab
            pwmTab: new Set([
                pro.ACCOUNT_LEVEL_FEATURE_PWM,
            ]),

            // generalStringPlans: 11, 12, 13, 4, 1, 2, 3 - plans that use the general strings for plan information
            generalStringPlans:
                new Set([
                    pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL, // pro.ACCOUNT_LEVEL_STARTER,
                    pro.ACCOUNT_LEVEL_PRO_LITE, pro.ACCOUNT_LEVEL_PRO_I, pro.ACCOUNT_LEVEL_PRO_II,
                    pro.ACCOUNT_LEVEL_PRO_III, pro.ACCOUNT_LEVEL_PRO_FLEXI
                ]),

            // showFeatureInfo: 12, 13, 4, 1, 2, 3, 101 - plans that should show feature info on propay page
            showFeatureInfo:
                new Set([
                    pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL, pro.ACCOUNT_LEVEL_PRO_LITE,
                    pro.ACCOUNT_LEVEL_PRO_I, pro.ACCOUNT_LEVEL_PRO_II, pro.ACCOUNT_LEVEL_PRO_III,
                    pro.ACCOUNT_LEVEL_PRO_FLEXI
                ]),

            // includesFeature: 12, 13, 4, 1, 2, 3, 101 - plans bought via propay_X that include MEGA VPN and MEGA Pass
            // Excludes mini plans, which act as non-Pro
            includesFeature:
                new Set([
                    pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL, pro.ACCOUNT_LEVEL_PRO_LITE,
                    pro.ACCOUNT_LEVEL_PRO_I, pro.ACCOUNT_LEVEL_PRO_II, pro.ACCOUNT_LEVEL_PRO_III,
                    pro.ACCOUNT_LEVEL_PRO_FLEXI
                ]),

            s4Support:
                new Set([
                    pro.ACCOUNT_LEVEL_PRO_LITE, pro.ACCOUNT_LEVEL_PRO_I,
                    pro.ACCOUNT_LEVEL_PRO_FLEXI, pro.ACCOUNT_LEVEL_BUSINESS
                ]),

            variableStorage:
                new Set([
                    pro.ACCOUNT_LEVEL_PRO_FLEXI, pro.ACCOUNT_LEVEL_BUSINESS
                ]),

            // Plans that default to the Business use tab on propay when no prior selection.
            defaultToBusinessUse:
                new Set([
                    pro.ACCOUNT_LEVEL_BUSINESS
                ]),

            obqDialog:
                new Set([
                    pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL, pro.ACCOUNT_LEVEL_PRO_LITE,
                    pro.ACCOUNT_LEVEL_PRO_I, pro.ACCOUNT_LEVEL_PRO_II, pro.ACCOUNT_LEVEL_PRO_III,
                    pro.ACCOUNT_LEVEL_PRO_FLEXI
                ]),
        },

        // Sets of plans to invert (all plans minus specified plans), will then
        // be added to pro.filter.simple, and plan arrays added to pro.filter.plans
        inverted: {
            // Plans that do not see the cancel benefits dialog
            canSeeCancelBenefits:
                new Set([
                    pro.ACCOUNT_LEVEL_STARTER, pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL,
                    pro.ACCOUNT_LEVEL_PRO_FLEXI, pro.ACCOUNT_LEVEL_BUSINESS
                ]),

            // Plans that do not have an icon to show
            hasIcon:
                new Set([
                    pro.ACCOUNT_LEVEL_STARTER, pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL
                ]),

            supportsExpensive:
                new Set([
                    pro.ACCOUNT_LEVEL_STARTER, pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL,
                    pro.ACCOUNT_LEVEL_PRO_LITE
                ]),

            supportsGooglePlay:
                new Set([
                    pro.ACCOUNT_LEVEL_STARTER, pro.ACCOUNT_LEVEL_BASIC, pro.ACCOUNT_LEVEL_ESSENTIAL,
                    pro.ACCOUNT_LEVEL_PRO_FLEXI
                ]),

            // Plans that do not need to be checked for their storage quota for access to propay page
            checkStorage:
                new Set([
                    pro.ACCOUNT_LEVEL_FEATURE_VPN, pro.ACCOUNT_LEVEL_PRO_FLEXI,
                ]),

            // Plans that do not see the cancel subscription survey
            canSeeCancelSubsSurvey:
                new Set([
                    pro.ACCOUNT_LEVEL_BUSINESS
                ]),

            // Plans that show durations that are >= equal to the initially selected duration
            showPlanDurGreaterThanEqual:
                new Set([
                    pro.ACCOUNT_LEVEL_FEATURE_PWM, pro.ACCOUNT_LEVEL_FEATURE_VPN, pro.ACCOUNT_LEVEL_PRO_FLEXI,
                ]),
        },

        superSet: {
            // Plans that are exlusive offiers
            excPlans: ['miniPlans'],

            // Plans that have regular transfer and storage quota
            regular: ['miniPlans', 'core'],
        },

        // Plan sets that will be created dynamically given result of UTQA
        dynamic: {
            // Plans that only have one duration
            singleDurationPlans: new Set(),
        },

        /**
         * Finds the lowest monthly plan that can store the users data, excluding their current plan
         * @param {number} userStorage - The users current storage in bytes
         * @param {string} secondaryFilter - The subset of plans to choose lowest plan from
         * @param {?boolean} ignoreUserLevel - Allow a plan of the users current level to be returned
         * @returns {Array|false} - An array item of the specific plan, or false if no plans found
         */
        lowestRequired(userStorage, secondaryFilter, ignoreUserLevel) {
            secondaryFilter = secondaryFilter || 'all';
            const plans = pro.filter.plans[secondaryFilter + 'M'];
            if (!plans) {
                console.assert(pro.membershipPlans.length, 'Plans not loaded');
                return;
            }
            return plans.find((plan) =>
                (ignoreUserLevel
                    || (plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL] !== u_attr.p))
                && ((plan[pro.UTQA_RES_INDEX_STORAGE] * pro.BYTES_PER_GB) > userStorage)
                || (plan[pro.UTQA_RES_INDEX_ACCOUNTLEVEL] === pro.ACCOUNT_LEVEL_PRO_FLEXI));
        }

    };

    const invertedFilterKeys = Object.keys(pf.inverted);
    const dynamicFilterKeys = Object.keys(pf.dynamic);

    for (let j = 0; j < invertedFilterKeys.length; j++) {

        lazy(pf.simple, invertedFilterKeys[j], () => {

            return new Set([...pro.filter.simple.all].filter((id) =>
                !pro.filter.inverted[invertedFilterKeys[j]].has(id)
            ));
        });
    }

    // Add the dynamic filters to the simple filter. Lazy as they are not ready on init.
    for (let j = 0; j < dynamicFilterKeys.length; j++) {
        lazy(pf.simple, dynamicFilterKeys[j], () => pf.dynamic[dynamicFilterKeys[j]]);
    }

    return Object.setPrototypeOf(pf, null);
});

lazy(pro, 'featureInfo', () => {

    'use strict';

    const feature = {
        vpn: {
            icon: 'sprite-fm-mono icon-shield-thin-outline',
            text: l.mega_vpn
        },
        pwm: {
            icon: 'sprite-fm-mono icon-lock-thin-outline',
            text: l.mega_pwm
        },
        s4: {
            icon: 'sprite-fm-mono icon-bucket-triangle-thin-outline',
            text: l.obj_storage
        },
        meeting: {
            icon: 'sprite-fm-mono icon-video-thin-outline',
            text: l.pr_unrestricted_chat_meetings
        }
    };

    const strings = {
        '100000-trial': [
            {
                icon: 'sprite-fm-mono icon-lock',
                text: l.unlock_secure_browsing
            },
            {
                icon: 'sprite-fm-mono icon-notification',
                text: l.email_before_trial_end
            },
            {
                icon: 'sprite-fm-mono icon-star',
                text: l.sub_start_d_can_cancel,
                getText(planInfo) {
                    return this.text.replace('%1', time2date((Date.now() / 1000) + planInfo.days * 24 * 60 * 60, 2));
                }
            },
        ],
        '100000': [
            {
                text: l.privacy_on_the_go
            },
            {
                text: l.lightning_fast_speeds
            },
            {
                text: l.servers_around_globe
            },
        ],
        '100001-trial': [
            {
                icon: 'sprite-fm-mono icon-lock',
                text: l.free_trial_today_desc
            },
            {
                icon: 'sprite-fm-mono icon-notification',
                text: l.email_before_trial_end
            },
            {
                icon: 'sprite-fm-mono icon-star',
                text: l.free_trial_end_desc,
                getText(planInfo) {
                    return this.text.replace('%1', time2date((Date.now() / 1000) + planInfo.days * 24 * 60 * 60, 2));
                }
            },
        ],
        '100001': [
            {
                icon: 'icon-password-input',
                text: l.pwm_cancel_subfeature1
            },
            {
                icon: 'icon-file-edit-lined',
                text: l.pwm_cancel_subfeature2
            },
            {
                icon: 'icon-sync-large',
                text: l.sync_log_across_devices
            },
        ],
        // Business
        '100': [
            feature.s4,
            feature.meeting
        ],
        // Starter
        '11': [
            feature.vpn,
            feature.meeting
        ]
    };

    for (const plan of pro.filter.simple.generalStringPlans) {
        strings[plan] = pro.filter.simple.s4Support.has(plan)
            ? [
                feature.vpn,
                feature.pwm,
                feature.s4,
                feature.meeting
            ]
            : [
                feature.vpn,
                feature.pwm,
                feature.meeting
            ];
    }

    return strings;
});

/** @property pro.bfStandalone */
lazy(pro, 'bfStandalone', () => {
    'use strict';
    // do not change the order, add new entries at the tail.
    return freeze(makeEnum(['VPN', 'PWM']));
});

lazy(pro, 'yearlyDiscount', () => {
    'use strict';

    let maxYearlyDiscount = 0;
    let minYearlyDiscount = Number.MAX_SAFE_INTEGER;

    for (const plan of pro.filter.plans.proTabY) {
        const yearlyDiscount = pro.calculateSavings([
            plan[pro.UTQA_RES_INDEX_EXTRAS].insdis.dp,
            pro.yearlyDiscountPercentage
        ]);
        maxYearlyDiscount = Math.max(maxYearlyDiscount, yearlyDiscount);
        minYearlyDiscount = Math.min(minYearlyDiscount, yearlyDiscount);
    }

    // Sanity check the discount values in case of unexpected issues
    minYearlyDiscount = minYearlyDiscount >= 1 ? pro.yearlyDiscountPercentage / 100 : minYearlyDiscount;
    maxYearlyDiscount = maxYearlyDiscount <= 0 ? pro.yearlyDiscountPercentage / 100 : maxYearlyDiscount;

    return {
        maxYearlyDiscount,
        minYearlyDiscount
    };
});

/**
 * Pages that pick and pay for a plan, and so honour the pricing page currency selector.
 *
 * @param {String} [name] Page to test, defaults to the page being shown.
 * @returns {Boolean} True on the pricing, propay and business registration pages.
 */
pro.onPurchaseFlowPage = (name) => {
    'use strict';

    name = name || page || '';

    return name === 'pro' || name === 'registerb' || name.includes('propay');
};

/**
 * Apply a currency from the propay path (/propay_3/curr=eur), ignoring one the API did not quote.
 *
 * @returns {void}
 */
pro.applyUrlCurrency = () => {
    'use strict';

    const requested = sessionStorage.getItem('pro.urlCurrency');

    if (!requested) {
        return;
    }

    // Consumed, so a later visit without the parameter is not still bound by it
    sessionStorage.removeItem('pro.urlCurrency');

    const wanted = String(requested).toUpperCase();
    const offered = new Set(['EUR']);

    for (const plan of pro.membershipPlans) {
        if (plan[pro.UTQA_RES_INDEX_LOCALPRICE] && plan[pro.UTQA_RES_INDEX_LOCALPRICECURRENCY]) {
            offered.add(plan[pro.UTQA_RES_INDEX_LOCALPRICECURRENCY]);
        }
    }

    if (!offered.has(wanted)) {
        pro.log(`applyUrlCurrency: ${wanted} is not offered, falling back to the default`);
        return;
    }

    pro.displayEuro = wanted === 'EUR';
};

/**
 * Drop a euro selection, and this listener, once the user leaves the purchase flow.
 *
 * @returns {void}
 */
pro.watchDisplayCurrency = () => {
    'use strict';

    if (pro.displayCurrencyListener) {
        return;
    }

    pro.displayCurrencyListener = mBroadcaster.addListener('pagechange', () => {
        if (pro.onPurchaseFlowPage()) {
            return;
        }

        pro.displayEuro = false;

        mBroadcaster.removeListener(pro.displayCurrencyListener);
        delete pro.displayCurrencyListener;
    });
};
