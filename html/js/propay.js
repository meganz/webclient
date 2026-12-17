pro.propay = {

    DEFAULT_DURATION: 12,

    BITCOIN_GATE_ID: 4,
    ASTROPAY_GATE_ID: 11,

    $page: null,
    $continueButton: null,

    planNum: null,
    selectedPeriod: null,
    planObj: null,
    proBalance: 0,
    selectedProPackage: null,
    pageInitialised: false,

    paymentGateways: {
        primary: null,
        secondary: null,
        tertiary: null,
    },

    gateSupportsTrial: false,

    // Set true when the user clicks Continue while the selected gateway's `countries`
    // list excludes the billing country. Escalates the warning to an error and disables
    // the Continue button; cleared when the user changes country or gateway.
    countryMismatchAttempted: false,

    s4WarningConfirmed: false,

    pageInfo: {
        'initialized': false,
    },

    gatewaysByName: Object.create(null),

    currentGatewayName: null,
    currentGateway: null,

    proPaymentMethod: null,

    loadingPage: false,

    switchers: Object.create(null),

    savedCard: false,

    paymentButtons: new Set(['stripeGP', 'stripeAP']),

    // ECP and Stripe: the API cancels a VPN or Pass sub on these when a plan including it is bought
    autoCancelGateways: new Set([16, 19]),

    // Account levels the user accepted "no trial" on this session; cleared on full reload.
    ignoreTrial: new Set(),

    paymentButton: false,

    useSavedCard: null,
    savedCardInitiated: false,
    sca: false,

    // Cached by getScrollBlock(), dropped when leaving the page
    scrollBlock: null,

    trial: 1,

    usingBalance: false,    // User has not entered into voucher flow, only sees balance
    balanceWasSufficient: false,  // Sticky: true if useBalance() ever held this session.
    balanceStringForDropdown: false,    // Dropdown filled out with the string balance instead of voucher
    userOnPropayPage: null,

    paymentType: null,

    browser: null,
    googlePayBrowsers: new Set(['Chrome', 'Edgium', 'Opera', 'Safari']),
    applePayBrowsers: new Set(['Safari']),

    fixedContinue: false,

    skItems: {},
    continueButtonLoadingReasons: new Set([]),

    storeInitialDuration: false,

    gatewayElmsByName: {
        'stripe': '.payment-stripe-dialog',
        'bitcoin': '.bitcoin-invoice-dialog',
    },

    getGatewayElement(currentGatewayName) {
        'use strict';
        currentGatewayName = currentGatewayName || (this.currentGateway && this.currentGateway.gatewayName);

        if (!currentGatewayName) {
            return '';
        }

        if (['stripeID', 'stripe', 'stripeAP'].includes(currentGatewayName)) {
            return this.gatewayElmsByName.stripe;
        }
        else if (currentGatewayName.includes('astropay')) {
            return this.gatewayElmsByName.astropay;
        }

        return this.gatewayElmsByName[currentGatewayName] || '';
    },
    previousPurchaseProvider: null,

    getPreviousProvider() {
        'use strict';
        this.previousPurchaseProvider = sessionStorage.prevProv;
        return this.previousPurchaseProvider;
    },

    setPreviousProvider(name) {
        'use strict';
        sessionStorage.prevProv = name;
    },

    isVoucherBalance() {
        'use strict';
        return this.currentGateway && this.currentGateway.gatewayId === 0;
    },

    // TODO: This value should be dynamic once fully implemented in API
    requiresBillingAddress: {
        19: true,
        16: true,
        4: true,
    },

    /**
     * Checks if the current gateway and selections support a trial
     * @returns {boolean|object} - Returns false if a trial should not be shown, or the trial object if it should
     */
    shouldShowTrial() {
        return (this.gateSupportsTrial || !this.currentGateway)
            && !pro.propay.discountInfo
            && this.onPropayPage()
            && !this.alreadyOnTrial
            && (this.planObj && this.planObj.trial);
    },

    onPropayPage() {
        'use strict';
        if (pro.propay.userOnPropayPage !== null) {
            return pro.propay.userOnPropayPage;
        }

        pro.propay.userOnPropayPage = page.includes('propay');

        mBroadcaster.once('pagechange', () => {
            pro.propay.userOnPropayPage = null;
        });

        return pro.propay.userOnPropayPage;
    },

    /**
     * The scrolling block of the page, which holds the header so that it scrolls too
     * @returns {Element|null} The perfect scrollbar container
     */
    getScrollBlock() {
        'use strict';

        if (!this.scrollBlock) {
            this.scrollBlock = document.querySelector('#startholder .bottom-page.propay > .bottom-page.content');
        }

        return this.scrollBlock;
    },

    /**
     * Scrolls the desktop page back to the top, remeasuring the scrollbar with it
     * @returns {void}
     */
    scrollToTop() {
        'use strict';

        const scrollBlock = is_mobile ? null : this.getScrollBlock();

        if (scrollBlock) {
            scrollBlock.scrollTop = 0;
            Ps.update(scrollBlock);
        }
    },

    initSwitchers() {
        'use strict';

        const recurringElements = {
            'recurring': {
                $element: $('.recurring', this.$page),
                initialised: true,
            },
            'one-time': {
                $element: $('.one-time', this.$page),
                initialised: true,
            },
            'trial': {
                $element: $('.trial', this.$page),
                initialised: true,
            },
        };

        if (this.switchers.recurring) {
            this.switchers.recurring.remove();
        }

        const defaultState = this.shouldShowTrial()
            ? 'trial'
            : 'recurring';

        this.switchers.recurring = mega.elementSwitcher(
            recurringElements,      // elements
            defaultState,        // default
            'propay-recurring-switcher',        // switcherName
            true);      // hide all elements on initialization

    },


    /**
     * Shows the errors on the page
     * @param {Object | True} reasons - The reasons for the errors, or true to remove all errors
     * @returns {boolean} - Returns true if there are errors, false otherwise
     */
    showErrors(reasons) {
        'use strict';

        reasons = reasons || this.blockFlow();
        $('.error:not(.banner)', this.$page).removeClass('error');
        pro.propay.billing.showErrors();

        if (reasons === true) {
            return false;
        }

        if (!reasons || Object.keys(reasons).length === 0) {
            return false;
        }

        if (reasons.gatewayNeeded) {
            $('.dropdown-wrapper-primary', this.$page).addClass('error');
            $('.dropdown-wrapper-primary .mega-input', this.$page).addClass('error');
        }

        const $billingAddressInfo = $('.billing-address .billing-info', this.$page);
        const $billingAddressErrorMessage = $('.error-message-text', $billingAddressInfo)
            .text(l.enter_billing_address);

        if (reasons.addressNeeded || reasons.addressInvalid || reasons.dobNeeded) {
            if (reasons.dobNeeded) {
                $billingAddressErrorMessage.text(l.further_details_required);
            }
            $billingAddressInfo.addClass('error');
        }

        if (this.isNewAccount) {
            const $accountDetails = $('.account-details', this.$page);

            if (reasons.nameNeeded) {
                $('.name-wrapper', $accountDetails).addClass('error');
            }

            if (reasons.emailNeeded || reasons.emailExists) {
                const $emailWrapper = $('.email-wrapper', $accountDetails);
                const $emailErrorText = $('.error-message-text', $emailWrapper);
                $emailErrorText.text(reasons.emailExists ? l['7869'] : l.enter_valid_email);
                $emailWrapper.addClass('error');
            }
            // good1 is still too weak to be considered valid
            if (reasons.passwordNeeded) {
                this.signup.updatePasswordStrength(reasons.passwordNeeded);
                $('.password-wrapper', $accountDetails).addClass('error');
            }
        }

        const $firstError = $('.error', this.$page);
        if ($firstError.length) {
            $firstError[0].scrollIntoView({behavior: "smooth", block: "center", inline: "nearest"});
        }

        return true;
    },

    blockFlow(skipAccountDetails) {
        'use strict';

        const reasons = Object.create(null);

        if (!this.currentGateway) {
            reasons.gatewayNeeded = 1;
        }

        const currentGateway = this.currentGateway && this.currentGateway.gatewayId;

        if (this.isNewAccount && !skipAccountDetails) {
            const {name, email, password} = this.signup.getNewAccountDetails();

            const nameNeeded = !name || !this.signup.validateName(name);
            const emailNeeded = !email || !this.signup.validateEmail(email);
            const passwordValidity = this.signup.validatePassword(password);
            const passwordNeeded = (typeof passwordValidity === 'string')
                || (passwordValidity.className && passwordValidity.className === 'good1');

            if (passwordNeeded || nameNeeded || emailNeeded) {

                reasons.nameNeeded = nameNeeded;
                reasons.emailNeeded = emailNeeded;
                reasons.passwordNeeded = passwordNeeded && passwordValidity;
            }
        }

        return Object.keys(reasons).length && reasons;
    },

    getPageType() {
        'use strict';

        if (this.gateSupportsTrial && this.planObj.trial) {
            return 'trial';
        }
        return 'regular';
    },

    async getSavedCard() {
        'use strict';

        this.savedCard = await api.req({a: 'cci', v: 3}).then(res => {
            return typeof res.result === 'object'
                ? !!res.result.reuse && res.result
                : false;
        }).catch(() => false);

        // Override the fields given to check the saved card UI states, e.g. an expired or expiring card
        if (d && this.savedCard && localStorage.savedCardUiCheck) {
            const card = tryCatch(() => JSON.parse(localStorage.savedCardUiCheck), false)();

            if (card) {
                this.savedCard = {...this.savedCard, ...card};
            }
        }

        return this.savedCard;
    },

    /**
     * Whether the saved card is selected now (a Stripe sale started now sends its pmid)
     * @returns {Boolean} True when the saved card is selected and no payment button is in use
     */
    usedSavedCard() {
        'use strict';

        return !!(this.useSavedCard && this.savedCard.id && !this.paymentButton);
    },

    /**
     * Get the expiry state of the saved card
     * @returns {Object|false} {text, expired, expiringSoon}, or false if the card has no usable expiry date
     */
    getSavedCardExpiry() {
        'use strict';

        if (!this.savedCard) {
            return false;
        }

        const month = parseInt(this.savedCard.exp_month);
        let year = parseInt(this.savedCard.exp_year);

        if (!(month >= 1 && month <= 12) || !year) {
            return false;
        }

        // exp_year may come through as two digits, e.g. 28 for 2028
        if (year < 100) {
            year += 2000;
        }

        const now = new Date();

        // Card dates are UTC, and stay chargeable until the end of their expiry month
        const monthsLeft = (year - now.getUTCFullYear()) * 12 + month - (now.getUTCMonth() + 1);

        return {
            expired: monthsLeft < 0,
            // Expires by the end of next month, i.e. no more than two months away
            expiringSoon: monthsLeft === 0 || monthsLeft === 1,
            text: `${String(month).padStart(2, '0')}/${String(year).slice(-2)}`
        };
    },

    planNumsByName: {
        'vpn': pro.ACCOUNT_LEVEL_FEATURE_VPN,
        'pwm': pro.ACCOUNT_LEVEL_FEATURE_PWM,
    },

    getPreSelectedDuration() {
        'use strict';
        let selectedPeriod;

        if (sessionStorage.fromOverquotaPeriod) {
            selectedPeriod = parseInt(sessionStorage.fromOverquotaPeriod) || parseInt(pro.proplan.period);
            delete sessionStorage.fromOverquotaPeriod;
        }
        else {
            selectedPeriod = sessionStorage['pro.period'];
        }

        selectedPeriod = parseInt(selectedPeriod) || this.DEFAULT_DURATION;

        const eventId = selectedPeriod === 1 ? 500367 : 500368;
        eventlog(eventId, pro.getProPlanName(this.planNum));


        return selectedPeriod;
    },

    updatePageInfo() {
        'use strict';

        const recurringAllowed = !this.currentGateway || this.currentGateway.supportsRecurring;

        const gatewayId = this.currentGateway && this.currentGateway.gatewayId;

        this.paymentButton = this.currentGateway
            && pro.propay.billing.canProceedToPayment
            && this.paymentButtons.has(this.currentGateway.gatewayName)
            && this.currentGateway.gatewayName;

        const state = this.shouldShowTrial()
            ? 'trial'
            : recurringAllowed ? 'recurring' : 'one-time';

        this.switchers.recurring.showElement(state);

        // Legal text shows only when the Continue button actually completes / redirects payment
        // (Subscribe, Buy with Apple Pay, ecp/astropay/bitcoin redirect, voucher) - not during
        // the Stripe "Continue to payment" intermediate step.
        const concurrentBilling = this.currentGateway
            && pro.propay.billing.showsBillingConcurrently(this.currentGateway.gatewayName);
        const intermediateStep = this.currentGateway
            && !this.paymentButton
            && pro.propay.billing.requiresSecondaryStage(this.currentGateway.gatewayId)
            && !pro.propay.billing.canProceedToPayment
            && !concurrentBilling;
        $('footer .subscription-info', this.$page)
            .toggleClass('hidden', !this.currentGateway)
            .toggleClass('legal-hidden', !!intermediateStep);
        $('.billing-section', this.$page).toggleClass('no-border-bottom', !this.currentGateway);

        const $oneTimeInfo = $('footer div.one-time', this.$page);
        const $recurringInfo = $('footer div.recurring', this.$page);
        const $trialInfo = $('footer div.trial', this.$page);
        // pro_for_duration message now renders at the bottom of the plan card instead of
        // the left-block footer; the footer .one-time wrapper stays empty for the switcher.
        const $proForDuration = $('.right-block .pro-for-duration', this.$page);

        if (state === 'trial') {
            $('span.trial-duration', $trialInfo)
                .text(mega.icu.format(l.days_chat_history_plural, this.planObj.trial.days));
            $('span.plan-price', $trialInfo)
                .text(this.planObj.getFormattedPrice('narrowSymbol')
                    + (((this.planObj.currency === 'EUR') || this.isVoucherBalance()) ? '' : '*')
                    + ' '
                    + this.planObj.currency);
            $('span.plan-months', $trialInfo).text(this.getRecurringDurationWording(this.planObj.months));
            $('span.plan-name', $trialInfo).text(this.planObj.name);
        }
        else {
            $('span.plan-name', $oneTimeInfo).text(this.planObj.name);
            $('span.plan-duration', $oneTimeInfo)
                .text(this.getNumOfMonthsWording((this.discountInfo && this.discountInfo.m) || this.planObj.months));
        }

        $proForDuration.toggleClass('hidden', state !== 'one-time');
        if (state === 'one-time') {
            $('span.plan-name', $proForDuration).text(this.planObj.name);
            $('span.plan-duration', $proForDuration)
                .text(this.getNumOfMonthsWording((this.discountInfo && this.discountInfo.m) || this.planObj.months));
        }

        if (state === 'recurring') {
            let selector = 'span.recurring';
            const planLevel = this.planObj.level;
            $('span', $recurringInfo).addClass('hidden');
            if (pro.getPlanObj(planLevel, 1)) {
                selector += '-monthly';
            }
            if (pro.getPlanObj(planLevel, 12)) {
                selector += '-yearly';
            }
            $(selector, $recurringInfo).removeClass('hidden');
        }

        if (gatewayId === 0) {
            voucherDialog.setPropayWarning();
        }

        if (this.trial !== this.shouldShowTrial()) {
            this.renderPlanInfo();
            this.trial = this.shouldShowTrial();
        }

        this.updateContinueDisabled();

        const hideWarning = (!!this.shouldShowTrial() === !!this.planObj.trial) || !!pro.propay.discountInfo;
        $('.free-trial-unsupported', this.$page).toggleClass('hidden', hideWarning || !!this.alreadyOnTrial);

        this.updateCountryMismatchWarning();

        this.renderLocaleInfo(this.isVoucherBalance());
    },

    /**
    * Process results from the API User Transaction Complete call
    * @param {Object|Number} utcResult The results from the UTC call or a negative number on failure
    * @param {String} saleId The sale ID
    * @param {Boolean} [savedCardSale] Whether the utc call sent the saved card's pmid
    */
    async processUtcResults(utcResult, saleId, savedCardSale) {
        'use strict';

        this.sca = utcResult.sca ? {utcResult, saleId} : false;

        pro.propay.billing.attempts = null;

        const welDlgAttr =
            parseInt(await Promise.resolve(mega.attr.get(u_handle, 'welDlg', -2, true)).catch(nop)) | 0;


        // If the user has purchased a subscription and they haven't seen the welcome dialog before (
        // u_attr[^!welDlg] = 0), set welDlg to 1 which will show it when the psts notification arrives.
        // If the payment fails the welcome dialog will check if the user has a pro plan, and as such should still
        // work as expected.
        if (!welDlgAttr) {
            mega.attr.set('welDlg', 1, -2, true).catch(dump);
        }

        pro.propay.setContinuebuttonText();

        // Handle results for different payment providers
        switch (pro.lastPaymentProviderId) {

            // If using prepaid balance
            case voucherDialog.gatewayId:
                voucherDialog.showSuccessfulPayment();
                break;

            // If Bitcoin provider then show the Bitcoin invoice dialog
            case bitcoinDialog.gatewayId:
                if (typeof utcResult.EUR === 'object' && utcResult.EUR.url) {
                    bitcoinDialog.storeUtcResult(utcResult);
                    bitcoinDialog.redirectToSite();
                }
                else {
                    bitcoinDialog.processUtcResult(utcResult);
                }
                break;

            // If Dynamic/Union Pay provider then redirect to their site
            case unionPay.gatewayId:
                unionPay.redirectToSite(utcResult);
                break;

            // If credit card provider
            case cardDialog.gatewayId:
                cardDialog.processUtcResult(utcResult);
                break;

            // If paysafecard provider then redirect to their site
            case paysafecard.gatewayId:
                paysafecard.redirectToSite(utcResult);
                break;

            // If AstroPay result, redirect
            case astroPayDialog.gatewayId:
                astroPayDialog.processUtcResult(utcResult);
                break;

            // If Ecomprocessing result, redirect
            case addressDialog.gatewayId:
                addressDialog.processUtcResult(utcResult);
                break;

            // If tpay, redirect to the site
            case tpay.gatewayId:
                tpay.redirectToSite(utcResult);
                break;

            // If 6media, redirect to the site
            case directReseller.gatewayId:
                directReseller.redirectToSite(utcResult);
                break;

            // If sabadell, redirect to the site
            case sabadell.gatewayId:
                sabadell.redirectToSite(utcResult);
                break;

            case addressDialog.gatewayId_stripe:
                if (!this.sca) {
                    addressDialog.processUtcResult(utcResult, true, saleId, savedCardSale);
                }
                break;
        }
    },

    sendPurchaseToApi(paymentTypeId) {
        'use strict';

        const startTime = performance.now();

        if (paymentTypeId === undefined) {
            console.error('No payment type ID provided for purchase');
            return;
        }

        if (!this.proPaymentMethod || !this.currentGateway || (this.currentGateway.gatewayId !== paymentTypeId)) {
            return;
        }

        const isBusinessOrFlexi = u_attr && (u_attr.b || u_attr.pf);

        if (isBusinessOrFlexi) {
            const currentPlanName = pro
                .getProPlanName(u_attr.b ? pro.ACCOUNT_LEVEL_BUSINESS : pro.ACCOUNT_LEVEL_PRO_FLEXI);

            pro.dialog.show(
                l.already_have_x_sub.replace('%1', currentPlanName),
                l.cant_sub_aready_on_pf_or_b.replace('%1', currentPlanName),
                l.ok_button,
                () => {
                    fm_fullreload();
                },
                'error'
            );
            return;
        }

        if (!u_attr) {
            console.error('No user account found');
            return;
        }

        const requiresAccount = this.signup.checkPaymentType();
        if (((this.currentGateway.gatewayId === this.BITCOIN_GATE_ID)) && this.isNewAccount && requiresAccount === 1) {
            sessionStorage.setItem('acc_creation_bitcoin', '1');
            window.location.reload();
            return;
        }

        this.skItems.continueBtn.startLoad('purchase');

        // The card choice as this sale starts (saved card id or false); it can change while uts/utc are in flight
        const savedCardId = this.usedSavedCard() && this.savedCard.id;

        // TODO: Show inline loading dialog for stripe and bitcoin

        const apiId = this.planObj.id;
        const activation = this.flexi.getActivation();
        const price = activation
            ? Math.round(activation.euro.gross * 100) / 100
            : (this.planObj.taxInfo || Object.create(null)).taxedPriceEuro || this.planObj.priceEuro;
        const currency = 'EUR';
        const itemNum = this.planObj.itemNum;
        const discountInfo = pro.propay.getDiscount();

        let discountedPriceUsed = price;
        if (discountInfo) {
            const {edtp, ldtp} = discountInfo;

            discountedPriceUsed = (!this.isVoucherBalance() && ldtp) || edtp;
        }

        if (this.currentGateway.minimumEURAmountSupported
            && (discountedPriceUsed < this.currentGateway.minimumEURAmountSupported)) {

            console.error(`Attempting to pay ${discountedPriceUsed} EUR, but the minimum amount supported` +
                `by ${this.currentGateway.displayName} is ${this.currentGateway.minimumEURAmountSupported} EUR`);
            eventlog(501028, JSON.stringify({discount: this.discountInfo, discountedPriceUsed}));
        }

        // Convert from boolean to integer for API
        const fromBandwidthDialog = ((Date.now() - parseInt(localStorage.seenOverQuotaDialog)) < 2 * 3600000) ? 1 : 0;
        const fromPreWarnBandwidthDialog = ((Date.now() - parseInt(localStorage.seenQuotaPreWarn)) < 2 * 36e5) ? 1 : 0;

        // uts = User Transaction Sale
        const utsRequest = {
            m,
            a: 'uts',
            it: itemNum,
            si: apiId,
            p: price,
            c: currency,
            bq: fromBandwidthDialog,
            pbq: fromPreWarnBandwidthDialog,
            b2b: pro.propay.billing.isBusinessUse ? 1 : 0,
            tn: pro.propay.billing.getTaxNumberForApiReq(),
            iso: pro.propay.billing.country,
            cc: pro.propay.billing.country,
            inv: ['business', 'invoice'].includes(pro.propay.billing.getBillingType()) ? 1 : 0,
        };

        if (this.planObj.level === pro.ACCOUNT_LEVEL_PRO_FLEXI) {
            utsRequest.v = 1;

            // Without num the API prices storage alone; it adds num[2] to the storage blocks it counts
            if (activation && activation.overage === 'transfer') {
                utsRequest.num = [0, 0, activation.blocks.transfer - activation.blocks.storage];
            }
        }

        // State is stored as `${country}-${state}` (e.g. "US-CA") - send just the state code,
        // matching the format used in the `utc` extra payload.
        const billingState = pro.propay.billing.state;
        if (billingState) {
            utsRequest.state = billingState.split('-')[1] || billingState;
        }

        if (mega.uaoref) {
            utsRequest.uao = escapeHTML(mega.uaoref);
        }

        // If the plan was chosen immediately after registration, add an 'fr' (from registration) log to the request
        if (pro.propay.planChosenAfterRegistration) {
            utsRequest.fr = 1;
        }
        if (localStorage.keycomplete) {
            delete localStorage.keycomplete;
        }

        // Add the discount information to the User Transaction Sale request

        if (discountInfo && discountInfo.dc) {
            utsRequest.dc = discountInfo.dc;
        }

        const setValues = (extra, saleId) => {

            const enteredBillingInfo = pro.propay.billing.getEnteredBillingInfo();

            // Baseline for every gateway; gateway-specific overrides below still win.
            Object.assign(extra, pro.propay.billing.getExtraForApi());

            if (this.proPaymentMethod === 'voucher' || this.proPaymentMethod === 'pro_prepaid') {
                pro.lastPaymentProviderId = 0;
            }
            else if (this.proPaymentMethod === 'bitcoin') {
                pro.lastPaymentProviderId = 4;
                Object.assign(extra, addressDialog.extraDetails);
                extra.pm = this.currentGateway.gatewayName;
                extra.recurring = false;
                extra.dob = enteredBillingInfo.dateOfBirth;
            }
            else if (this.proPaymentMethod === 'perfunctio') {
                pro.lastPaymentProviderId = 8;
            }
            else if (this.proPaymentMethod === 'dynamicpay') {
                pro.lastPaymentProviderId = 5;
            }
            else if (this.proPaymentMethod === 'fortumo') {
                // pro.lastPaymentProviderId = 6;
                // Fortumo does not do a utc request, we immediately redirect
                fortumo.redirectToSite(saleId);
                return false;
            }
            else if (this.proPaymentMethod === 'infobip') {
                // pro.lastPaymentProviderId = 9;
                // Centili does not do a utc request, we immediately redirect
                centili.redirectToSite(saleId);
                return false;
            }
            else if (this.proPaymentMethod === 'paysafecard') {
                pro.lastPaymentProviderId = 10;
            }
            else if (this.proPaymentMethod === 'tpay') {
                pro.lastPaymentProviderId = tpay.gatewayId; // 14
            }
            else if (this.proPaymentMethod.indexOf('directreseller') === 0) {
                pro.lastPaymentProviderId = directReseller.gatewayId; // 15
            }

            // If AstroPay, send extra details
            else if (this.proPaymentMethod.indexOf('astropay') > -1) {
                pro.lastPaymentProviderId = astroPayDialog.gatewayId;
                extra.bank = astroPayDialog.selectedProvider.extra.code;
                extra.name = astroPayDialog.fullName;
                extra.address = astroPayDialog.address;
                extra.city = astroPayDialog.city;
                extra.cpf = astroPayDialog.taxNumber;
                extra.phone = astroPayDialog.phoneNumber;
                extra.country = pro.propay.billing.country;
            }

            // If Ecomprocessing, send extra details
            else if (this.proPaymentMethod.indexOf('ecp') === 0) {
                pro.lastPaymentProviderId = addressDialog.gatewayId;
                Object.assign(extra, addressDialog.extraDetails);
            }
            else if (this.proPaymentMethod.indexOf('sabadell') === 0) {
                pro.lastPaymentProviderId = sabadell.gatewayId; // 17

                // If the provider supports recurring payments set extra.recurring as true
                extra.recurring = true;
            }
            else if (this.proPaymentMethod.toLowerCase().indexOf('stripe') === 0) {
                Object.assign(extra, addressDialog.extraDetails);
                pro.lastPaymentProviderId = addressDialog.gatewayId_stripe;

                // Do not set pmid if user is not using a saved card
                if (savedCardId) {
                    extra.pmid = savedCardId;
                }
                if (!this.currentGateway.supportsRecurring) {
                    extra.recurring = false;
                }
                extra.pm = this.currentGateway.gatewayName;
            }

            return true;
        };

        // Set once the utc call carries a pmid, so a reported failure can be confirmed
        let savedCardSaleId = null;

        // Setup the 'uts' API request
        api.screq(utsRequest)
            .then(({result: saleId}) => {

                if (!this.currentGateway || (this.currentGateway.gatewayId !== paymentTypeId)) {
                    if (d) {
                        console.warn('Gateway was changed during loading, do not proceed');
                    }
                    return;
                }

                if ((this.usedSavedCard() && this.savedCard.id) !== savedCardId) {
                    pro.log('sendPurchaseToApi: card choice changed during uts, sale dropped');
                    this.skItems.continueBtn.endLoad('purchase');
                    return;
                }

                if (saleId.result) {
                    saleId = saleId.result;
                }

                // Extra gateway specific details for UTC call
                var extra = {};

                if (!setValues(extra, saleId)) {
                    return false;
                }

                // If saleId is already an array of sale IDs use that, otherwise add to an array
                const saleIdArray = Array.isArray(saleId) ? saleId : [saleId];

                if (extra.pmid) {
                    savedCardSaleId = saleIdArray;
                }

                extra.taxCode = pro.propay.billing.getTaxNumberForApiReq();

                // Server reads taxCode/country/state from extra; top-level cc/state stays for back-compat.
                const {country: billingCountry, state: rawState} = pro.propay.billing;
                if (billingCountry) {
                    extra.country = billingCountry;
                }
                const strippedState = typeof rawState === 'string' && rawState.split('-')[1];
                const {countriesWithStates} = RegionsCollection;
                const stateValid = strippedState && countriesWithStates
                    && countriesWithStates[billingCountry]
                    && countriesWithStates[billingCountry].includes(strippedState);
                if (stateValid) {
                    extra.state = strippedState;
                }

                // Complete the transaction
                const utcReqObj = {
                    a: 'utc',                       // User Transaction Complete
                    s: saleIdArray,                 // Array of Sale IDs
                    m: pro.lastPaymentProviderId,   // Gateway number
                    bq: fromBandwidthDialog,        // Log for bandwidth quota triggered
                    extra,                           // Extra information for the specific gateway
                    cc: billingCountry,
                };

                const discountInfo = pro.propay.getDiscount();
                if (discountInfo && discountInfo.dc) {
                    utcReqObj.dc = discountInfo.dc;
                }

                if (stateValid) {
                    utcReqObj.state = strippedState;
                }

                return api.screq(utcReqObj).then(({result}) => {
                    if (!this.currentGateway || (this.currentGateway.gatewayId !== paymentTypeId)) {
                        if (d) {
                            console.warn('Gateway was changed during loading, do not proceed');
                        }
                        return;
                    }
                    if (!this.onPropayPage()) {
                        if (d) {
                            console.warn('Left the propay page during loading, do not proceed');
                        }
                        addressDialog.closeStripeWidget();
                        return;
                    }
                    // EUR 0 is a completed sale, so it still shows its result
                    if (!savedCardId && this.usedSavedCard() && result.EUR !== 0) {
                        pro.log('sendPurchaseToApi: saved card chosen during utc, card form not loaded');
                        this.skItems.continueBtn.endLoad('purchase');
                        return;
                    }
                    return this.processUtcResults(result, saleId, !!savedCardSaleId).then(() => {
                        const shouldEndLoading = [
                            bitcoinDialog.gatewayId,
                            cardDialog.gatewayId,
                            astroPayDialog.gatewayId,
                            addressDialog.gatewayId,
                        ];

                        if (shouldEndLoading.includes(pro.lastPaymentProviderId)) {
                            this.skItems.continueBtn.endLoad('purchase');
                        }
                        // Null when propay was re-entered while the result was handled
                        if (pro.propay.currentGateway) {
                            eventlog(501135, JSON.stringify({
                                gateway: pro.propay.currentGateway.gatewayName,
                                loadingTime: Math.round(performance.now() - startTime)
                            }));
                        }
                    });
                });
            })
            .catch((ex) => {

                if (!savedCardId && this.usedSavedCard()) {
                    pro.log('sendPurchaseToApi: new-card sale failed after saved card chosen, error dropped', ex);
                    this.skItems.continueBtn.endLoad('purchase');
                    return;
                }
                if (savedCardSaleId) {
                    return addressDialog.recoverSavedCardSale(savedCardSaleId)
                        .catch(() => {
                            throw ex;
                        })
                        .then((recovered) => {
                            if (!recovered && this.onPropayPage()) {
                                throw ex;
                            }
                        });
                }
                throw ex;
            })
            .catch((ex) => {
                console.error(ex);

                // Default error is "Something went wrong. Try again later..."
                let errorMessage;

                // Handle specific discount errors
                if (ex === EEXPIRED) {
                    // The discount code has expired.
                    errorMessage = l[24675];
                }
                else if (ex === EEXIST) {
                    // This discount code has already been redeemed.
                    errorMessage = l[24678];
                }
                else if (ex === EOVERQUOTA && pro.lastPaymentProviderId === voucherDialog.gatewayId) {

                    // Insufficient balance, try again...
                    errorMessage = l[514];
                }
                else {
                    errorMessage = ex < 0 ? api_strerror(ex) : ex;
                }

                // Hide the loading overlay and show an error
                pro.propay.hideLoadingOverlay();

                eventlog(500717, String(ex));

                tell(errorMessage);

                // Usage may have crossed a block since the page loaded: re-price the card for the retry
                if (ex === EINCOMPLETE && this.planObj.level === pro.ACCOUNT_LEVEL_PRO_FLEXI && this.onPropayPage()) {
                    this.flexi.loadUsage().then(() => this.renderPlanInfo()).catch(dump);
                }

                this.skItems.continueBtn.endLoad('purchase');
            });
    },

    setPlanFromUrl() {
        'use strict';

        const pageParts = page.split('_');

        if (pageParts[1] === undefined) {
            return false;
        }

        if (parseInt(pageParts[2])) {
            sessionStorage.fromOverquotaPeriod = pageParts[2];
        }

        const proNum = this.planNumsByName[pageParts[1]] || parseInt(pageParts[1]);

        if ((mega.flags
            && (mega.flags.pf !== 1))
            && (proNum === pro.ACCOUNT_LEVEL_PRO_FLEXI)) {
            return false;
        }

        const validNums = new Set([
            ...pro.filter.simple.validPurchases,
            ...pro.filter.simple.validFeatures
        ]);

        // Check the URL has propay_XXX format
        if (validNums.has(proNum)) {

            // Get the Pro number e.g. 2 then the name e.g. Pro I - III, Pro Lite, Pro Flexi etc
            pro.propay.planNum = proNum;

            return true;
        }

        return false;
    },

    /**
     * Get the event ID to log for the propay_x page visit
     * @param {Number} planNum The plan number e.g. 1, 2, 3, 4, 11, 12, 13, 101
     * @returns {Number} The event ID to log the propay_x page visit against
     */
    getPropayPageEventId: (planNum) => {
        'use strict';

        switch (planNum) {
            case 1:     // Pro I
                return 500440;
            case 2:     // Pro II
                return 500441;
            case 3:     // Pro III
                return 500442;
            case 4:     // Pro Lite
                return 500439;
            case 11:    // Starter
                return 500436;
            case 12:    // Basic
                return 500437;
            case 13:    // Essential
                return 500438;
            case 101:   // Pro Flexi
                return 500443;
            case 100000: // VPN
                return 500472;
            case 100001: // Pass
                return 500792;
            default:    // Other plan
                return 500473;
        }
    },

    shouldShowTrialBlocker: (blockerText, blockerTitle) => {
        'use strict';

        const trialExpected = !sessionStorage[`noTrial${pro.propay.planNum}`] && !pro.propay.discountInfo;

        return !pro.propay.ignoreTrial.has(pro.propay.planNum)
            && !pro.filter.simple.validPurchases.has(pro.propay.planNum)
            && (!pro.propay.trial && trialExpected)
            && !blockerText
            && !blockerTitle;
    },

    showFeatureWarning(title, text, cancelTxt, proceedText) {
        'use strict';


        return new Promise((resolve) => {

            if (!pro.propay.onPropayPage()) {
                resolve(-1);
                return;
            }

            let cancel;
            if (cancelTxt) {
                cancel = {
                    label: cancelTxt,
                };
            }

            const dialog = new MDialog({
                cancel,
                ok: {
                    label: proceedText || l[81],
                    callback: () => {
                        resolve(1);
                    }
                },
                onclose: () => {
                    if (pro.propay.onPropayPage()) {
                        resolve(2);
                    }
                },
                titleClasses: 'pt-4',
                setContent() {
                    this.title = title;

                    if (is_mobile) {
                        const mobileTextWrapper = document.createElement('div');
                        mobileTextWrapper.append(parseHTML(text));
                        this.slot = mobileTextWrapper;
                    }
                    else {
                        const slot = document.createElement('p');
                        slot.className = 'px-12 information';
                        $(slot).safeHTML(text);
                        this.slot = slot;
                    }
                }
            });

            dialog.show();
        });
    },

    /**
     * Check the current single feature status, and show the warning dialog if needed
     * @param {number} featureNum - The feature number
     * @param {boolean} shouldShowWarning - Whether to show the warning or not
     * @param {string} title - An override for the warning title
     * @param {string} body - An override for the warning body
     * @param {function} resolve - The resolve function for the parent promise
     */
    checkStatusAndShowDialog(featureNum, shouldShowWarning, title, body, resolve) {
        'use strict';

        pro.propay.checkCurrentFeatureStatus(featureNum)
            .then(({currentSub}) => {

                if (!shouldShowWarning) {
                    // A trial sub too: it renews into a paid one, and a failed renewal is still retried
                    shouldShowWarning = !!currentSub;
                }

                // If the warning should not be shown, or the user has left the payment page, resolve with 0
                if (!shouldShowWarning || !pro.propay.onPropayPage()) {
                    resolve(0);
                    return;
                }

                const dialog = new MDialog({
                    ok: {
                        label: l[507],
                        callback: () => {
                            resolve(1);
                            return true;
                        }
                    },
                    onclose: () => {
                        resolve(2);
                    },
                    cancel: {
                        label: l.msg_dlg_cancel,
                        callback: () => {
                            resolve(2);
                        }
                    },
                    titleClasses: 'pt-4',
                    setContent() {
                        const strings = pro.propay.warningStrings[featureNum];
                        this.title = title || strings.added_title;
                        const text = body || pro.propay.getHeldSubsBody(
                            [currentSub],
                            strings.auto_cancel_text,
                            strings.to_disable_text
                        );

                        if (is_mobile) {
                            const mobileTextWrapper = document.createElement('div');
                            mobileTextWrapper.append(parseHTML(text));
                            this.slot = mobileTextWrapper;
                        }
                        else {
                            const slot = document.createElement('p');
                            slot.className = 'px-12';
                            $(slot).safeHTML(text);
                            this.slot = slot;
                        }
                    }
                });

                loadingDialog.hide('propayReady');
                dialog.show();
            }).catch((ex) => {
                pro.log('checkStatusAndShowDialog: held VPN/Pass sub check failed, warning skipped', ex);
                resolve(0);
            });
    },

    async handleMultipleFeatures(userFeatures) {
        'use strict';

        // Cache the user plan info to avoid multiple API calls
        await pro.propay.getUserPlanInfo();

        return userFeatures.filter(feature => {
            const {currentSub} = pro.propay.checkUserFeature(pro.propay.planNumsByName[feature]);

            // A trial sub too: it renews into a paid one, and a failed renewal is still retried
            return !!currentSub;
        });
    },

    /**
    * Checks whether the user has multiple active features, and proceeds to check features and show the warning dialog
    * if needed
    * @param {string | number} feature - The feature name or number
    * @returns {Promise<0|1|2>} // Returns 0 if the feature is not enabled, 1 if OK clicked and 2 if Cancel clicked
    */
    checkMultiFeatures: (feature) => {
        'use strict';

        return new Promise((resolve) => {

            const userFeatures = Array.from(pro.proplan2.getUserFeature());
            const userFeatureCount = userFeatures.length;


            let shouldShowWarning = false;
            let title;
            let body;
            let featureNum;

            // User has multiple active features
            if (userFeatureCount > 1) {
                // Currently awaiting content and logic for this case
                if (userFeatureCount === 2) {
                    // shouldShowWarning = true;
                    pro.propay.handleMultipleFeatures(userFeatures).then((validFeatures) => {

                        // const validFeatures = await
                        const numValidFeatures = validFeatures.length;
                        if (numValidFeatures === 0) {
                            resolve(0);
                            return;
                        }
                        else if (numValidFeatures === 2) {
                            const planNumsByName = pro.propay.planNumsByName;

                            // VPN first, as the body names them
                            const feature1Name = pro.getProPlanName(planNumsByName.vpn);
                            const feature2Name = pro.getProPlanName(planNumsByName.pwm);
                            shouldShowWarning = true;
                            title = l.already_have_two_features_h
                                .replace('%1', feature1Name)
                                .replace('%2', feature2Name);

                            const subs = [planNumsByName.vpn, planNumsByName.pwm].map(n =>
                                pro.propay.checkUserFeature(n).currentSub);

                            body = pro.propay.getHeldSubsBody(
                                subs,
                                l.vpn_pwm_auto_cancel_on_purchase,
                                l.already_have_two_features_b
                                    .replace('%1', feature1Name)
                                    .replace('%2', feature2Name)
                            );
                        }
                        else if (numValidFeatures > 2) {
                            // Currently awaiting content and logic for this case, as we only have 2 features so far
                            console.warn('User somehow has more than 2 active features: ', validFeatures);
                        }
                        else {
                            feature = validFeatures[0];
                            featureNum = pro.propay.planNumsByName[feature];
                        }
                        pro.propay.checkStatusAndShowDialog(featureNum, shouldShowWarning, title, body, resolve);
                    }).catch((ex) => {
                        pro.log('checkMultiFeatures: held VPN/Pass subs check failed, warning skipped', ex);
                        resolve(0);
                    });
                }
            }
            else if (pro.proplan2.getUserFeature(feature)) {
                featureNum = typeof feature === 'string' ? pro.propay.planNumsByName[feature] : feature;
                pro.propay.checkStatusAndShowDialog(featureNum, shouldShowWarning, title, body, resolve);
            }
            else {
                resolve(0);
            }
        });
    },

    /**
     * Pick the body of the warning on a validPurchases plan's page for a user with a MEGA VPN and/or MEGA Pass sub
     * @param {Array<Object>} subs The uq rows of the held subs, VPN first when both are held
     * @param {String} autoCancelText Says the subs are cancelled automatically when this plan is bought
     * @param {String} cancelText Asks the user to cancel the subs
     * @returns {String} The body to show
     */
    getHeldSubsBody(subs, autoCancelText, cancelText) {
        'use strict';

        // Mini plans act as non-Pro, so buying one does not cancel a VPN or Pass sub
        if (!pro.filter.simple.includesFeature.has(pro.propay.planNum)) {
            return cancelText;
        }

        const notAutoCancelled = subs.filter(({gwid}) => !pro.propay.autoCancelGateways.has(gwid));
        if (!notAutoCancelled.length) {
            return autoCancelText;
        }

        const inStores = notAutoCancelled.every(({gwid}) => gwid === 2 || gwid === 3);
        if (inStores && notAutoCancelled.length < subs.length) {
            return pro.propay.autoCancelGateways.has(subs[0].gwid)
                ? l.vpn_auto_cancel_pwm_in_store
                : l.pwm_auto_cancel_vpn_in_store;
        }

        // A store sub must be cancelled in the store; cancelText asks for the rest, and for both if mixed
        return inStores ? l.warning_has_subs_with_3p : cancelText;
    },

    /**
     * Work out whether the user already holds the feature they are about to buy
     * @param {Object|false} currentSub The user's subscription to the feature
     * @param {Object|false} currentPlan The user's plan for the feature, only set when there is no subscription
     * @param {Number} now The current time, in seconds
     * @returns {'paid'|'trial'|false} What the user already holds, or false if buying it is fine
     */
    getHeldFeatureStatus(currentSub, currentPlan, now) {
        'use strict';

        if ((currentSub && !currentSub.is_trial) || (currentPlan && !currentPlan.is_trial)) {
            return 'paid';
        }

        // A cancelled trial runs on until it expires, so it is still a trial the user is on
        const trialEnd = currentSub ? currentSub.next : currentPlan && currentPlan.expires;

        return trialEnd >= now ? 'trial' : false;
    },

    async checkFeatureEligibility(userHasFeature, planHasFeature, feature) {
        'use strict';

        let blockerTitle;
        let blockerText;
        let btnLabel;
        let btnLabelCancel;
        let canContinue = false;

        const isProUser = u_attr && u_attr.p && !u_attr.b;
        const warningStrings = pro.propay.warningStrings[feature];

        if (!planHasFeature && !userHasFeature) {
            return;
        }

        if (isProUser && planHasFeature && !pro.filter.simple.validPurchases.has(pro.propay.planNum)) {
            blockerTitle = warningStrings.added_title;
            blockerText = warningStrings.is_attached_text;
        }
        else if (!isProUser && userHasFeature) {
            if (pro.filter.simple.validPurchases.has(pro.propay.planNum)) {
                const status = await pro.propay.checkMultiFeatures(feature);

                if (status === 2) { // The user refused to proceed
                    loadSubPage('pro');
                    return;
                }
            }
            else if (planHasFeature) {

                const {currentSub, currentSubMobile, currentPlan} =
                    await pro.propay.checkCurrentFeatureStatus(feature);
                const heldStatus = pro.propay.getHeldFeatureStatus(currentSub, currentPlan, unixtime());

                if (heldStatus === 'paid') {
                    blockerTitle = warningStrings.added_title;
                    blockerText = warningStrings.added_text;
                }
                else if (heldStatus === 'trial') {
                    blockerTitle = warningStrings.on_trial_title;

                    // A store trial is not cancelled by buying on the web, so the store warning wins
                    blockerText = currentSubMobile ? l.warning_has_subs_with_3p : l.free_trial_active_charged_today;
                    btnLabel = l.subscribe_and_pay;
                    btnLabelCancel = l.msg_dlg_cancel;
                    canContinue = true;

                    // Subscribe and pay charges now, though the API still offers a store trial user a trial;
                    // a late reply from another propay page must not mark this one
                    if (feature === pro.propay.planNum) {
                        pro.propay.alreadyOnTrial = true;
                    }
                }
            }
        }

        if (pro.propay.shouldShowTrialBlocker(blockerText, blockerTitle)) {
            blockerTitle = l.free_trial_unavailable;
            blockerText = l.subs_to_make_online_life_x;
            btnLabel = l.subscribe_btn;
            btnLabelCancel = l.msg_dlg_cancel;
            canContinue = true;
        }

        if (blockerText) {
            return {
                blockerTitle,
                blockerText,
                btnLabel,
                btnLabelCancel,
                canContinue,
            };
        }

        return false;
    },

    checkUserFeature(planLevel) {
        'use strict';

        if (!pro.propay.currentPlanData) {
            console.error('Must call getUserPlanInfo before checkUserFeature');
            return;
        }

        const {subs, plans} = pro.propay.currentPlanData;

        let currentSub = false;
        let currentSubMobile = false;
        let currentPlan = false;

        for (let i = 0; i < subs.length; i++) {
            const sub = subs[i];
            if ((sub.al + pro.getStandaloneBits(sub.features)) === planLevel) {
                const gateway = sub.gwid;
                if ((gateway === 2) || (gateway === 3)) {
                    currentSubMobile = sub;
                }
                currentSub = sub;
                break;
            }
        }

        if (!currentSub) {
            currentPlan = plans.find((plan) => {
                return (plan.al + pro.getStandaloneBits(plan.features)) === planLevel;
            }) || false;
        }

        return {
            currentSub,
            currentSubMobile,
            currentPlan,
        };

    },

    async getUserPlanInfo() {
        'use strict';

        if (!pro.propay.currentPlanData) {
            pro.propay.currentPlanData = await M.getUserPlanInfo().then(({subs, plans}) => {
                return {subs, plans};
            });
        }
        return pro.propay.currentPlanData;
    },

    async checkCurrentFeatureStatus(planLevel) {
        'use strict';

        await pro.propay.getUserPlanInfo();
        return pro.propay.checkUserFeature(planLevel);
    },

    async checkUserFeatures() {
        'use strict';

        const userHasVpn = pro.proplan2.getUserFeature('vpn');
        const userHasPwm = pro.proplan2.getUserFeature('pwm');

        let strings;

        pro.propay.trial = pro.getPlan(pro.propay.planNum)[pro.UTQA_RES_INDEX_EXTRAS].trial;

        /** @todo this should be an actual 'plan has-feature' check */
        if (pro.propay.planNum === pro.ACCOUNT_LEVEL_FEATURE_VPN) {
            strings = await pro.propay.checkFeatureEligibility(
                userHasVpn, true, pro.propay.planNum);
        }
        else if (pro.propay.planNum === pro.ACCOUNT_LEVEL_FEATURE_PWM) {
            strings = await pro.propay.checkFeatureEligibility(
                userHasPwm, true, pro.propay.planNum);
        }
        else if (userHasVpn) {
            strings = await pro.propay.checkFeatureEligibility(
                userHasVpn, true, pro.ACCOUNT_LEVEL_FEATURE_VPN);
        }
        else if (userHasPwm) {
            strings = await pro.propay.checkFeatureEligibility(
                userHasPwm, true, pro.ACCOUNT_LEVEL_FEATURE_PWM);
        }

        if (strings) {
            const status = await pro.propay.showFeatureWarning(
                strings.blockerTitle, strings.blockerText, strings.btnLabelCancel, strings.btnLabel);

            if (status === 2 || !strings.canContinue) {
                loadSubPage('pro');
                return false;
            }
            // User left propay page
            else if (status === -1) {
                return false;
            }
        }

        pro.propay.loading = false;

        const propayPageVisitEventId = pro.propay.getPropayPageEventId(pro.propay.planNum);
        eventlog(propayPageVisitEventId);

        return true;
    },

    async loadPlansAndCheckStorage() {
        'use strict';

        // TODO: replace with trycatch
        try {
            // Fetch storage quota and membership plans in parallel
            const [storage] = await Promise.all([
                this.flexi.loadUsage(),
                u_attr && voucherDialog.getLatestBalance(),
                pro.loadMembershipPlans(),
                !u_type && M.require('zxcvbn_js')
            ]);

            this.planObj = pro.getPlanOfDurationOrLower(this.planNum, this.getPreSelectedDuration());

            // If no plan of selected duration or lower found, see if there are any plans of the same level
            if (!this.planObj) {
                this.planObj = pro.getPlanObj(this.planNum);

                // If no plan found for the selected level, exit early
                if (!this.planObj) {
                    console.error('No plan found for selected level');
                    return false;
                }
            }

            if (this.storeInitialDuration) {
                this.initialDuration = this.planObj.months;
                delete this.storeInitialDuration;
            }
            else {
                this.initialDuration = sessionStorage['pro.initialDuration'] | 0;
                delete sessionStorage['pro.initialDuration'];
            }

            this.selectedPeriod = this.planObj.months;
            this.selectedProPackage = this.planObj.planArray;

            await this.checkUserFeatures();

            // Check storage against the plan and handle the result
            const enoughStorage = storage && checkPlanStorage(storage.used, this.planNum);
            if (storage && !enoughStorage) {
                console.error('Selected plan does not have enough storage space');
            }
            return !storage || await enoughStorage;

        }
        catch (ex) {
            console.error("Error loading plans or checking storage:", ex);
            return false;
        }
    },

    checkGateway(gate, maxCorrPriceEuro) {
        'use strict';

        const {
            level,
            trial,
            months,
            durationOptions
        } = this.planObj;

        // If plan is flexi and the gateway doesn't support business(and flexi)
        if (level === pro.ACCOUNT_LEVEL_PRO_FLEXI) {
            if (gate.supportsBusinessPlans !== 1) {
                return false;
            }
        }
        // If plan is not flexi and the gateway doesn't support individual plans
        else if ((gate.supportsIndividualPlans !== undefined) && !gate.supportsIndividualPlans) {
            return false;
        }

        // Exclude voucher from list of VPN gateways (TODO: Request a flag from API instead of using gatewayId)
        if (!gate.gatewayId && this.planObj.isIn('validFeatures')) {
            return false;
        }

        // If the gateway has a required price, and it is more than the plans max price
        if (gate.minimumEURAmountSupported > maxCorrPriceEuro) {
            return false;
        }

        // If the gateway does not support features, and the plan is a feature
        if (!gate.supportsFeaturePlans && this.planObj.isIn('validFeatures')) {
            return false;
        }

        if (gate.gatewayId === 19) {

            if (gate.gatewayName === 'stripeAP') {
                // Apple Pay has no trials, so it is dropped only when the page will start one
                if (trial && !this.alreadyOnTrial) {
                    return false;
                }
                delete gate.supportsTrial;
                delete gate.supportsDiscountCodes;
                delete gate.supportsMultiDiscountCodes;
            }

            const isApplePayAndBlocked = (gate.gatewayName === 'stripeAP')
                && !is_ios
                && !this.applePayBrowsers.has(this.browser);

            const isGooglePayAndBlocked = (gate.gatewayName === 'stripeGP')
                && !this.googlePayBrowsers.has(this.browser);

            if (isApplePayAndBlocked || isGooglePayAndBlocked) {
                return false;
            }
        }

        if ((gate.gatewayId === 0) && !u_type) {
            return false;
        }

        if (
            (months === 1 && !gate.supportsMonthlyPayment && !durationOptions.some(([,,,,m]) => m >= 12))
            || (months >= 12 && !gate.supportsAnnualPayment && !durationOptions.some(([,,,,m]) => m === 1))
        ) {
            return false;
        }

        // Gateway supports the current plan
        return gate;
    },

    getPageElements() {
        'use strict';

        if (this.pageInfo.initialized) {
            return this.pageInfo;
        }

        this.$page = $('#propay');

        if (!this.$page.length) {
            return false;
        }

        this.pageInfo = Object.create(null);

        this.pageInfo.$templates = $('#propay-page-templates');

        this.pageInfo.$leftBlock = $('.left-block', this.$page);
        this.pageInfo.$rightBlock = $('.right-block-card-wrapper', this.$page);
        this.pageInfo.$fixedContinue = $('.fixed-continue-btn', this.$page);

        this.pageInfo.$durationOptionsWrapper = $('.duration .options-wrapper', this.pageInfo.$leftBlock);

        this.pageInfo.$dropdownWrapper = $('.dropdown-wrapper', this.pageInfo.$leftBlock);

        this.pageInfo.initialized = true;

        return this.pageInfo;
    },

    /**
     *
     * @param {number | object} price - the number to format, or a plan object to format the price for
     * @param {string | undefined} currency - The currency to show
     * @param {boolean | undefined} showCurrency - If false, no currency will be shown at the end of the string
     * @param {boolean | undefined} isEuro - Force the display to be euros
     * @returns {string | undefined} - The formatted string for a price note, or undefined if no price given
     */
    getFormattedPriceNote(price, currency, showCurrency) {
        'use strict';

        price = price || this.planObj;

        if (!price) {
            return;
        }

        if (this.isVoucherBalance()) {
            currency = 'EUR';
        }

        let isEuro = currency === 'EUR';

        if (typeof price === 'object') {
            currency = currency || (price && price.currency);
            isEuro = typeof isEuro === 'boolean'
                ? isEuro
                : currency === 'EUR';

            if ((this.planObj.currency !== 'EUR') && isEuro) {
                price = price.priceEuro;
            }
            else {
                price = price.price;
            }
        }

        if (!currency) {
            currency = this.planObj && this.planObj.currency;
        }

        return formatCurrency(price, isEuro ? 'EUR' : currency, 'narrowSymbol')
            + (isEuro ? '' : '*')
            + (showCurrency === false ? '' : ` ${currency}`);
    },

    getMonthlyPlan() {
        'use strict';

        return this.planObj && (this.planObj.months === 1 ? this.planObj : pro.getPlanObj(this.planObj.level, 1));
    },

    renderPlanInfo(reloadedPlans) {
        'use strict';

        if (reloadedPlans) {
            this.planObj = reloadedPlans === true
                ? pro.getPlanObj(this.planObj.level, this.planObj.months)
                : reloadedPlans;
        }

        const isEuro = (this.planObj.currency === 'EUR') || this.isVoucherBalance();

        const planCardInitialized = this.pageInfo.$planCard && this.pageInfo.$planCard.length;
        const isFlexi = this.planObj.level === pro.ACCOUNT_LEVEL_PRO_FLEXI;

        let $trialSection;

        this.pageInfo.$planCard = planCardInitialized && this.pageInfo.$planCard
        || mega.templates.getTemplate('propay-page-plan-card-tmplt', false, this.pageInfo.$templates);

        if (!planCardInitialized) {
            $('.plan-card', this.pageInfo.$rightBlock).remove(); // In case there is a card present from another session
            this.pageInfo.$rightBlock.safeAppend(this.pageInfo.$planCard.prop('outerHTML'));
            this.pageInfo.$planCard = $('.plan-card', this.pageInfo.$rightBlock);
        }

        this.renderDurations();

        this.pageInfo.$planCard.addClass('fixed');

        this.pageInfo.$planCard.toggleClass('flexi', isFlexi);

        let formattedPlanPrice;

        if (isFlexi) {
            $('.additional-content', this.pageInfo.$planCard)
                .text(l.pr_flexi_extra_charge_note
                    .replace('%1', bytesToSize(this.planObj.storage, 3, 4))
                    .replace('%2', formatCurrency(
                        this.planObj.transferCost, this.planObj.currency) + (isEuro ? '' : '*')));
        }

        if (this.shouldShowTrial()) {

            const information = {
                type: this.planObj.featureBits,
                days: this.planObj.trial.days
            };

            formattedPlanPrice = is_mobile && mega.icu.format(l.days_free_then_price_m, information.days)
                .replace('%1', this.getFormattedPriceNote(undefined, undefined, false))
                .replace('%2', this.planObj.currency);

            $trialSection = this
                .createFreeTrialSection(
                    this.planObj.getFormattedPrice('narrowSymbol'),
                    this.isVoucherBalance() ? 'EUR' : this.planObj.currency,
                    information
                ).removeClass('hidden');

            $('.how-it-works', this.pageInfo.$planCard)
                .removeClass('hidden')
                .empty()
                .safeAppend($trialSection.prop('outerHTML'));
            $('.pricing', this.pageInfo.$planCard).addClass('hidden');
        }
        else {
            $('.how-it-works', this.pageInfo.$planCard).addClass('hidden');
            $('.pricing', this.pageInfo.$planCard).removeClass('hidden');
        }

        $('.plan-name span', this.$page).text(this.planObj.name);

        const {$planCard} = this.pageInfo;


        let planNameTitleString;
        let planNameCardString;

        this.discountInfo = this.getDiscount();

        if (this.planObj.isIn('validFeatures')) {
            let titleStringKey;
            if (this.planObj.level === pro.ACCOUNT_LEVEL_FEATURE_PWM) {
                titleStringKey = 'you_have_selected_pass';
                if (this.shouldShowTrial()) {
                    titleStringKey += '_trial';
                    planNameCardString = l.pass_free_trial;
                }
            }
            else if (this.planObj.level === pro.ACCOUNT_LEVEL_FEATURE_VPN) {
                titleStringKey = 'you_have_selected_vpn';
                if (this.shouldShowTrial()) {
                    titleStringKey += '_trial';
                    planNameCardString = l.vpn_free_trial;
                }
            }

            planNameTitleString = l[titleStringKey];
        }
        else if (this.discountInfo) {
            const discountDuration = this.discountInfo.m || this.planObj.months;
            planNameTitleString = l.propay_discount_title
                .replace('%1', (this.instantDiscount
                    ? this.planObj.instantDiscount.name : this.discountInfo.dn)
                    || l.special_offer)
                .replace('%2', formatPercentage(pro.calculateSavings([
                    this.discountInfo.pd,
                    (discountDuration % 12 === 0 && this.planObj.yearlyPlan.hasYearlyDiscount)
                        ? pro.yearlyDiscountPercentage : 0
                ])))
                .replace('%3', this.planObj.name)
                .replace('%4', this.getNumOfMonthsWording(discountDuration, true));
        }
        else {
            planNameTitleString = l.you_have_selected_pro_plan.replace('%1', `<span>${this.planObj.name}</span>`);
        }

        planNameCardString = planNameCardString || this.planObj.name;

        $('.left-block .plan-name.title', this.$page).safeHTML(planNameTitleString);


        $('.plan-name', $planCard).text(planNameCardString);

        if (this.planObj.storage && this.planObj.transfer) {
            const $planInfo = $('.plan-info', $planCard).removeClass('hidden');
            $('.storage', $planInfo).text(bytesToSize(this.planObj.storage, 1, 4) + ' storage');
            $('.transfer', $planInfo).text(bytesToSize(this.planObj.transfer, 1, 4) + ' transfer');
        }

        const $includesContent = $('.includes-content', $planCard);

        $includesContent.empty();
        if (this.planObj.isIn('showFeatureInfo')) {
            for (const feature of this.planObj.featureStrings) {
                let HTMLString = '<div>';
                if (feature.icon) {
                    HTMLString += `<i class="sprite-fm-mono ${feature.icon}"></i>`;
                }
                HTMLString += feature.text;
                HTMLString += '</div>';

                $includesContent.safeAppend(HTMLString);
            }

            // S4-flagged discount codes get an extra egress feature line
            if (this.discountInfo && this.discountInfo.s4) {
                $includesContent
                    .safeAppend(
                        `<div class="plan-card-s4">
                            <i class="sprite-fm-mono icon-bucket-triangle-thin-outline"></i>
                            ${l.s4_egress_feature}
                        </div>`
                    );
            }

            $('.includes', $planCard).removeClass('hidden');
            $includesContent.removeClass('hidden');
        }
        else {
            $includesContent.addClass('hidden');
        }

        const priceText = this.planObj
            .getFormattedPrice('narrowSymbol', isEuro, false, false, {includeTax: true})
                + `<span class="local">${isEuro ? '' : '*'}</span>
                <span class="currency"> ${isEuro ? 'EUR' : this.planObj.currency}</span>`;


        const isRecurring = !this.currentGateway || !!this.currentGateway.supportsRecurring;

        const $durationPricingElement = $('.pricing-element.duration', $planCard).addClass('hidden');

        $('.pricing-element .price', $planCard).safeHTML(priceText);

        const $taxInfo = $('.tax-info', $planCard);

        const forceEuro = this.isVoucherBalance();

        const getCurrencyText = (curr, ast) => {
            curr = curr || 'EUR';
            if (curr === 'EUR') {
                return ` EUR`;
            }
            return `${ast ? '*' : ''} ${curr}`;
        };

        let monthlyPlan = this.getMonthlyPlan();
        const {months, currency} = this.planObj;

        let discountInfoForBase = this.getDiscount();
        if (!discountInfoForBase && this.anyPlanOfLevelDiscounted) {
            discountInfoForBase = this.planObj.yearlyDiscountInfo;
        }
        const baseDuration = discountInfoForBase
            && (discountInfoForBase.m || discountInfoForBase.md || this.planObj.months)
            || months;
        const yearlyPlanForBase = this.planObj.yearlyPlan;
        // Surface yearly-vs-monthly savings as part of the discount when the promo doesn't already
        // represent it (e.g. instant discount on 12m plan) - base off monthly * months.
        const useYearlyDiscount = !!discountInfoForBase
            && baseDuration % 12 === 0
            && !discountInfoForBase.isYearlyDiscount
            && yearlyPlanForBase && yearlyPlanForBase.hasYearlyDiscount;

        if (this.planObj.taxInfo) {
            if (!monthlyPlan || !monthlyPlan.taxInfo) {
                monthlyPlan = false;
            }

            let localTaxAmount;
            let localNet = forceEuro ? this.planObj.priceEuro : this.planObj.price;
            let localTotal = forceEuro ? this.planObj.taxedPriceEuro : this.planObj.taxedPrice;

            if (this.anyPlanOfLevelDiscounted || discountInfoForBase) {
                const composed = this.planObj.getComposedPricing(baseDuration, useYearlyDiscount);
                localNet = forceEuro ? composed.priceEuro : composed.price;
                localTotal = forceEuro ? composed.taxedPriceEuro : composed.taxedPrice;
                localTaxAmount = localTotal - localNet;
            }

            const preTaxPriceText = localNet
                ? formatCurrency(localNet, forceEuro ? 'EUR' : this.planObj.currency, 'narrowSymbol')
                : this.planObj.getFormattedPrice('narrowSymbol', forceEuro);

            const taxAmountText = localTaxAmount
                ? formatCurrency(localTaxAmount, forceEuro ? 'EUR' : this.planObj.currency, 'narrowSymbol')
                : this.planObj.getFormattedPrice('narrowSymbol', forceEuro, false, false, {useTaxAmount: 1});

            $('.pre-tax-value', $taxInfo).text(preTaxPriceText + getCurrencyText(!forceEuro && this.planObj.currency));

            $('.tax-amount-descr', $taxInfo)
                .text(l.tax_name_percentage
                    .replace('%1', getTaxName(pro.propay.billing.country))
                    .replace('%2', formatPercentage(pro.taxInfo.taxPercent, false, 2)));

            $('.tax-amount-value', $taxInfo).text(taxAmountText + getCurrencyText(!forceEuro && this.planObj.currency));

            $taxInfo.removeClass('hidden');
        }
        else {
            $taxInfo.addClass('hidden');
        }

        this.flexi.render(this.flexi.getActivation());

        const $preDiscount = $('.pre-discount', $planCard).addClass('hidden');

        let discountInfo = this.getDiscount();
        this.discountInfo = discountInfo;

        if (!discountInfo && this.anyPlanOfLevelDiscounted) {
            discountInfo = this.planObj.yearlyDiscountInfo;
        }

        const discountDuration = discountInfo
            && (discountInfo.m || discountInfo.md || this.planObj.months);

        if (discountInfo) {

            let {lda, eda} = discountInfo;
            const {ldtp, edtp} = discountInfo;

            const base = monthlyPlan
                ? this.planObj.getComposedPricing(discountDuration, useYearlyDiscount)
                : false;

            if (base) {

                // ldtp/edtp are as the API quoted them, so subtract from the same footing
                const hasTax = !!(monthlyPlan && monthlyPlan.taxInfoLocal);
                lda = (hasTax ? base.taxedPriceLocal : base.priceLocal) - ldtp;
                eda = (hasTax ? base.taxedPriceEuro : base.priceEuro) - edtp;
            }

            $('.duration-type', $durationPricingElement.removeClass('hidden'))
                .text(this.getNumOfMonthsWording(discountDuration, true));

            $('.plan-info .transfer', $planCard)
                .text(bytesToSize(this.planObj.baseTransfer * discountInfo.m, 1, 4) + ' transfer');

            // isEuro, not forceEuro, so the amount matches the currency it is labelled with below
            const localDiscountAmount = (!isEuro && lda) || eda;

            const $discountAmount = $('.discount-amount', $planCard).toggleClass('hidden', !localDiscountAmount);

            if (localDiscountAmount) {
                $('.discount-amount-descr', $discountAmount)
                    .text(l.discount_save_amount.replace('%1', formatPercentage(pro.calculateSavings([
                        discountInfo.pd,
                        useYearlyDiscount ? pro.yearlyDiscountPercentage : 0
                    ]))));

                $('.discount-amount-value', $discountAmount)
                    .text(formatCurrency(-localDiscountAmount, isEuro ? 'EUR' : currency, 'narrowSymbol')
                        + getCurrencyText(!isEuro && currency));
            }

            if (!this.planObj.taxInfo && base) {
                $preDiscount.removeClass('hidden');

                const basePrice = forceEuro ? base.priceEuro : base.price;
                const preTaxPrice = formatCurrency(
                    basePrice,
                    forceEuro ? 'EUR' : this.planObj.currency,
                    'narrowSymbol'
                );

                $('.pre-discount-value', $preDiscount)
                    .text(preTaxPrice
                        + getCurrencyText(!forceEuro && this.planObj.currency));
            }
        }
        else if (is_mobile && !formattedPlanPrice) {
            formattedPlanPrice = this.getFormattedPriceNote();
        }

        const currentDiscount = this.instantDiscount ? this.planObj.instantDiscount : discountInfo;

        const $discountHeader = $('.discount-header', $planCard).addClass('hidden').removeClass('annual-discount');
        const $totalPrice = $('.pricing-note-fixed-txt', this.$page).addClass('hidden');

        // TODO: Clean this up
        if (currentDiscount && discountInfo.md && discountInfo.pd && discountInfo.al === pro.propay.planNum) {

            const {txva, tx, txn, edtpn, etpn, etp, edtp} = discountInfo;
            let {ltpn, ltp, ldtp, ldtpn} = discountInfo;

            ltp = (!isEuro && ltp) || etp;
            ldtp = (!isEuro && ldtp) || edtp;
            ldtpn = (!isEuro && ldtpn) || edtpn;
            ltpn = (!isEuro && ltpn) || etpn;

            if (is_mobile && !formattedPlanPrice) {
                formattedPlanPrice = this.getFormattedPriceNote(ldtp || edtp);
            }

            // Balance forces euro without pro.displayEuro, so planObj.currency alone would mislabel
            const priceCurrency = isEuro ? 'EUR' : currency;

            const createPriceHTML = (price, noAsterisk) => {
                return `${price}<span class="local">${(isEuro || noAsterisk) ? '' : '*'}<span>
                <span class="currency"> ${priceCurrency}</span>`;
            };

            $('.pricing-element .price', $planCard).safeHTML(priceText);


            const showTaxInfo = (txva !== undefined) && tx && txn && ltpn && ldtpn && ltp;

            const months = this.discountInfo.m || this.planObj.months;

            let {price, priceEuro, taxedPrice, taxedPriceEuro} =
                this.planObj.getComposedPricing(months, useYearlyDiscount);

            if (!showTaxInfo) {
                ldtpn = ldtp;
                ltpn = ltp;
            }

            price = isEuro
                ? showTaxInfo ? taxedPriceEuro : priceEuro
                : showTaxInfo ? taxedPrice : price;

            const oldPrice = createPriceHTML(
                formatCurrency(price, priceCurrency, 'narrowSymbol'),
                true
            );

            const newPrice = createPriceHTML(formatCurrency(ldtp, priceCurrency, 'narrowSymbol'));

            let discountHeaderText = l.special_deal_perc_off;
            let addNumMonths = false;

            if (this.instantDiscount) {
                discountHeaderText = discountHeaderText
                    .replace('%1', formatPercentage(pro.calculateSavings([
                        this.planObj.instantDiscount.percentage,
                        (months % 12 === 0 && this.planObj.yearlyPlan.hasYearlyDiscount) ? pro.yearlyDiscountPercentage : 0
                    ])));
                addNumMonths = true;
            }
            else if (this.anyPlanOfLevelDiscounted && this.planObj.months === 12) {
                discountHeaderText = l.save_amount_and_unit
                    .replace('%1', formatPercentage(this.planObj.saveUpTo / 100))
                    .replace('%2', isRecurring ? l.yearly_unit : this.getNumOfMonthsWording(12, true));
            }
            else {
                discountHeaderText = discountHeaderText
                    .replace('%1', formatPercentage(pro.calculateSavings([
                        this.discountInfo.pd,
                        (months % 12 === 0 && this.planObj.yearlyPlan.hasYearlyDiscount) ? pro.yearlyDiscountPercentage : 0
                    ])));
                addNumMonths = true;
            }

            const $discountHeader = $('.discount-header', $planCard);

            if (this.anyPlanOfLevelDiscounted && !this.instantDiscount && this.planObj.months === 12) {
                $discountHeader.addClass('annual-discount');
            }

            if (addNumMonths) {
                discountHeaderText += ` - ${this.getNumOfMonthsWording(discountDuration, true)}`;
            }

            $discountHeader.text(discountHeaderText).removeClass('hidden');

            if (is_mobile) {
                $totalPrice
                    .safeHTML((this.planObj.taxInfo ? l.total_price_taxed : l.total_price)
                        .replace('%1', newPrice)
                        .replace('%2', pro.taxInfo
                            && (pro.taxInfo.taxName + ' ' + formatPercentage(pro.taxInfo.taxPercent, false, 2))))
                    .removeClass('hidden');
            }
            else {
                $totalPrice.addClass('hidden');
            }

            $('.price', $planCard).safeHTML(newPrice);
            $('.pre-discount-price', $planCard).safeHTML(oldPrice);
            $('.discount', $planCard).removeClass('hidden');
        }
        else if (currentDiscount && discountInfo.al && discountInfo.pd && discountInfo.al === pro.propay.planNum) {

            const duration = this.planObj.months;
            const oldPrice = this.planObj.getFormattedPrice('narrowSymbol', this.isVoucherBalance());
            const newPrice = duration === 1
                ? discountInfo.lmp
                : discountInfo.lyp;


            $discountHeader.text(l.special_deal_perc_off
                .replace('%1', formatPercentage(discountInfo.pd / 100))
            ).removeClass('hidden');

            $('.price', $planCard).text(newPrice + (isEuro ? '' : '*'));
            $('.pre-discount-price', $planCard).text(oldPrice + (isEuro ? '' : '*'));
            $('.discount', $planCard).removeClass('hidden');
        }
        else {
            $('.discount', $planCard).addClass('hidden');
        }

        // Multi-discount recurring offers renew at the non-promo price; surface that to the
        // user as an info banner under the Payment method dropdown.
        const $promoEndsInfo = $('.promo-ends-info', this.pageInfo.$leftBlock);
        const showPromoEnds = this.discountInfo
            && this.discountInfo.md
            && this.discountInfo.pd
            && isRecurring;
        if (showPromoEnds) {
            const discountMonths = this.discountInfo.m;
            const discountRenewalDuration = discountMonths % 12 === 0 ? 12 : 1;

            const renewDate = new Date();
            renewDate.setMonth(renewDate.getMonth() + discountMonths);

            // Either signal indicates the user's country has tax; plan-level can be unset early.
            const taxSuffix = (this.planObj.taxInfo || pro.taxInfo) ? '_tma' : '';
            const showEuro = this.planObj.currency === 'EUR' || this.isVoucherBalance();

            const text = (discountRenewalDuration === 12
                ? l[`discounted_price_years${taxSuffix}`]
                : l[`discounted_price_months${taxSuffix}`])
                .replace('%1', renewDate.toLocaleDateString(undefined, {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                }))
                .replace('%2', pro.getPlanObj(this.discountInfo.al, discountRenewalDuration)
                    .getFormattedPrice('narrowSymbol', showEuro, false) + (showEuro ? '' : '*'))
                .replace('%3', (pro.taxInfo || Object.create(null)).taxName);

            $('.promo-info-txt', $promoEndsInfo).text(text);
        }
        $promoEndsInfo.toggleClass('hidden', !showPromoEnds);
    },

    /**
     *
     * @param {Object} plan Plan to get the text string for
     * @param {1 | 12} months Number of months to get the string for
     * @param {String} givenString Predefined string to work with
     * @returns {string} The formatted string
     */
    getTxtString(plan, months, givenString) {
        givenString = givenString || mega.icu.format(l.charged_per_months, months);

        const isBalance = this.isVoucherBalance();

        return givenString
            .replace('%1', plan.getFormattedPrice('narrowSymbol', isBalance, false, months)
                + (plan.currency === 'EUR' || isBalance
                    ? '' : '*')
                + (isBalance ? '' : ' ' + plan.currency));
    },

    renderDurations() {
        'use strict';

        const $planCard = $('.plan-card', this.pageInfo.$rightBlock);

        if (!$planCard || !$planCard.length) {
            console.error('Plan card not found');
            return;
        }

        const $durationOptionsWrapper = $('.duration-options-wrapper', $planCard).addClass('hidden');

        if (this.discountInfo || this.anyPlanOfLevelDiscounted) {
            return false;
        }

        $('.duration-option:not(.template)', $durationOptionsWrapper).remove();

        const REASON = pro.propay.bfDurationWarning;

        const validateDuration = (planObj) => {
            const gateway = this.currentGateway;
            const duration = planObj.months;
            const allowWarning = REASON.ONE_OFF; // Show warning but still allow duration to be selected
            if (!gateway) {
                return {isValid: true, reason: allowWarning};
            }

            const strings = pro.propay.warningStrings;
            let warning = '';
            let reason = allowWarning;

            if (!gateway.supportsMonthlyPayment && duration === 1) {
                warning = strings.yearlyOnly;
                reason |= REASON.YEARLY_ONLY;
            }
            else if (!gateway.supportsAnnualPayment && duration === 12) {
                warning = strings.monthlyOnly;
                reason |= REASON.MONTHLY_ONLY;
            }
            else if (gateway.minimumEURAmountSupported > planObj.priceEuro) {
                warning = strings.minAmount;
                reason |= REASON.MIN_AMOUNT;
            }

            if (!gateway.supportsRecurring && !warning) {
                if (gateway.gatewayId === 0) {
                    warning = this.usingBalance ? strings.balance : strings.voucher;
                }
                else {
                    warning = strings.oneOffGeneric.replace('%1', gateway.displayName || gateway.gatewayName);
                }
                reason |= REASON.ONE_OFF;
            }

            return {isValid: !(reason & ~allowWarning), warning, reason};
        };

        const {durationOptions} = this.planObj;

        const $durationOptionTemplate = $('.duration-option.template', $planCard);

        let warningText = '';
        let warningReason = 0;

        const validDurationOptions = durationOptions.map((plan) => {
            plan = pro.getPlanObj(plan);
            const validationResult = validateDuration(plan);
            // Highest reason bit wins across durations.
            if (validationResult.warning && validationResult.reason > warningReason) {
                warningText = validationResult.warning;
                warningReason = validationResult.reason;
            }
            return validationResult.isValid && plan.months;
        }).filter(Boolean);

        let selectedDuration = validDurationOptions.includes(this.planObj.months) && this.planObj.months;
        if (!selectedDuration) {
            // Saved selection isn't valid for this gateway - fall through with a corrected selection
            // so the options still render (with the new duration marked selected).
            selectedDuration = validDurationOptions[0];
            this.planObj = pro.getPlanObj(this.planObj.level, selectedDuration);
            this.selectedPeriod = selectedDuration;
            sessionStorage['pro.period'] = this.selectedPeriod;
        }

        // Recurring gateways show savings as a percentage; one-off gateways show a fixed amount.
        const isRecurring = !this.currentGateway || !!this.currentGateway.supportsRecurring;
        // "Best value" badge replaces the savings text on the longest duration when there are 3+.
        const useColumnLayout = durationOptions.length >= 3;
        const longestDurationMonths = useColumnLayout
            ? durationOptions.reduce((maxMonths, planArr) => {
                const {months} = pro.getPlanObj(planArr);
                return Math.max(months, maxMonths);
            }, 0)
            : 0;

        $durationOptionsWrapper.toggleClass('column-style', useColumnLayout);

        const appendDurationOptions = (planObj, showDiscounts) => {
            const $option = $durationOptionTemplate.clone()
                .removeClass('hidden template')
                .addClass('duration-option')
                .attr('duration', planObj.months);

            const durationWording = this.getRecurringDurationWording(planObj.months);
            // data-text feeds the invisible bold pseudo-element that reserves width, so the option
            // doesn't shift when its label switches between regular and bold on selection.
            $('.duration', $option).text(durationWording).attr('data-text', durationWording);

            if (planObj.months === this.selectedPeriod) {
                $option.addClass('selected');
            }

            const $savings = $('.savings', $option).addClass('hidden').text('');
            const $bestValue = $('.best-value', $option).addClass('hidden');
            const {monthlyPlan, months, saveUpTo, saveUpToPrecise, priceEuro, currency} = planObj;
            const isLongest = useColumnLayout && months === longestDurationMonths;
            const hasDiscount = monthlyPlan
                && months > 1
                && saveUpToPrecise
                && saveUpToPrecise >= pro.minimumAcknowledgedDiscount;

            if (!showDiscounts) {
                $option.addClass('not-clickable');
            }
            else if (isLongest) {
                $bestValue.removeClass('hidden');
            }
            else if (hasDiscount) {
                if (isRecurring) {
                    $savings.safeHTML(l.save_percent);
                    $('span', $savings).text(formatPercentage(saveUpTo / 100));
                    $savings.removeClass('hidden');
                }
                else {
                    const discountAmount = monthlyPlan.priceEuro * months - priceEuro;
                    if (discountAmount > 0) {
                        $savings.safeHTML(l.save_percent);
                        $('span', $savings).text(formatCurrency(discountAmount, currency, 'narrowSymbol'));
                        $savings.removeClass('hidden');
                    }
                }
            }

            $option.toggleClass('disabled', !(validDurationOptions.includes(months)));

            $durationOptionsWrapper.safeAppend($option.prop('outerHTML'));
        };

        const showDiscounts = durationOptions.length > 1;

        $durationOptionsWrapper.removeClass('hidden');

        for (const plan of durationOptions) {
            const planObj = pro.getPlanObj(plan);
            appendDurationOptions(planObj, showDiscounts);
        }

        const $warning = $('.duration-warning', $planCard).addClass('hidden');
        if (warningText) {
            $('.duration-warning-text', $warning).text(warningText);
            $warning.removeClass('hidden');
        }

        $('.duration-option:not(.template)', $durationOptionsWrapper).rebind('click.durationOption', (e) => {
            const $this = $(e.currentTarget);
            const duration = +$this.attr('duration');

            if (duration === this.selectedPeriod || $this.hasClass('disabled') || $this.hasClass('not-clickable')) {
                return;
            }

            $('.selected', $durationOptionsWrapper).removeClass('selected');
            $this.addClass('selected');

            this.selectedPeriod = duration;
            sessionStorage['pro.period'] = this.selectedPeriod;
            this.planObj = pro.getPlanObj(this.planNum, this.selectedPeriod);
            this.selectedProPackage = this.planObj.planArray;

            // Balance gateway (id 0) flips to the voucher path once the new duration's price
            // exceeds the user's balance. Recompute now so updatePayment sees the right state.
            if (this.currentGateway && this.currentGateway.gatewayId === 0) {
                this.usingBalance = this.usingBalance && pro.propay.useBalance();
            }

            this.renderPlanInfo();
            this.updatePayment();
        });
    },

    getPaymentType(gateway) {
        'use strict';

        gateway = gateway || this.currentGateway;

        if (typeof gateway === 'string') {
            gateway = this.gatewaysByName[gateway];
        }
        if (!gateway) {
            return;
        }

        const gatewayId = gateway.gatewayId;
        const gatewayName = String(pro.getPaymentGatewayName(gatewayId, gateway).name);

        if ((gatewayName.indexOf('ecp') === 0)
            || gatewayName.toLowerCase().indexOf('stripe') === 0) {
            return 'creditcard';
        }
        else if (gatewayId === astroPayDialog.gatewayId) {
            return 'astropay';
        }
        else if ((gatewayName === 'voucher') || (gatewayName === 'wiretransfer')) {
            return gatewayName;
        }
        else {
            return 'other';
        }
    },

    renderSavedCard() {
        'use strict';

        if (this.savedCardInitiated) {
            return;
        }
        this.savedCardInitiated = true;
        const $savedCard = $('.saved-card', this.$page);

        if (!this.savedCard || !(this.savedCard.gw === this.currentGateway.gatewayId)) {
            $savedCard.addClass('hidden');
            return;
        }

        const expiry = this.getSavedCardExpiry();
        const isExpired = !!expiry && expiry.expired;

        // An expired card cannot be charged, so a new one has to be entered
        if (isExpired) {
            this.useSavedCard = false;
        }

        let htmlString = `<div class="card-line"><span class="card-brand">${escapeHTML(this.savedCard.brand)}</span>
            <span class="dots"> \u2022\u2022\u2022\u2022 </span>
            <span class="last-4">${escapeHTML(this.savedCard.last4)}</span></div>`;

        if (expiry) {
            let icon = '';
            let label = '';
            let state = '';

            if (expiry.expired) {
                icon = 'triangle';
                label = `${l[8657]} `;
                state = ' expired';
            }
            else if (expiry.expiringSoon) {
                icon = 'circle';
                label = `${l.card_expires} `;
                state = ' warning';
            }

            htmlString += `<div class="card-expiry${state}">`;

            if (icon) {
                htmlString += `<i class="sprite-fm-mono icon-alert-${icon}-thin-outline"></i>`;
            }

            htmlString += `${label}${expiry.text}</div>`;
        }

        const items = [
            {
                disabled: isExpired,
                html: htmlString,
                icon: 'sprite-fm-mono icon-payment',
                value: 'saved',
                selected: !isExpired,
            },
            {
                text: l.add_credit_debit_card,
                icon: 'sprite-fm-mono icon-add',
                value: 'new',
                selected: isExpired,
            }
        ];

        $savedCard.removeClass('hidden').empty();

        const $radioItemTemplate = mega.templates.getTemplate('radio-with-icon-label-tmplt');

        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const $radioItem = $radioItemTemplate.clone()
                .removeClass('hidden template')
                .addClass('option payment')
                .attr('data-value', item.value);

            // Not the global `disabled` class, that dims the whole option and the error with it
            if (item.disabled) {
                $radioItem.addClass('expired').attr('aria-disabled', true);
                $('input', $radioItem).attr('disabled', true);
            }

            if (item.html) {
                $('.radio-txt', $radioItem).safeAppend(item.html);
            }
            else {
                $('.radio-txt', $radioItem).text(item.text);
            }

            if (item.selected) {
                $('.radio', $radioItem).removeClass('radioOff').addClass('radioOn');
            }

            $savedCard.safeAppend($radioItem.prop('outerHTML'));
        }

        this.useSavedCard = this.useSavedCard === null ? true : this.useSavedCard;
        let currentlySelected = isExpired ? 'new' : 'saved';
        $('.option', $savedCard).rebind('click.propay', (e) => {

            const $this = $(e.currentTarget);
            const selected = $this.attr('data-value');

            if (selected === currentlySelected || $this.hasClass('expired')) {
                return;
            }

            currentlySelected = selected;

            $('.radio', $savedCard).removeClass('radioOn').addClass('radioOff');
            $('.radio', $this).removeClass('radioOff').addClass('radioOn');

            this.useSavedCard = selected === 'saved';

            // A card typed into Add card must not stay in the page once the saved card is chosen
            if (this.useSavedCard) {
                addressDialog.closeStripeWidget();
                // The removed form can no longer post the loading end that releases Subscribe
                this.skItems.continueBtn.endLoad('purchase');
            }

            this.updatePayment();
        });

    },

    showPaymentSection() {
        'use strict';

        $('.specific-payment-info', this.$page).removeClass('hidden');
    },

    updatePayment(fromSignup, reloadedPlans) {
        'use strict';

        if (page === 'registerb') {
            return;
        }

        if (reloadedPlans) {
            this.planObj = pro.getPlanObj(this.planNum, this.selectedPeriod);
            this.selectedProPackage = this.planObj.planArray;
        }

        const previousGatewayName = this.currentGateway && this.currentGateway.gatewayName;
        this.currentGateway = this.gatewaysByName[this.currentGatewayName];
        this.gateSupportsTrial = this.currentGateway && this.currentGateway.supportsTrial;

        if (this.currentGateway
            && previousGatewayName !== this.currentGateway.gatewayName) {
            pro.propay.billing.resetAcceptedBillingInfo();
            pro.propay.billing.revalidateTaxOnGatewayChange();
            // Prior attempt was for the previous gateway; astropay revalidates on switch.
            pro.propay.billing.hasAttemptedSubmit = false;
            this.countryMismatchAttempted = false;
        }

        this.updatePageInfo();
        this.setContinuebuttonText();

        addressDialog.closeDialog();

        if (!this.currentGateway) {
            $('.specific-payment-info', this.$page).addClass('hidden');
            return;
        }

        this.proPaymentMethod = this.currentGateway.gatewayName;

        if (u_type === false && !fromSignup) {
            this.signup.attemptAccountCreation();
            return;
        }

        const showsBillingConcurrently =
            pro.propay.billing.showsBillingConcurrently(this.currentGateway.gatewayName);

        $('.balance:not(.option)', this.$page).addClass('hidden');

        if (!pro.propay.billing.canProceedToPayment
            && !showsBillingConcurrently
            && pro.propay.billing.requiresSecondaryStage(this.currentGateway.gatewayId)) {

            addressDialog.closeDialog();
            $('.specific-payment-info', this.$page).addClass('hidden');
            $('.stripe-button', this.$page).addClass('hidden');
            return;
        }

        const currentGatewayId = this.currentGateway.gatewayId;

        $('.propay-inline-dialog', this.$leftBlock).addClass('hidden');
        const currentGatewayElementStr = this.getGatewayElement();
        if (currentGatewayElementStr) {
            $(`${currentGatewayElementStr}.propay-inline-dialog`, this.$leftBlock).removeClass('hidden');
        }

        const $iframeContainer = $('.iframe-container', addressDialog.getStripeDialog());

        $iframeContainer.css('height', 306 + 'px');
        $('iframe#stripe-widget', $iframeContainer).addClass('hidden');
        $('.sk-stripe-loading', addressDialog.getStripeDialog()).removeClass('hidden');

        const gatewayId = this.currentGateway.gatewayId;

        if (this.requiresBillingAddress[gatewayId]
            && (!addressDialog.billingInfoFilled || (addressDialog.validInputs === false))) {
            addressDialog.validateAndPay(false, true);
        }

        if (this.requiresBillingAddress[gatewayId]
            && (!addressDialog.billingInfoFilled || (addressDialog.validInputs === false))) {

            $('.specific-payment-info', this.$page).addClass('hidden');
            return;
        }

        const usingBalanceOnVoucher = this.usingBalance && (gatewayId === 0);
        const isAstropay = this.currentGateway.gatewayId === astroPayDialog.gatewayId;
        const isBitcoin = this.currentGateway.gatewayId === this.BITCOIN_GATE_ID;

        let shouldBlockFlow = false;
        const blockFlowReasons = this.blockFlow(true);

        if (blockFlowReasons) {
            shouldBlockFlow = Object.keys(blockFlowReasons).length;
        }

        const showPaymentSection = !this.paymentButton
            && !(this.currentGateway.gatewayId === 16)      // ecp
            && !isAstropay
            && !usingBalanceOnVoucher
            && !shouldBlockFlow
            && !isBitcoin
            && (pro.propay.billing.canProceedToPayment || showsBillingConcurrently);

        const showPaymentButton = this.paymentButton && !blockFlowReasons;

        $('.specific-payment-info', this.$page).toggleClass('hidden', !showPaymentSection);

        const $stripeButton = $('.stripe-button', this.$page).toggleClass('hidden', !showPaymentButton);
        $('.loader', $stripeButton).toggleClass('hidden', !showPaymentButton);

        $('.iframe-container', $stripeButton).empty();

        const paymentType = this.getPaymentType(this.currentGateway);

        // check all required fields are filled

        const requiresAccount = this.signup.checkPaymentType();

        if (this.skItems.bitcoin) {
            this.skItems.bitcoin.startLoad();
        }


        if (this.isNewAccount && !pro.propay.signup.accountCreationFinished && requiresAccount === 1) {
            this.signup.continueAccountCreation();
            return;
        }

        // TODO: Refactor the below options to be more readable and make more sense. Temp fix to reduce risk of breaking
        if (paymentType === 'voucher') {
            voucherDialog.init();
            $('.balance', this.$page).removeClass('hidden');
        }

        if (paymentType === 'astropay') {
            astroPayDialog.init(this.currentGateway);
            return;
        }
        if (!showPaymentSection && !showPaymentButton && !isAstropay && !isBitcoin) {
            return;
        }

        if (paymentType === 'creditcard') {
            // Reset the stripe payment card details
            this.renderSavedCard();

            $('.specific-payment-info .payment-stripe-dialog', this.$page).removeClass('hidden');

            if (this.useSavedCard
                && this.savedCard
                && (this.savedCard.gw === this.currentGateway.gatewayId)
                && !showPaymentButton) {

                $('.specific-payment-info .payment-stripe-dialog .content', this.$page).addClass('hidden');
                $('.payment-loading-spinner', this.$page).addClass('hidden');

            }
            else {
                $('.specific-payment-info .payment-stripe-dialog .content', this.$page).removeClass('hidden');
                addressDialog.showDialog(true);
                if (this.currentGateway.gatewayId === 19) {
                    addressDialog.validateAndPay(pro.propay.initBillingInfo);
                }
            }
        }
        else if ((paymentType === 'other')
            && (this.currentGateway.gatewayName === 'bitcoin')) {
            addressDialog.showDialog(true);
            addressDialog.validateAndPay(pro.propay.initBillingInfo);
            if (this.skItems.bitcoin) {
                this.skItems.bitcoin.startLoad();
            }
        }
    },

    createDropdownItem(option) {
        'use strict';

        const tickIcon = document.createElement('i');
        tickIcon.className = 'sprite-fm-mono icon-check-thin-outline tick';

        const optionContainer = document.createElement('div');
        optionContainer.className = option.className;

        if (option.id) {
            optionContainer.id = option.id;
        }

        const textContainer = document.createElement('span');
        textContainer.className = 'text';
        textContainer.textContent = option.text;

        optionContainer.appendChild(textContainer);

        if (option.svg) {
            const svg = document.createElement('i');
            svg.className = `sprite-fm-mono ${option.svg}`;
            optionContainer.prepend(svg);
        }
        else if (option.icon) {
            const icon = document.createElement('div');
            icon.className = `provider-icon ${option.icon}`;
            optionContainer.prepend(icon);
        }

        if (option.tooltip) {
            const tooltip = document.createElement('i');
            tooltip.className = 'sprite-fm-mono icon-info-thin-outline simpletip';
            tooltip.dataset.simpletip = option.tooltip;
            tooltip.dataset.simpletipposition = 'bottom';
            tooltip.dataset.simpletipoffset = '3';
            tooltip.dataset.simpletipwrapper = '.content';
            tooltip.setAttribute('data-simpletip-class', 'pricing-tip transformed propay');
            optionContainer.appendChild(tooltip);
        }

        optionContainer.appendChild(tickIcon.cloneNode(true));

        return optionContainer;
    },

    /**
     *
     * @param {JQuery} $container - The container to append the dropdown to
     * @param {Object} options - The options for the dropdown
     * @param {String} options.placeholder - The placeholder text for the dropdown
     * @param {Array} options.items - The items to display in the dropdown
     * @param {String} options.items.className - The class name for the item
     * @param {String} options.items.text - The text for the item
     * @param {String | Number} options.items.value - The value for the item
     * @param {String} options.selected - The selected item
     * @returns {void}
     */
    createDropdown($container, options) {
        'use strict';
        $container.empty();
        const selectedOption = options.selected || false;

        const optionsWrapper = document.createElement('div');
        optionsWrapper.className = 'mega-input-dropdown dropdown-scroll hidden';
        let $optionsWrapper = $(optionsWrapper);

        const text = selectedOption.text || options.placeholder;

        $container.safeAppend('<span>');
        $container.safeAppend('<i class="sprite-fm-mono icon-dropdown">');

        const $span = $('span', $container);

        $span.text(text);

        for (let i = 0; i < options.items.length; i++) {
            const option = options.items[i];
            if (selectedOption && (option.value === selectedOption.value)) {
                option.className += ' selected';
            }
            const optionContainer = this.createDropdownItem(option);


            $optionsWrapper.safeAppend($(optionContainer).attr('data-value', i).prop('outerHTML'));
        }

        $container.safeAppend($optionsWrapper.prop('outerHTML'));

        let isOpen = false;

        const $dropdownWrapper = $('.dropdown-wrapper-primary', this.$page);

        const handleIsOpen = (close) => {
            if (close === undefined) {
                $container.removeClass('error');
                $dropdownWrapper.removeClass('error');
            }

            if (close) {
                isOpen = false;
                $container.removeClass('active');
                $optionsWrapper.addClass('hidden');
            }
            else {
                isOpen = !isOpen;

                if (isOpen) {
                    eventlog(500783);    // Dropdown opened
                }

                $container.toggleClass('active', isOpen);
                $optionsWrapper.toggleClass('hidden', !isOpen);
            }
        };

        $optionsWrapper = $('.mega-input-dropdown', $container);
        $container.rebind('click', () => {
            if (!pro.propay.ignoreDropdownContainerClick) {
                handleIsOpen();
            }
            delete pro.propay.ignoreDropdownContainerClick;
        });
        $('.option', $optionsWrapper).rebind('click', (e) => {
            $span.text($(e.currentTarget).text());
            if (typeof options.click === 'function') {
                options.click(e);
            }
            handleIsOpen(true);
            e.stopPropagation();
        });

        $('i.simpletip', $optionsWrapper).rebind('click', (e) => {
            e.stopPropagation();
        });

        document.addEventListener('click', (e) => {
            if (!$container.has(e.target).length) {
                $optionsWrapper.addClass('hidden');
                handleIsOpen(true);
            }
        });
    },

    useBalance(gateway) {
        'use strict';
        gateway = gateway || this.currentGateway;
        return (gateway && (gateway.gatewayId === 0))
            && (pro.propay.proBalance >= pro.propay.planObj.priceEuro);
    },

    updateBalanceDropdownOption() {
        'use strict';

        const $dropdown = $('#propay-payment-dropdown-pri');
        const text = `${l[7108]}: ${formatCurrency(pro.propay.proBalance)}`;

        $('.balance.option span', $dropdown).text(text);

        if (this.balanceStringForDropdown
            && this.currentGateway
            && (this.currentGateway.gatewayId === 0)) {
            $('> span', $dropdown).text(text);
        }
    },

    renderGateways() {
        'use strict';
        const $primaryOptionsContainer = $('#propay-payment-dropdown-pri');
        this.$primaryOptionsContainer = $primaryOptionsContainer;
        const $secondaryOptionsContainer = $('.payment-options-secondary');
        this.$secondaryOptionsContainer = $secondaryOptionsContainer;
        const $tertiaryOptionsContainer = $('#propay-payment-dropdown-ter');

        if (this.paymentGateways.secondary.length) {
            this.paymentGateways.primary.push(l.more_options_eli);
        }

        const providerEventIds = {
            'stripe': 500784,
            'ecp': 500785,
            'bitcoin': 500786,
            'stripeGP': 500787,
            'stripeAP': 500788,
            'astropayGeneric': 500789,
            'voucher': 500790,
            'unknown': 500791,
        };

        const logProviderClick = (gateway) => {
            let eventId;
            const gatewayName = gateway.gatewayName;
            if (providerEventIds[gatewayName]) {
                eventId = providerEventIds[gatewayName];
            }
            else if (gatewayName.includes('astropay')) {
                eventId = providerEventIds.astropayGeneric;
            }
            else {
                eventId = providerEventIds.unknown;
            }

            eventlog(eventId, gatewayName || JSON.stringify(gateway));
        };

        const handleProviderClick = (e, type) => {

            const $target = $(e.currentTarget);

            if (!$target.length || $target.is('i.tooltip')) {
                return;
            }

            const optionIndex = +$target.attr('data-value');

            const options = this.paymentGateways[type];

            $('.payment-method .selected').removeClass('selected');
            $('#propay-payment-dropdown-pri').addClass('selected');

            pro.propay.showErrors(true);

            if (type === 'primary') {

                $target.addClass('selected');

                // If 'More options' clicked, show more options and do not change the current gateway
                if (this.paymentGateways.secondary && (optionIndex === options.length - 1)) {
                    $secondaryOptionsContainer.removeClass('hidden');
                    if (this.paymentGateways.tertiary) {
                        $tertiaryOptionsContainer.removeClass('hidden');
                    }
                    if (!pro.propay.preSelect) {
                        this.currentGatewayName = null;
                    }
                    this.renderPlanInfo();
                    this.updatePayment();
                    // Deselected: the label falls back off the gateway's own tax document name.
                    pro.propay.billing.updateTaxEntryField();

                    return;
                }
                $('.radio', $secondaryOptionsContainer).removeClass('radioOn').addClass('radioOff');

                $secondaryOptionsContainer.addClass('hidden');
                $tertiaryOptionsContainer.addClass('hidden');
            }

            this.currentGatewayName = options[optionIndex].gatewayName;
            logProviderClick(this.gatewaysByName[this.currentGatewayName]);

            this.setPreviousProvider(this.currentGatewayName);
            this.updatePayment();
            this.renderPlanInfo();
            this.updatePageInfo();
            pro.propay.billing.updateRequiredFields();

            // AstroPay's country-specific rules may reject values another gateway accepted.
            if (this.currentGateway && this.currentGateway.gatewayId === pro.propay.ASTROPAY_GATE_ID) {
                pro.propay.billing.validateBillingInfo(0).then(() => {
                    pro.propay.billing.showErrors();
                }).catch(dump);
            }
        };

        const renderSecondaryOptions = () => {
            const $secondaryOptionTemplate = mega.templates.getTemplate('radio-with-icon-label-tmplt');
            const $seeAllBtn = this.paymentGateways.tertiary.length &&
                mega.templates.getTemplate('down-arrow-text-after-tmplt')
                    .addClass('see-all-btn')
                    .removeClass('hidden template');

            $secondaryOptionsContainer.empty();

            let preselectedIsTertiary = false;

            const renderOption = (gateway, index, type, isInitiallyHidden = false) => {
                const isPreselected = gateway.gatewayName === this.previousPurchaseProvider;

                const $option = $secondaryOptionTemplate.clone()
                    .removeClass('hidden template')
                    .addClass(`option ${type} ${gateway.gatewayName}`
                        + (isInitiallyHidden && !isPreselected ? ' hidden' : ''))
                    .attr('data-value', index);

                $('.radio-txt', $option).text(gateway.displayName);

                if (gateway) {
                    $('.radio-icon', $option)
                        .addClass('provider-icon mr-2 ' + gateway.gatewayName)
                        .removeClass('hidden');
                }

                if (isPreselected) {
                    $('.radio', $option).removeClass('radioOff').addClass('radioOn');
                    if (type === 'tertiary') {
                        preselectedIsTertiary = true;
                    }
                }
                else {
                    $('.radio', $option).removeClass('radioOn').addClass('radioOff');
                }

                $secondaryOptionsContainer.safeAppend($option.prop('outerHTML'));
            };

            // Render secondary options
            for (let i = 0; i < this.paymentGateways.secondary.length; i++) {
                renderOption(this.paymentGateways.secondary[i], i, 'secondary');
            }

            // Render tertiary options
            if (this.paymentGateways.tertiary.length) {
                for (let i = 0; i < this.paymentGateways.tertiary.length; i++) {
                    renderOption(this.paymentGateways.tertiary[i], i, 'tertiary', true);
                }

                $('.txt', $seeAllBtn).text(l.see_all);
                $secondaryOptionsContainer.safeAppend($seeAllBtn.prop('outerHTML'));

                let showingAll = preselectedIsTertiary;

                const $seeAllBtnInstance = $('.see-all-btn', $secondaryOptionsContainer);
                if (showingAll) {
                    $seeAllBtnInstance.addClass('see-less');
                    $('.txt', $seeAllBtnInstance).text(l.see_less);
                    $('.option.tertiary', $secondaryOptionsContainer).removeClass('hidden');
                }

                $seeAllBtnInstance.rebind('click.propay', () => {
                    showingAll = !showingAll;
                    $('.option.tertiary', $secondaryOptionsContainer).toggleClass('hidden', !showingAll);
                    $seeAllBtnInstance.toggleClass('see-less', showingAll);
                    $('.txt', $seeAllBtnInstance).text(l[showingAll ? 'see_less' : 'see_all']);
                });
            }

            $('.option', $secondaryOptionsContainer).rebind('click.propay', (e) => {
                const $this = $(e.currentTarget);
                const optionType = $this.is('.option.secondary') ? 'secondary' : 'tertiary';
                const index = +$this.attr('data-value');
                const options = this.paymentGateways[optionType];

                if (options[index].gatewayName === this.currentGatewayName) {
                    return;
                }

                $('.radio', $secondaryOptionsContainer).removeClass('radioOn').addClass('radioOff');
                $('.radio', $this).removeClass('radioOff').addClass('radioOn');

                handleProviderClick(e, optionType);
            });
        };

        pro.propay.handleProviderClick = handleProviderClick;


        const renderPrimaryDropdown = () => {

            this.usingBalance = false;
            this.balanceStringForDropdown = false;

            let preSelected;

            pro.propay.createDropdown($primaryOptionsContainer, {

                placeholder: l['1523'],
                items: this.paymentGateways.primary.reduce((acc, gateway) => {

                    let text = typeof gateway === 'string'
                        ? gateway
                        : gateway.displayName;
                    let tooltip;
                    let svg;
                    let extraClasses = '';
                    let id;

                    if (gateway && typeof gateway === 'object') {
                        if (gateway.gatewayId === 0) {
                            if (pro.propay.useBalance(gateway)) {
                                extraClasses += ' balance';
                                this.usingBalance = true;
                                this.balanceWasSufficient = true;
                                this.balanceStringForDropdown = true;
                                text = `${l[7108]}: ${formatCurrency(pro.propay.proBalance)}`;
                                tooltip = l.balance_limited_one_off;
                                svg = 'icon-mega-thin-solid';
                            }
                            else {
                                tooltip = l.voucher_limited_one_off;
                                svg = 'icon-ticket';
                            }
                        }
                        else if (gateway.gatewayId === this.BITCOIN_GATE_ID) {
                            extraClasses += ' bitcoin-dropdown-item';
                        }
                        else if (gateway.gatewayName === 'stripe') {
                            svg = 'icon-credit-card';
                        }
                        else if (gateway.gatewayName === 'stripeGP') {
                            svg = ' sprite-fm-uni icon-google';
                        }
                        else if (gateway.gatewayName === 'stripeAP') {
                            svg = ' icon-apple';
                        }
                        else if (gateway.gatewayName === 'stripeID') {
                            svg = ' sprite-fm-uni icon-ideal';
                        }
                    }
                    else {
                        id = "payment-more-options";
                    }

                    const dropdownOption = {
                        text,
                        svg,
                        tooltip,
                        id,
                        className: 'option' + extraClasses + (gateway ? ` ${gateway.gatewayName}` : ''),
                        value: gateway.gatewayName,
                        icon: gateway && gateway.gatewayName,
                    };

                    if ((gateway && gateway.gatewayName) && (gateway.gatewayName === this.previousPurchaseProvider)) {
                        preSelected = dropdownOption;
                        pro.propay.updatePayment();
                    }

                    acc.push(dropdownOption);

                    return acc;
                }, []),
                selected: preSelected,
            });

            $('.option', $primaryOptionsContainer).rebind('click.propay', (e) => handleProviderClick(e, 'primary'));
        };

        renderPrimaryDropdown();
        if (this.paymentGateways.secondary) {
            renderSecondaryOptions();
        }
    },

    proceedPayment(paymentType, gatewayId) {
        'use strict';

        let showLoading = false;
        if (paymentType === 'creditcard') {
            showLoading = true;
        }

        this.isNewAccount = pro.propay.signup.getIsNewAccount();
        if (!this.isNewAccount && mega.discountInfo && this.discountInfo) {
            mega.discountInfo.used = true;
        }

        // Show different loading animation text depending on the payment methods
        switch (showLoading && this.proPaymentMethod) {
            case 'stripe':
                break;
            case 'stripeID':
                // Debounce so a fast invalidInput from the iframe cancels the show before it appears (avoids flicker)
                delay('propay.stripeOverlay', () => pro.propay.showLoadingOverlay('transferring'), 100);
                break;
            case 'bitcoin':
                pro.propay.showLoadingOverlay('loading');
                break;
            case 'pro_prepaid':
            case 'perfunctio':
                pro.propay.showLoadingOverlay('processing');
                break;
            default:
                pro.propay.showLoadingOverlay('transferring');
        }

        if (gatewayId === 0) {
            pro.propay.sendPurchaseToApi(gatewayId);
        }
        else if (gatewayId === this.BITCOIN_GATE_ID) {
            bitcoinDialog.redirectToSite();
        }
        else if (gatewayId === 19) {
            if (this.sca) {
                addressDialog.processUtcResult(this.sca.utcResult, this.sca.saleId);
            }
            else if (this.useSavedCard) {
                pro.propay.showLoadingOverlay('processing');
                addressDialog.validateAndPay(pro.propay.initBillingInfo, false, true);

                // Without a payment button the API charges the saved card, so no iframe in the page may submit too
                if (this.usedSavedCard()) {
                    return;
                }
            }
            const iframe = document.getElementById('stripe-widget');
            if (iframe && iframe.contentWindow) {
                iframe.contentWindow.postMessage('submit', '*');
            }
        }
        else if (gatewayId === 16) {
            addressDialog.validateAndPay(pro.propay.initBillingInfo, false, true);
        }
        else if (gatewayId === astroPayDialog.gatewayId) {
            astroPayDialog.submit();
        }

        // Dynamic/Union Pay and Sabadell need the uts/utc calls first, the utc result carries the redirect form data
        else if ((gatewayId === unionPay.gatewayId) || (gatewayId === sabadell.gatewayId)) {
            pro.propay.sendPurchaseToApi(gatewayId);
        }
    },

    toggleContinueButtonLoading(showLoading, loadingReason) {
        'use strict';

        if (!pro.propay.onPropayPage()) {
            return;
        }

        const reasons = pro.propay.continueButtonLoadingReasons;

        loadingReason = loadingReason || 'unknown';

        if (showLoading) {
            reasons.add(loadingReason);
        }
        else {
            reasons.delete(loadingReason);
        }

        if (reasons.size > 0 && !showLoading) {
            return;
        }

        pro.propay.$continueButton
            .toggleClass(
                'loading sprite-fm-theme-after icon-loader-throbber-light-outline-after select-none visible-txt',
                showLoading || reasons.size > 0
            );
    },

    initContinueButton() {
        'use strict';
        pro.propay.$continueButton = $('.continue', this.$page);

        if (!pro.propay.$continueButton) {
            return;
        }

        pro.propay.$continueButton.rebind('click.propay', () => {

            if (pro.propay.$continueButton.hasClass('loading')
                || pro.propay.$continueButton.hasClass('disabled')
                // Prevent re-entry while the async billing/discount refresh is in progress
                // loadMembershipPlans() replaces the button, losing its loading state
                || pro.propay.continueInFlight) {
                return;
            }

            if (self.u_attr && u_attr.s4 && !pro.propay.s4WarningConfirmed
                && (pro.propay.planNum === pro.ACCOUNT_LEVEL_PRO_II
                    || pro.propay.planNum === pro.ACCOUNT_LEVEL_PRO_III)) {

                msgDialog(
                    `*warningb:!^${l.view_plans}!${l.continue_upgrade}`, '', '',
                    l.enabled_s4_when_upg_acc,
                    (res) => {
                        if (res === true) {
                            pro.propay.s4WarningConfirmed = true;
                            pro.propay.$continueButton.trigger('click.propay');
                            eventlog(501436);
                        }
                        else if (res === false) {
                            // Scroll to the Pro Flexi plan
                            sessionStorage.mScrollTo = 'flexi';
                            loadSubPage('pro');
                            eventlog(501437);
                        }
                        else {
                            eventlog(501438);
                        }
                    }
                );

                eventlog(501435);
                return;
            }

            if (this.hasGatewayCountryMismatch()) {
                this.countryMismatchAttempted = true;
                this.updateCountryMismatchWarning();
                this.updateContinueDisabled();
                return;
            }

            pro.propay.continueInFlight = true;
            pro.propay.skItems.continueBtn.startLoad();

            pro.propay.billing.hasAttemptedSubmit = true;
            pro.propay.billing.validateBillingInfo(2).then((isValid) => {

                if (!isValid) {
                    pro.propay.showErrors();
                    pro.propay.skItems.continueBtn.endLoad();
                    return;
                }

                const reasons = this.blockFlow();
                const paymentType = this.getPaymentType(this.currentGateway);
                const gatewayId = this.currentGateway && this.currentGateway.gatewayId;
                pro.propay.paymentType = gatewayId;

                this.showErrors(reasons);
                if (reasons) {
                    return;
                }

                if (pro.propay.billing.canProceedToPayment
                    && !pro.propay.billing.showingPaymentSection
                    && pro.propay.billing.requiresSecondaryStage(this.currentGateway.gatewayId)
                    && !pro.propay.billing.showsBillingConcurrently(this.currentGateway.gatewayName)) {
                    pro.propay.billing.showPaymentSection();
                    return;
                }

                if (pro.propay.billing.canProceedToPayment
                    && this.currentGateway.gatewayId === pro.propay.BITCOIN_GATE_ID) {
                    addressDialog.validateAndPay(pro.propay.initBillingInfo, false, true);
                    return;
                }

                this.userSubsGatewayId =
                    M.account.sgwids && M.account.sgwids.length > 0 ? M.account.sgwids[0] : null;

                delay('subscribe.plan', eventlog.bind(null, 99788));

                if (this.isNewAccount) {
                    const requiresAccount = this.signup.checkPaymentType();

                    if (requiresAccount === 1
                        && pro.propay.signup.accountCreationFinished
                        && this.currentGateway.gatewayId === this.BITCOIN_GATE_ID) {

                        sessionStorage.setItem('acc_creation_bitcoin', '1');
                        window.location.reload();
                        return;
                    }

                    if ((requiresAccount === 2 || this.paymentButton
                            || this.currentGateway.gatewayId === this.BITCOIN_GATE_ID)
                        && !pro.propay.signup.accountCreationFinished && pro.propay.billing.canProceedToPayment) {

                        pro.propay.toggleContinueButtonLoading(true, 'accountCreation');
                        this.signup.continueAccountCreation();
                        return;
                    }

                    if (requiresAccount === 3) {
                        addressDialog.proceedToPay(pro.propay.initBillingInfo, false, true);
                        return;
                    }
                }

                if (u_type === false) {

                    u_storage = init_storage(localStorage);

                    u_checklogin({
                        checkloginresult() {
                            pro.propay.proceedPayment(paymentType, gatewayId);

                        }
                    }, true);
                }
                else {
                    // Store the gateway name for later
                    console.assert(pro.propay.proPaymentMethod, 'check this...invalid gateway');

                    if (String(pro.propay.proPaymentMethod).indexOf('ecp') === 0
                        || String(pro.propay.proPaymentMethod).toLowerCase().indexOf('stripe') === 0) {

                        if (pro.propay.userSubsGatewayId === 2 || pro.propay.userSubsGatewayId === 3) {
                            // Detect the user has subscribed to a Pro plan with Google Play or Apple store
                            // pop up the warning dialog but let the user proceed with an upgrade
                            msgDialog('warninga', '', l.warning_has_subs_with_3p, '', () => {
                                pro.propay.proceedPayment(paymentType, gatewayId);
                            });
                        }
                        else {
                            pro.propay.proceedPayment(paymentType, gatewayId);
                        }
                    }
                    else {
                        // For other methods we do a uts and utc call to get the provider details first
                        pro.propay.proceedPayment(paymentType, gatewayId);
                    }
                }
            }).catch((ex) => {
                pro.propay.showErrors();
                console.error(ex);
            }).finally(() => {
                pro.propay.continueInFlight = false;
                pro.propay.skItems.continueBtn.endLoad();
            });

            this.setContinuebuttonText();
        });
    },

    setContinuebuttonText(hide) {
        'use strict';
        const recurringEnabled = this.currentGateway && this.currentGateway.supportsRecurring;
        const gatewayId = this.currentGateway && this.currentGateway.gatewayId;

        const $continueButton = $('.continue', this.$page)
            .toggleClass('hidden', !!this.paymentButton || !!hide || !this.currentGateway)
            .removeClass('continue-to-payment');

        if (hide) {
            return;
        }

        if (this.errors) {
            this.showErrors();
        }

        if (this.paymentButton || !this.currentGateway) {
            return;
        }

        let label = this.isNewAccount ? l.agree_continue : l.continue_to_payment;

        const concurrentBilling = this.currentGateway
            && pro.propay.billing.showsBillingConcurrently(this.currentGateway.gatewayName);

        if (pro.propay.billing.requiresSecondaryStage(this.currentGateway.gatewayId)
            && !pro.propay.billing.showingPaymentSection
            && !concurrentBilling) {
            $continueButton.addClass('continue-to-payment');
            label = l.continue_to_payment;
        }
        else if (this.shouldShowTrial()) {
            label = !this.isNewAccount ? l.start_free_trial : l.agree_continue;
        }
        else if (gatewayId === 16) {
            label = !this.isNewAccount ? l.continue_to_payment : l.agree_continue;
        }
        else if (gatewayId === 0) {
            label = !this.isNewAccount ? l['6190'] : l.agree_pay;
        }
        else if ((!gatewayId && (gatewayId !== 0)) || recurringEnabled) {
            label = !this.isNewAccount ? l.subscribe_btn : l.agree_sub;
        }

        $continueButton.text(label);
    },

    hideContinueButton() {
        'use strict';
        this.setContinuebuttonText(true);
    },

    fillBillingInfo(info) {
        'use strict';
        const $billingInfoTemplate = mega.templates
            .getTemplate('billing-info-tmplt', false, pro.propay.pageInfo.$templates)
            .removeClass('hidden template');

        if (!info || !info.firstname || !info.lastname || !info.address1 || !info.city || !info.country) {
            $billingInfoTemplate.addClass('empty');
        }
        else {
            $('.name', $billingInfoTemplate).text(info.firstname + ' ' + info.lastname);
            $('.address-1', $billingInfoTemplate).text(info.address1);
            if (info.address2) {
                $('.address-2', $billingInfoTemplate).text(info.address2);
            }
            else {
                $('.address-2', $billingInfoTemplate).addClass('hidden');
            }
            $('.city', $billingInfoTemplate).text(info.city);
            $('.country', $billingInfoTemplate).text(info.country + ', ' + info.postcode);
        }
        $('.billing-address .wrapper', this.$page).empty();
        $('.billing-address .wrapper', this.$page).safeAppend($billingInfoTemplate.prop('outerHTML'));
        $('.billing-address .wrapper .action', this.$page).rebind('click.propay', () => {
            addressDialog.init();
        });
    },


    async initBillingInfo(info) {
        'use strict';


        try {
            info = info || (u_attr && await mega.attr.get(u_attr.u, 'billinginfo', false, true).catch(dump));
        }
        catch (ex) {
            if (ex !== ENOENT) {
                eventlog(500718, String(ex));
                console.error(ex);
            }
        }


        const getBillingProp = (propName, encoded) => {
            if (!info[propName] || !encoded) {
                return info[propName];
            }
            const val = tryCatch(() => from8(info[propName]), () => {
                console.error(`Invalid utf-8 encoded key value ${propName} -> ${info[propName]}`);
            })();

            return val || info[propName];
        };

        let decodedInfo = false;

        if (info) {
            const isEncoded = !!info.version;

            decodedInfo = Object.keys(info).reduce((acc, value) => {
                acc[value] = getBillingProp(value, isEncoded);
                return acc;
            }, Object.create(null));
        }

        pro.propay.fillBillingInfo(decodedInfo);
        pro.propay.billing.prefillInfo();
    },

    renderLocaleInfo(forceEuro) {
        'use strict';

        const isEuro = forceEuro || (this.planObj.currency === 'EUR');

        $('.euro', this.$page).toggleClass('hidden', isEuro);
    },

    clearPage() {
        'use strict';
        this.currentGateway = null;
        this.currentGatewayName = null;
        this.savedCardInitiated = false;
        this.useSavedCard = null;
        this.paymentButton = null;

        this.showErrors(true);
        $('.continue', this.$page).removeClass('hidden');
        $('#voucher-code-input input').val('');


        addressDialog.billingInfoFilled = false;
    },

    renderPropayPage() {
        'use strict';

        this.clearPage();
        this.getPageElements();

        addressDialog.init(false, false, false, true).then(() => {
            this.renderGateways();
            this.selectPreSelectedGateway();
            this.initBillingInfo();
            this.renderPlanInfo();
            this.initContinueButton();
            this.renderLocaleInfo();
            this.updatePageInfo();
        });

        return true;
    },

    async loadPaymentGatewayOptions() {
        'use strict';
        const enableAllPaymentGateways = (localStorage.enableAllPaymentGateways) ? 1 : 0;

        const {result: gatewayOptions} = await api.req({a: 'ufpqfull', t: 0, d: enableAllPaymentGateways, v: 5});

        // TODO: Check if still on propay page

        // If an API error (negative number) exit early
        if ((typeof gatewayOptions === 'number') && (gatewayOptions < 0)) {
            $placeholderText.text('Error while loading, try reloading the page.');
            return false;
        }

        return gatewayOptions;
    },

    filterGatewayOptions(gatewayOptions) {
        'use strict';

        this.trialSupported = false;

        this.browser = String((ua.details || false).browser || '');

        let maxCorrPriceEuro;

        if (this.discountInfo) {
            maxCorrPriceEuro = this.discountInfo.edtp;
        }
        else if (this.planObj.isIn('showPlanDurGreaterThanEqual')) {
            maxCorrPriceEuro = this.planObj.durationOptions.reduce((acc, p) => {
                const plan = pro.getPlanObj(p);
                if (plan.instantDiscount) {
                    return acc;
                }
                if (plan.months >= this.initialDuration) {
                    return Math.max(acc, plan.priceEuro);
                }
                return acc;
            }, 0);

            maxCorrPriceEuro = maxCorrPriceEuro || Math.Infinity;
        }
        else {
            maxCorrPriceEuro = this.planObj.maxCorrPriceEuro;
        }

        let tempGatewayOptions = gatewayOptions.filter((gate) => {
            const validGate = this.checkGateway(gate, maxCorrPriceEuro);
            if (validGate) {
                this.trialSupported |= validGate.supportsTrial;
                const info = pro.getPaymentGatewayName(validGate.gatewayId, validGate);
                validGate.displayName = info.displayName;
                this.gatewaysByName[validGate.gatewayName] = validGate;
            }
            return validGate;
        });

        if (is_mobile) {
            tempGatewayOptions = mobile.propay.filterPaymentProviderOptions(tempGatewayOptions);
        }

        const discountInfo = pro.propay.getDiscount();
        const testGateway = localStorage.testGateway;
        if (discountInfo) {
            const discountPriceEuro = discountInfo.edtp;

            tempGatewayOptions = tempGatewayOptions.filter(gate => {
                if (gate.minimumEURAmountSupported > discountPriceEuro) {
                    return false;
                }
                if ((discountInfo.m < 12) && !gate.supportsMonthlyPayment
                    || (!(discountInfo.m % 12) && !gate.supportsAnnualPayment)) {
                    return false;
                }
                if (gate.supportsMultiDiscountCodes && gate.supportsMultiDiscountCodes === 1) {
                    return true;
                }
                return testGateway;
            });
        }

        // TODO: If discout, filter out gateways that don't support discount

        // TODO: filter out plans that dont support expensive plans

        // TODO: handle mobile

        if (tempGatewayOptions.length === 0) {
            console.error('No valid gateways returned from the API');
            msgDialog('warningb', '', l.no_payment_providers, '', () => {
                loadSubPage('pro');
            });
            return false;
        }

        const primaryOptions = [];
        const remainingOptions = [];

        let astropayCount = 0;

        const sortValues = {
            'stripe': 1,
            'ecp': 1.1,     // Stripe and ecp are mutually exclusive
            'stripeID': 2,
            'stripeAP': 3,
            'stripeGP': 4,
            'astropay': 5,
            'voucher': 8,
            'bitcoin': 9,
        };

        // TODO: Add VALUE for each gateway id
        const primaryGatewayIds = new Set([0, 4, 11, 16, 19]);
        const primaryStripe = new Set(['stripe', 'stripeAP', 'stripeGP', 'stripeID',]);

        for (let i = 0; i < tempGatewayOptions.length; i++) {
            const gateway = tempGatewayOptions[i];
            if (primaryGatewayIds.has(gateway.gatewayId)) {
                if (gateway.gatewayId === 11) {
                    if (astropayCount++ < 3) {
                        primaryOptions.push(gateway);
                    }
                    else {
                        remainingOptions.push(gateway);
                    }
                }
                else if (gateway.gatewayId === 19) {
                    if (primaryStripe.has(gateway.gatewayName)) {
                        primaryOptions.push(gateway);
                    }
                    else {
                        remainingOptions.push(gateway);
                    }
                }
                else {
                    primaryOptions.push(gateway);
                }
            }
            else {
                remainingOptions.push(gateway);
            }
        }

        const getSortVal = (gateway) => {
            return gateway.gatewayId === 11 ? 'astropay' : gateway.gatewayName;
        };

        primaryOptions.sort((a, b) => {
            const sortValA = getSortVal(a);
            const sortValB = getSortVal(b);
            if (!sortValues[sortValA] || !sortValues[sortValB]) {
                if (sortValues[sortValA]) {
                    return -1;
                }
                else if (sortValues[sortValB]) {
                    return 1;
                }
                return 0;
            }
            return sortValues[getSortVal(a)] - sortValues[getSortVal(b)];
        });

        this.paymentGateways.primary = primaryOptions;
        this.paymentGateways.secondary = remainingOptions.length && remainingOptions.splice(0, 5);
        this.paymentGateways.tertiary = remainingOptions.length && remainingOptions;

        return this.paymentGateways;
    },

    updateContinueDisabled() {
        'use strict';
        const countryBlocked = this.countryMismatchAttempted && this.hasGatewayCountryMismatch();
        $('.continue', this.$page).toggleClass('disabled', countryBlocked);
    },

    hasGatewayCountryMismatch() {
        'use strict';
        const gw = this.currentGateway;
        const country = pro.propay.billing && pro.propay.billing.country;
        if (!gw || !Array.isArray(gw.countries) || !gw.countries.length || !country) {
            return false;
        }
        return !gw.countries.includes(country);
    },

    updateCountryMismatchWarning() {
        'use strict';
        if (!this.$page) {
            return;
        }
        const mismatch = this.hasGatewayCountryMismatch();
        if (!mismatch) {
            this.countryMismatchAttempted = false;
        }
        $('.gateway-country-unsupported', this.$page)
            .toggleClass('hidden', !mismatch)
            .toggleClass('error', mismatch && this.countryMismatchAttempted);
    },

    initSkItems() {
        'use strict';
        const page = document.getElementById('propay');
        const footerItems = page.querySelectorAll('footer, .footer-item');
        this.skItems.footers = this.sk.initSk(footerItems);


        this.skItems.stripeTemplate = this.sk.initSk(page.querySelector('.sk-stripe-loading'));
        this.skItems.stripeTemplate.startLoad();

        this.skItems.leftBlock = this.sk.initSk(page.querySelector('.left-block'), 4);
        this.skItems.leftBlock.startLoad();
        this.skItems.rightBlock = this.sk.initSk(page.querySelector('.right-block'));

        lazy(this.skItems, 'bitcoin', () => {
            const bitcoinElement = page
                .querySelector(".left-block-wrapper .specific-payment-info .bitcoin-invoice-dialog");
            return pro.propay.sk.initSk(bitcoinElement, 4);
        });

        lazy(this.skItems, 'continueBtn', () => {
            const continueButtons = page.querySelectorAll('.continue');
            return pro.propay.sk.initSk(continueButtons);
        });

        lazy(this.skItems, 'billingAddress', () => {
            const billingAddress = page.querySelector('.billing-address');
            return pro.propay.sk.initSk(billingAddress);
        });

        lazy(this.skItems, 'priceInfo', () => {
            const priceInfo = page.querySelector('.right-block .plan-card .content .pricing');
            return pro.propay.sk.initSk(priceInfo);
        });
    },

    selectPreSelectedGateway() {
        'use strict';

        if (sessionStorage.getItem('acc_creation_bitcoin')) {
            pro.propay.ignoreDropdownContainerClick = true;
            $('.bitcoin-dropdown-item', this.$page).click();
        }
    },

    finishInit() {
        'use strict';
        this.setContinuebuttonText();
        this.pageInitialised = true;
        this.sk.endLoadAll();
        if (!is_mobile) {
            // Content is only sized once loading finishes, so the scrollbar needs a second pass.
            initPerfectScrollbar(
                $(this.getScrollBlock()),
                {suppressScrollX: true}
            );
        }
    },

    init() {
        'use strict';

        // A re-render detaches the node a previous visit cached
        this.scrollBlock = null;

        // Reset the guard in case a previous flow was abandoned before reaching
        this.continueInFlight = false;
        this.s4WarningConfirmed = false;

        if (is_mobile) {
            document.body.classList.remove('psa-notification');
            const bannerNode = document.querySelector('.psa-holder .banner');
            if (bannerNode) {
                bannerNode.classList.add('hidden');
            }
        }

        this.initSkItems();
        this.$page = $('#propay');

        // S4 trial-expired banner when coming from expiry dialog
        if (sessionStorage.s4exptrupg) {
            delete sessionStorage.s4exptrupg;

            if (this.$page[0] && 'main' in s4) {
                s4.main.renderExpiredPropayBanner(
                    this.$page[0].querySelector('.back-header-wrapper')
                );
            }
        }
        this.skItems.footers.startLoad();
        this.skItems.rightBlock.startLoad();

        // Carried over from the pricing page, and dropped once the user leaves these pages
        pro.watchDisplayCurrency();

        const userBusInfo = u_attr && u_attr.b;
        const userIsBusMasterAcc = userBusInfo && u_attr.b.m;
        const userFlexiInfo = u_attr && u_attr.pf;
        const userExpOrGrace = pro.isExpiredOrInGracePeriod((userBusInfo || userFlexiInfo || Object.create(null)).s);

        if (userBusInfo) {
            // If Business sub-user or account is not expired/grace period, don't allow access to propay
            if (!userIsBusMasterAcc || !userExpOrGrace) {
                loadSubPage('start');
                return;
            }
            // If Business master account and expired/grace period, redirect to repay page
            if (userIsBusMasterAcc && userExpOrGrace) {
                loadSubPage('repay');
                return;
            }
        }

        if (userFlexiInfo) {
            // If Pro Flexi account is not expired/grace period, don't allow access to propay
            if (!userExpOrGrace) {
                loadSubPage('start');
                return;
            }
            // If Pro Flexi account and expired/grace period, redirect to repay page
            loadSubPage('repay');
            return;
        }

        // If a current Pro Flexi user (not expired/grace period), don't allow
        // access to this Pro Pay page or they would end up purchasing a new plan
        if (u_attr && u_attr.pf && !pro.isExpiredOrInGracePeriod(u_attr.pf.s)) {
            loadSubPage('start');
            return;
        }

        if (u_type === false || !localStorage.awaitingConfirmationAccount || !isEphemeral()) {
            delete sessionStorage.acc_creation_bitcoin;
            delete sessionStorage.acc_creation_button;
        }

        // Ephemeral accounts (accounts not registered at all but have a few files in the cloud
        // drive) are *not* allowed to reach the Pro Pay page as we can't track their payment (no email address).
        // Accounts that have registered but have not confirmed their email address yet *are* allowed to reach the Pro
        // Pay page e.g. if they registered on the Pro Plan selection page first (this gets more conversions).
        if ((u_type === 0) && (localStorage.awaitingConfirmationAccount === undefined)) {
            // loadSubPage('pro');
            // return;
        }

        if (!this.setPlanFromUrl()) {
            loadSubPage('pro');
            return;
        }

        // Scopes the holder and the dialogs, which CSS cannot reach from the page itself.
        // Past the redirecting guards above, or it outlives the page on every one of them.
        document.body.classList.add('propay-page');

        if (!is_mobile) {
            initPerfectScrollbar(
                $(this.getScrollBlock()),
                {suppressScrollX: true}
            );
        }

        this.preloadAnimation();

        delete pro.propay.discountInfo;
        delete pro.propay.instantDiscount;
        delete pro.propay.planObj;
        delete pro.propay.currentPlanData;
        delete pro.propay.alreadyOnTrial;

        let discountInfo = pro.propay.getDiscount();
        if (discountInfo && discountInfo.used) {
            delete mega.discountCode;
            delete mega.discountInfo;
            discountInfo = null;
        }
        this.discountInfo = discountInfo;

        this.loadingPage = true;

        if (pro.propay.pageChangeHandler) {
            mBroadcaster.removeListener(pro.propay.pageChangeHandler);
            delete pro.propay.pageChangeHandler;
        }

        $('.back-button', this.$page).rebind('click', () => {

            // The pro page bounces to mega.io in this case, so skip the intermediate load
            if (!pro.proplan2.canAccessProPage()) {
                return mega.redirect('mega.io', 'pricing', false, false);
            }

            loadSubPage('pro');
        });

        pro.propay.pageChangeHandler = mBroadcaster.addListener('pagechange', () => {
            if (!pro.propay.onPropayPage()) {
                pro.propay.hideLoadingOverlay();
                pro.propay.scrollBlock = null;
                document.body.classList.remove('propay-page');
                // Reset country so a return visit picks up IP-detected again, not the prior pick.
                pro.propay.billing.initialCountry = undefined;
                mBroadcaster.removeListener(pro.propay.pageChangeHandler);
                delete pro.propay.pageChangeHandler;
            }
        });

        pro.propay.signup.initNewAccountDetails();

        this.loadPlansAndCheckStorage().then((canProceed) => {

            if (!canProceed || !this.onPropayPage()) {
                loadSubPage('pro');
                return false;
            }

            // Needs the plans, to tell a currency that is on offer from one that is not
            pro.applyUrlCurrency();

            if (discountInfo && !this.instantDiscount) {
                if (!this.isNewAccount) {
                    mega.discountInfo.used = true;
                }
                pro.propay.discountInfo = discountInfo;
                this.fromURL = true;
            }

            if (is_mobile) {
                mobile.propay.init();
            }

            const isFlexi = this.planObj.level === pro.ACCOUNT_LEVEL_PRO_FLEXI;

            this.$page = $('#propay')
                .toggleClass('discount', !!discountInfo)
                .toggleClass('euro', this.planObj.currency === 'EUR')
                .toggleClass('flexi', isFlexi)
                .toggleClass('mobile-device', !!is_mobile);
            // AR class is driven by the user-selected billing country - refreshed after
            // billing.init resolves and on every country-dropdown change.

            this.trial = this.planObj.trial;

            clickURLs();

            const promises = [
                this.loadPaymentGatewayOptions(),
                this.getSavedCard(),
                this.planObj.getInstantDiscountInfo(),
                pro.propay.billing.init(),
            ];

            this.anyPlanOfLevelDiscounted = !this.fromURL
                && this.planObj.durationOptions.some(p => p[pro.UTQA_RES_INDEX_EXTRAS].insdis);

            Promise.all(promises).then(([gatewayOptions, , discountInfo]) => {

                if (!pro.propay.onPropayPage()) {
                    return;
                }

                this.getPreviousProvider();

                if (discountInfo) {
                    this.discountInfo = discountInfo;
                    this.instantDiscount = true;
                }

                this.filterGatewayOptions(gatewayOptions);

                this.pageInfo.initialized = false;

                this.initSwitchers();

                this.renderPropayPage();

                this.initResizeHandler();

                const propayPageVisitEventId = pro.propay.getPropayPageEventId(pro.propay.planNum);

                const checkGateways = (gateways) => Array.isArray(gateways) && gateways.find((g) => {
                    return (g.gatewayName === this.previousPurchaseProvider);
                });

                let preSelectedType = this.previousPurchaseProvider
                    ? 'tertiary'
                    : false;

                if (preSelectedType) {
                    if (checkGateways(this.paymentGateways.primary)) {
                        preSelectedType = 'primary';
                    }
                    else if (checkGateways(this.paymentGateways.secondary)) {
                        preSelectedType = 'secondary';
                    }
                }

                // If user has made a payment before, show the payment method used.
                // It will be pre-selected.
                const preSelect = () => {
                    const $paymentMethod = preSelectedType === 'primary'
                        ? $(`.option.selected`, this.$primaryOptionsContainer)
                        : $('.option:has(.radioOn:not(input))', this.$secondaryOptionsContainer);
                    if ($paymentMethod.length) {
                        pro.propay.handleProviderClick({currentTarget: $paymentMethod}, preSelectedType);
                        if (preSelectedType !== 'primary') {
                            pro.propay.preSelect = true;
                            document.getElementById('payment-more-options').click();
                            pro.propay.preSelect = false;
                        }
                    }
                    this.finishInit();
                };

                // If payment requires billing info, wait for it to be loaded before proceeding
                if (addressDialog.loadingBillingInfo) {
                    addressDialog.loadingBillingInfo.then(() => {
                        preSelect();
                    });
                }
                else {
                    preSelect();
                }


                eventlog(propayPageVisitEventId);
            });
        }).catch((ex) => {
            eventlog(500719, String(ex));
            console.error(ex);
        });

    },

    initResizeHandler() {
        'use strict';

        const breakpoint = 1080;

        let previousWidth = $(window).width();
        let newWidth;

        // Stale scrollbar rails prop up scrollHeight, leaving blank scrollable space below the page
        const updateScrollbar = is_mobile ? nop : SoonFc(40, () => Ps.update(this.getScrollBlock()));

        $(window).rebind('resize.propay-page', () => {
            if (page.slice(0, 7) !== 'propay_') {
                $(window).off('resize.propay-page');
                return;
            }

            updateScrollbar();

            if (!this.paymentButton) {
                return;
            }

            newWidth = $(window).width();
            if ((previousWidth < breakpoint) && (newWidth >= breakpoint)
            || (previousWidth >= breakpoint) && (newWidth < breakpoint)) {
                previousWidth = newWidth;
                this.updatePayment();
            }
        });
    },

    getDiscount() {
        'use strict';

        this.instantDiscount = false;

        if (mega.discountInfo) {
            if (d && localStorage.discountDuration) {
                mega.discountInfo.m = parseInt(localStorage.discountDuration);
            }
            if (d && localStorage.discount) {
                mega.discountInfo = JSON.parse(localStorage.discount);
            }
        }
        if (mega.discountInfo && mega.discountInfo.pd && mega.discountInfo.al === pro.propay.planNum) {
            return mega.discountInfo;
        }

        if (this.planObj && this.planObj.fullDiscountInfo) {
            this.instantDiscount = true;
            return this.planObj.fullDiscountInfo;
        }

        return false;
    },

    redeemFreeTrial() {

        'use strict';

        if (!(pro.propay.proPaymentMethod.toLowerCase().indexOf('stripe') === 0)) {
            console.error('redeemFreeTrial: Invalid payment method:', pro.propay.proPaymentMethod);
            return;
        }

        this.skItems.continueBtn.startLoad('purchase');

        pro.lastPaymentProviderId = addressDialog.gatewayId_stripe;

        const extra = Object.assign({}, addressDialog.extraDetails);

        extra.taxCode = pro.propay.billing.getTaxNumberForApiReq();
        extra.b2b = pro.propay.billing.isBusinessUse ? 1 : 0;
        extra.inv = ['business', 'invoice'].includes(pro.propay.billing.getBillingType()) ? 1 : 0;

        if (this.usedSavedCard()) {
            extra.pmid = this.savedCard.id;
        }

        const rftRequest = {
            a: 'rft',
            it: pro.propay.selectedProPackage[pro.UTQA_RES_INDEX_ITEMNUM],
            id: pro.propay.selectedProPackage[pro.UTQA_RES_INDEX_ID],
            gw: addressDialog.gatewayId_stripe,
            country: pro.propay.billing.country,
            extra,
        };

        return api.screq(rftRequest).then(({result}) => {
            if (this.currentGateway.gatewayId !== addressDialog.gatewayId_stripe) {
                console.warn('Payment type changed during loading');
                return;
            }
            if (!extra.pmid && this.usedSavedCard()) {
                pro.log('redeemFreeTrial: saved card chosen during rft, card form not loaded');
                this.skItems.continueBtn.endLoad('purchase');
                return;
            }
            // EEXIST inside url means trial already used; on utc/uts it means discount already redeemed.
            if (result.url && typeof result.url === 'object' && result.url.error === EEXIST) {
                addressDialog.showTrialAlreadyUsedDialog();
                return;
            }
            pro.propay.trial.trialId = result.id;
            // Trial is always stripe. If this changes, do not pass true, instead pass gate === stripe
            addressDialog.processUtcResult({'EUR': result.url}, true, result.id);
        }).catch((ex) => {
            eventlog(500720, String(ex));
            reportError(ex);
            tell(ex < 0 ? api_strerror(ex) : ex);
        });
    },


    /**
     * Gets the wording for the plan subscription duration in months or years.
     * This is used by a number of the payment provider dialogs.
     * @param {Number} numOfMonths The number of months
     * @returns {String} Returns the number of months e.g. '1 month', '1 year'
     */
    getNumOfMonthsWording(numOfMonths, forceMonths) {
        'use strict';

        if (!forceMonths && numOfMonths === 12) {
            return l[923];     // 1 year
        }

        return mega.icu.format(l[922], numOfMonths); // xx month(s)
    },

    /**
     * Renders the string for recurring plan based on number of months available
     * @param {Number} months The number of months
     * @returns {String}
     */
    getRecurringDurationWording(months) {
        'use strict';

        switch (months) {
            case 12: return l.recurring_yearly;
            case 24: return l.recurring_2_yearly;
            default: return l.recurring_monthly;
        }
    },

    getPlan(returnArr) {
        'use strict';
        return returnArr ? this.planObj.planArray : this.planObj;
    },

    /**
     * Hides the payment processing/transferring/loading overlay
     */
    hideLoadingOverlay() {
        'use strict';
        if (pro.propay.$backgroundOverlay && pro.propay.$loadingOverlay) {
            pro.propay.$backgroundOverlay.addClass('hidden')
                .removeClass('payment-dialog-overlay');
            pro.propay.$loadingOverlay.addClass('hidden');
        }
    },

    createFreeTrialSection(formattedPrice, curr, information) {
        'use strict';

        if (!formattedPrice || !curr) {
            return false;
        }

        information = information || Object.create(null);
        information.days = information.days || 7;
        information.id = information.id || makeid(10);
        information.startDate = information.startDate
            || time2date((Date.now() / 1000) + information.days * 24 * 60 * 60, 2);

        const vpnWarnDays = 2;
        const pwmWarnDays = 4;

        const steps = {
            1: {    // VPN Feature (bits)
                0: l.unlock_secure_browsing,
                [information.days - vpnWarnDays]: l.email_before_trial_end,
                [information.days]: l.sub_start_day
            },
            2: {    // PWM Feature (bits)
                0: l.fast_login_secure_passwords,
                [information.days - pwmWarnDays]: l.email_before_trial_end,
                [information.days]: l.sub_start_day
            }
        };

        // Just in case this is accidentally called multiple times for the same element, or to update an element
        if (information.id) {
            $('#' + information.id).remove();
        }

        const $template = mega.templates.getTemplate('free-trial-card-temp')
            .addClass(information.type + information.classList);

        const { months: m } = this.planObj;
        const durationText = m === 12 && l.days_free_then_price_y
            || m === 24 && l.days_free_then_price_2y
            || l.days_free_then_price_m;
        const priceText = mega.icu.format(durationText, information.days)
            .replace('%1', formattedPrice + (curr === 'EUR' ? '' : '*'))
            .replace('%2', curr);

        const strings = steps[information.type] || steps['1'];
        const stringKeys = Object.keys(strings);
        strings[stringKeys[stringKeys.length - 1]] = strings[stringKeys[stringKeys.length - 1]]
            .replace('%1', information.startDate);

        for (let i = 0; i < stringKeys.length; i++) {
            $(`.step${i}.content`, $template).text(strings[stringKeys[i]]).removeClass('hidden');
            $(`.step${i}.when`, $template).text(i === 0
                ? l[1301]
                : mega.icu.format(l.on_day_n, stringKeys[i]));
        }

        $('.price', $template).text(priceText);

        const $taxInfo = $('.tax-info', $template);
        if (this.planObj.taxInfo) {
            $taxInfo.text(l.t_may_appy.replace('%1', pro.taxInfo.taxName)).removeClass('hidden');
        }
        else {
            $taxInfo.addClass('hidden');
        }

        return $template;
    },

    /**
     * Preloads the large loading animation so it displays immediately when shown
     */
    preloadAnimation() {
        'use strict';

        pro.propay.$backgroundOverlay = $('.fm-dialog-overlay', 'body');
        pro.propay.$loadingOverlay = is_mobile
            ? $('.payment-processing-mobile', 'body')
            : $('.payment-processing', 'body');

        // Check if using retina display
        var retina = (window.devicePixelRatio > 1) ? '@2x' : '';

        // Preload loading animation
        pro.propay.$loadingOverlay.find('.payment-animation')
            .attr('src',staticpath + '/images/mega/payment-animation' + retina + '.gif');
    },

    /**
     * Generic function to show the bouncing megacoin icon while loading
     * @param {String} messageType Which message to display e.g. 'processing', 'transferring', 'loading'
     */
    showLoadingOverlay: function(messageType) {

        // Show the loading gif
        pro.propay.$backgroundOverlay.removeClass('hidden')
            .addClass('payment-dialog-overlay');
        pro.propay.$loadingOverlay.removeClass('hidden');

        // Prevent clicking on the background overlay while it's loading, which makes
        // the background disappear and error triangle appear on white background
        $('.fm-dialog-overlay.payment-dialog-overlay').rebind('click', function(event) {
            event.stopPropagation();
        });

        var message = '';

        // Choose which message to display underneath the animation
        if (messageType === 'processing') {
            message = l[6960];                  // Processing your payment...
        }
        else if (messageType === 'transferring') {
            message = l[7203];                  // Transferring to payment provider...
        }
        else if (messageType === 'loading') {
            message = l[7006];                  // Loading...
        }

        // Display message
        $('.payment-animation-txt', pro.propay.$loadingOverlay).text(message);
    },

    /**
     * @returns {Object} Purchasable feature plans. Each feature plan should include
     * an array of features to show on the features table when the user goes
     * to cancel their subscription
     */
    purchasableFeaturePlans() {
        'use strict';
        return {
            'vpn': {
                'cancelSubFeatures': [
                    l.vpn_cancel_subfeature1,
                    l.vpn_cancel_subfeature2,
                    l.vpn_cancel_subfeature3,
                    l.vpn_cancel_subfeature4,
                ]
            },
            'pwm': {
                'cancelSubFeatures': [
                    l.pwm_cancel_subfeature1,
                    l.pwm_cancel_subfeature2,
                    l.pwm_cancel_subfeature3,
                ]
            },
        };
    },

    /**
     * Find the regular plan a targeted discount applies to (its discounted price is in the dci).
     * @param {Number} al Account level
     * @param {Number} [m] Months, default 12; falls back to the level's 1-month plan
     * @returns {Promise<Array|undefined>} utqa plan array for pro.getPlanObj, or undefined when this country
     * has no plan at that level (e.g. Pro Lite where it is not sold)
     */
    async getDiscountedPlanInfo(al, m) {
        'use strict';

        await pro.loadMembershipPlans();

        const alIndex = pro.UTQA_RES_INDEX_ACCOUNTLEVEL;
        const monthIndex = pro.UTQA_RES_INDEX_MONTHS;

        return pro.membershipPlans.find(plan => plan[alIndex] === al && plan[monthIndex] === (m || 12))
            || pro.membershipPlans.find(plan => plan[alIndex] === al && plan[monthIndex] === 1);
    },

    renderDiscountOffer(dci, matchedPlanObj, cardOptions) {
        'use strict';

        const {
            al,       // Account level
            dc,       // Discount code
            m,        // Months
            lcc,      // Currency
            ldtp,     // Discount price
            ldtpn,    // Discount net price
            // ltp,   // Current price
            // ltpn,  // Current net price
            edtp,     // Discount price (Eur)
            edtpn,    // Discount net price (Eur)
            // etp,   // Current price (Eur)
            // etpn,  // Current net price (Eur)
            pd,       // Discount value
            ex,       // Expiration time
            tx,       // Tax value
            txe,      // Tax excempt
            txn       // Tax label
        } = dci;
        // Both sides are quoted, so follow the displayed currency and fall back where there is no local
        const isEuro = pro.displayEuro || !lcc || lcc === 'EUR';
        const currency = isEuro && 'EUR' || lcc;
        const isBeforeTax = txe === 2 && +tx;
        const newPrice = isEuro ? (isBeforeTax ? edtpn : edtp) : (isBeforeTax ? ldtpn : ldtp);
        const prevPrice = matchedPlanObj.getPricing(true, m)[isEuro ? 'priceEuro' : 'price'];

        const template = mega.templates.getTemplate('discount-dialog-content-temp')[0];
        template.querySelector('h1').textContent = pro.getProPlanName(al);
        template.querySelector('.promo-overtext').textContent = l.notif_limited_time_offer;

        const percentageDiscount = pro.calculateSavings(
            [pd, matchedPlanObj.hasYearlyDiscount ? pro.yearlyDiscountPercentage : 0]);
        template.querySelector('.duration').appendChild(
            parseHTML(mega.icu.format(l.for_months, m).replace('%1', formatPercentage(percentageDiscount)))
        );

        template.querySelector('.previous-price .amount').textContent = formatCurrency(
            prevPrice,
            currency,
            'narrowSymbol'
        );
        template.querySelector('.price').textContent =
            formatCurrency(newPrice, currency, 'narrowSymbol') + (isEuro ? '' : '*');

        const featureArr = [
            l.mega_vpn,
            l.mega_pwm,
        ];
        const features = template.querySelector('.features');

        for (let i = 0; i < featureArr.length; i++) {
            const row = mCreateElement('div', { class: 'flex flex-row gap-2 items-center my-1' }, [], features);

            mCreateElement('i', { class: 'sprite-fm-mono icon-check-thin-outline red icon-size-6' }, [], row);
            const txt = mCreateElement('div', null, [], row);

            txt.textContent = featureArr[i];
        }

        const hint = [];

        if (!isEuro) {
            hint.push(l.est_price);
        }

        if (isBeforeTax) {
            hint.push(`${l.t_may_appy.replace('%1', txn)}`);
        }

        if (hint.length) {
            const hintEl = template.querySelector('.price-hint');

            if (hintEl) {
                hintEl.textContent = `* ${hint.join(' ')}`;
                hintEl.classList.remove('hidden');
            }
        }

        const perMonth = template.querySelector('.per-month');

        perMonth.textContent = currency;

        const valueKeys = [
            [matchedPlanObj.storage, l.of_storage],
            [matchedPlanObj.baseTransfer * m, l.of_transfer]
        ];

        for (let i = valueKeys.length; i--;) {
            const value = [valueKeys[i][0]];
            const el = mCreateElement('div', { class: 'font-body-1-bold text-color-medium' });
            el.textContent = valueKeys[i][1].replace('%1', bytesToSize(value, undefined, 4));
            perMonth.parentNode.after(el);
        }

        if (cardOptions) {
            const cardActions = mCreateElement('div', { class: 'discount-card-actions mt-4' }, [], template);
            if (!cardOptions.sharedCountdown) {
                const endsInInfo = mCreateElement('div', { class: 'ends-in-info' }, [], cardActions);
                cardOptions.updates.push(cardOptions.createCountdown(endsInInfo, ex));
            }
            const actions = mCreateElement('div', { class: 'flex flex-row justify-end mt-2' }, [], cardActions);
            cardOptions.createGrabButton(actions, dc);
            cardOptions.carousel.addPage({ element: template });
        }

        return template;
    },

    /**
     * @param {Object[]} dcis Discount data received from API
     * @param {Boolean} ignoreCooldown Whether to ignore the cooldown and show offer right away or not
     * @returns {Promise<void>}
     */
    async showDiscountOffer(dcis, ignoreCooldown) {
        'use strict';

        if (is_mobile || typeof page !== 'string' || page.includes('propay')) {
            return;
        }

        const { sheet } = mega.ui;

        if (!sheet || sheet.visible) {
            return;
        }

        let offers = [];
        for (let i = 0; i < dcis.length; i++) {
            const dci = dcis[i];
            const matchedPlan = await pro.propay.getDiscountedPlanInfo(dci.al, dci.m);
            const matchedPlanObj = matchedPlan && pro.getPlanObj(matchedPlan);

            if (matchedPlanObj) {
                offers.push({ dci, matchedPlanObj });
            }
        }

        if (!offers.length) {
            return;
        }

        const cooldown = 60 * 60 * 24 * 7 * 1000; // 1 week cooldown

        // check if we previewed a popup in the past week
        let discountOffers = u_attr['^!discountoffers'] ? JSON.parse(u_attr['^!discountoffers']) : null;

        if (ignoreCooldown) { // The dialog invoked manually
            eventlog(501022);
        }
        else if (discountOffers) { // Drop any offers still within their cooldown window
            offers = offers.filter(({ dci }) => {
                const seenAt = discountOffers[dci.dc];
                return !seenAt || Date.now() - seenAt >= cooldown;
            });

            if (!offers.length) {
                return;
            }

            eventlog(501020);
        }

        offers = offers.slice(0, 4);

        const isMultiple = offers.length > 1;
        let offerTimer = null;

        const storeViewTime = () => {
            discountOffers = discountOffers || Object.create(null);
            for (let i = offers.length; i--;) {
                discountOffers[offers[i].dci.dc] = Date.now();
            }
            mega.attr.set('discountoffers', JSON.stringify(discountOffers), -2, true);
        };

        const doCleanup = () => {
            sheet.overlayNode.classList.remove('overflow-hidden', 'discount-offer');
            sheet.headerTitleNode.classList.remove('h-40');

            if (sheet.contentNode.Ps) {
                sheet.contentNode.Ps.destroy();
            }

            if (offerTimer) {
                clearInterval(offerTimer);
            }

            storeViewTime();
        };

        const createGrabButton = (parentNode, dc) => {
            MegaButton.factory({
                parentNode,
                text: l.grab_deal,
                componentClassname: 'promo-button mx-2',
                type: 'normal'
            }).on('click.promoAccept', () => {
                eventlog(501019);
                sheet.hide();

                onIdle(() => {
                    doCleanup();
                    loadSubPage(`discount${dc}`);
                });
            });
        };

        const createCountdown = (parentNode, ex) => {
            const remainingLabel = mCreateElement('div', { class: 'font-bold text-color-high' }, [], parentNode);
            remainingLabel.textContent = l.offer_ends_in;

            const remainingCounter = mCreateElement(
                'div',
                { class: 'remaining flex flex-row items-center mt-2 text-color-high' },
                [],
                parentNode
            );

            const addDigit = (units) => {
                const digitClasses = 'font-bold me-1 text-color-high';
                let currentValue = 0;
                let digit = mCreateElement('div', { class: digitClasses }, [], remainingCounter);
                digit.textContent = currentValue;

                const label = mCreateElement('span', { class: 'text-color-medium me-3' }, [], remainingCounter);

                // Update function
                return (newValue) => {
                    if (newValue !== currentValue) {
                        currentValue = newValue;

                        const newNode = mCreateElement('div', { class: digitClasses });
                        newNode.textContent = newValue;

                        digit.replaceWith(newNode);
                        digit = newNode;
                    }

                    label.textContent = mega.icu.format(units, newValue);
                };
            };

            const updateDays = addDigit(l.plural_day);
            const updateHours = addDigit(l.plural_hour);
            const updateMinutes = addDigit(l.plural_minute);

            return () => {
                const now = parseInt(Date.now() / 1000);
                const difference = ex - now;

                if (difference <= 0) {
                    remainingCounter.textContent = l.notif_offer_expired;
                    return false;
                }

                updateDays(Math.floor(difference / (60 * 60 * 24)));
                updateHours(Math.floor((difference % (60 * 60 * 24)) / (60 * 60)));
                updateMinutes(Math.floor((difference % (60 * 60)) / 60));

                return true;
            };
        };

        const updates = [];
        const sharedCountdown = offers.every(({ dci }) => dci.ex === offers[0].dci.ex);
        const templates = [];
        const classList = ['discount-offer'];
        let contents = templates;
        let footer;
        let cardOptions;

        if (isMultiple) {
            const wrapper = mCreateElement('div', { class: 'discount-offers' });
            const carousel = new MegaCarousel({
                parentNode: wrapper,
                componentClassname: 'discount-carousel',
                perPage: 2
            });

            classList.push('discount-offer-multi');
            contents = [wrapper];
            cardOptions = { sharedCountdown, carousel, updates, createCountdown, createGrabButton };
        }

        for (let i = 0; i < offers.length; i++) {
            const { dci, matchedPlanObj } = offers[i];
            templates.push(this.renderDiscountOffer(dci, matchedPlanObj, cardOptions));
        }

        if (sharedCountdown) {
            const endsInInfo = mCreateElement('div', { class: 'ends-in-info' });
            updates.push(createCountdown(endsInInfo, offers[0].dci.ex));
            const slot = [endsInInfo];
            if (!isMultiple) {
                const actions = mCreateElement('div', { class: 'flex flex-row justify-end' });
                createGrabButton(actions, offers[0].dci.dc);
                slot.push(actions);
            }
            footer = { slot };
        }

        sheet.show({
            name: 'targeted-discount-dialog',
            classList,
            contents,
            centered: false,
            showClose: true,
            preventBgClosing: true,
            footer,
            onShow: () => {
                const { contentNode, headerTitleNode, overlayNode } = sheet;

                const img = mCreateElement(
                    'div',
                    {
                        class: 'promo-banner absolute -top-10 left-0'
                            + ' w-full h-full max-h-48 bg-center bg-no-repeat'
                    },
                    [],
                    headerTitleNode
                );

                img.addEventListener('click', () => {
                    eventlog(501021);
                });

                overlayNode.classList.add('overflow-hidden');
                headerTitleNode.classList.add('h-40');

                const tick = () => {
                    let anyLive = false;
                    for (let i = updates.length; i--;) {
                        if (updates[i]()) {
                            anyLive = true;
                        }
                    }

                    if (!anyLive) {
                        clearInterval(offerTimer);
                    }
                };

                tick();
                offerTimer = setInterval(tick, 60e3);

                sheet.addClass('discount-offer');

                if (!isMultiple) {
                    contentNode.Ps = new PerfectScrollbar(contentNode);
                }

                if (!ignoreCooldown && mega.ui.header) {
                    mega.ui.header.showTargetedDiscountButton(offers.map(({ dci }) => dci));
                }

                mBroadcaster.sendMessage('trk:event', 'discountPopup', 'shown');
            },
            onClose: () => {
                eventlog(501023);
                doCleanup();
            }
        });

        loadingDialog.hide();
    },

    sk: {
        startedLoading: [],

        initSk(root, maxDepth, reset, depth) {
            'use strict';
            maxDepth = maxDepth || 2;
            depth |= 0;
            if (!root) {
                console.warn('No root for sk-pro');
                return;
            }

            // Normalize input into an array of elements
            const roots = (typeof root.length === 'number' && root.item)
                ? Array.from(root)
                : Array.isArray(root)
                    ? root
                    : [root];

            // Apply skeleton setup to all
            for (const el of roots) {
                this.apply(el, maxDepth, reset, depth);
            }

            const loadingOrigins = new Set();

            return {
                unset: () => {
                    for (const el of roots) {
                        this.unset(el);
                    }
                },
                startLoad: (origin) => {
                    if (origin) {
                        loadingOrigins.add(origin);
                    }
                    for (const el of roots) {
                        this.startLoad(el);
                    }
                },
                endLoad: (origin) => {
                    if (typeof origin === 'string') {
                        loadingOrigins.delete(origin);
                    }
                    if (origin === true || loadingOrigins.size === 0) {
                        for (const el of roots) {
                            this.endLoad(el);
                        }
                    }
                },
                element: root,
            };
        },

        clickHandler(e) {
            'use strict';
            const root = e.currentTarget.closest('.sk-setup');
            if (root && root.classList.contains('sk-active') && !pro.propay.preSelect) {
                e.stopPropagation();
            }
        },

        apply(root, maxDepth, reset, depth) {
            'use strict';
            maxDepth = maxDepth || 2;
            depth |= 0;
            if (!root || depth > maxDepth) {
                return;
            }

            if (reset && depth === 0) {
                this.unset(root);
            }

            if (root.classList.contains('no-sk') || depth === 0) {
                if (depth === 0) {
                    root.classList.add('sk-setup');
                }
                for (const child of root.children) {
                    this.apply(child, maxDepth, reset, depth + 1);
                }
                return;
            }

            if (!root.classList.contains('sk-setup')) {
                root.classList.add('sk-pro');
                root.addEventListener('click', this.clickHandler, true);
            }
        },

        unset(root) {
            'use strict';
            if (!root) {
                return;
            }

            root.classList.remove('sk-pro', 'sk-setup');
            const all = root.querySelectorAll('.sk-pro');
            for (const el of all) {
                el.classList.remove('sk-pro');
                el.removeEventListener('click', this.clickHandler, true);
            }
        },

        startLoad(root) {
            'use strict';
            this.apply(root);
            if (root) {
                root.classList.add('sk-active');
                if (!this.startedLoading.includes(root) && !root.classList.contains('sk-stripe-loading')) {
                    this.startedLoading.push(root);
                }
            }
        },

        endLoad(root) {
            'use strict';
            if (!root) {
                return;
            }
            root.classList.remove('sk-active');

            const i = this.startedLoading.indexOf(root);
            if (i !== -1) {
                this.startedLoading.splice(i, 1);
            }
        },

        endLoadAll() {
            'use strict';
            for (let i = 0; i < this.startedLoading.length; i++) {
                this.startedLoading[i].classList.remove('sk-active');
            }
            this.startedLoading = [];
        }
    }
};

// mBroadcaster.once('login2', () => {
//     'use strict';
//     delay('ShowDiscountOffer', pro.propay.showDiscountOffer, 5000);
// });

// Lazy load, as locale.js has not yet run
lazy(pro.propay, 'warningStrings', () => {
    'use strict';
    return {
        [pro.ACCOUNT_LEVEL_FEATURE_VPN]: {
            is_attached_text: l.vpn_is_attached_text,
            added_text: l.vpn_added_text,
            added_title: l.vpn_added_title,
            on_trial_title: l.vpn_already_on_trial_title,
            to_disable_text: l.vpn_to_disable_text,
            auto_cancel_text: l.vpn_auto_cancel_on_purchase,
        },
        [pro.ACCOUNT_LEVEL_FEATURE_PWM]: {
            is_attached_text: l.pwm_is_attached_text,
            added_text: l.pwm_added_text,
            added_title: l.pwm_added_title,
            on_trial_title: l.pwm_already_on_trial_title,
            to_disable_text: l.pwm_to_disable_text,
            auto_cancel_text: l.pwm_auto_cancel_on_purchase,
        },
        balance: l.balance_only_one_off,
        discountMonthly: l.only_available_monthly,
        minAmount: l.min_amount_restriction,
        voucher: l.voucher_only_one_off,
        monthlyOnly: l.payment_monthly_only,
        yearlyOnly: l.payment_yearly_only,
        oneOffGeneric: l.astropay_one_off,
    };
});

/** @property pro.propay.bfDurationWarning */
lazy(pro.propay, 'bfDurationWarning', () => {
    'use strict';
    // Order is priority: higher value (further right) wins in the cross-duration warning accumulator.
    return freeze(makeEnum(['ONE_OFF', 'YEARLY_ONLY', 'MONTHLY_ONLY', 'MIN_AMOUNT']));
});
