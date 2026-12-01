/**
 * Pro Flexi activation on the payment page: the account's usage, the price it sets, and the plan card.
 */
pro.propay.flexi = {
    usage: null,

    /**
     * Reads the account's usage for the plan on the page: storage, and for Pro Flexi the transfer as
     * the API measures it at activation.
     * @returns {Promise<Object|false>} The storage quota (`uq strg`), or false when logged out.
     */
    async loadUsage() {
        'use strict';

        if (!u_attr) {
            this.usage = null;
            return false;
        }

        const [storage, transfer] = await Promise.all([
            M.getStorageQuota(),
            pro.propay.planNum === pro.ACCOUNT_LEVEL_PRO_FLEXI && M.getTransferQuota().catch((ex) => {
                // Without it the activation is priced on storage alone, rather than blocking the page
                pro.log('flexi.loadUsage: Transfer quota failed, activation priced on storage', ex);
                return false;
            })
        ]);

        this.usage = {
            storage: storage.used,
            transfer: transfer ? (transfer.caxfer || 0) + (transfer.csxfer || 0) : 0,
        };
        return storage;
    },

    /**
     * The activation price for the plan on the page.
     * @returns {Object|false} See pro.calcFlexiActivation; false when the plan is not Pro Flexi, the
     *     user is logged out, or the account is not over the base.
     */
    getActivation() {
        'use strict';

        const {planObj} = pro.propay;
        const {usage} = this;
        return !!(usage && planObj && planObj.getActivationPricing) && planObj.getActivationPricing(usage);
    },

    /**
     * Shows what an over-base Pro Flexi activation costs on the plan card, over the live render.
     * @param {Object|false} activation The pro.calcFlexiActivation result, or false to keep the live card.
     * @returns {void}
     */
    render(activation) {
        'use strict';

        const {$planCard} = pro.propay.pageInfo;
        const $banner = $('.flexi-activation-banner', $planCard).toggleClass('hidden', !activation);
        const $breakdown = $('.flexi-activation-breakdown', $planCard).toggleClass('hidden', !activation);

        if (!activation) {
            return;
        }

        const usageText = {
            storage: l.flexi_act_usage_storage,
            transfer: l.flexi_act_usage_transfer,
            both: l.flexi_act_usage_both,
        };

        $('.message-text', $banner).text(
            usageText[activation.overage].replace('%1', bytesToSize(activation.usedBytes, 2, 4))
        );
        $('.duration-options-wrapper', $planCard).addClass('hidden');

        $('.plan-info .storage', $planCard).text(l[23789].replace('%1', bytesToSize(activation.quota.storage, 1, 4)));
        $('.plan-info .transfer', $planCard).text(l[23790].replace('%1', bytesToSize(activation.quota.transfer, 1, 4)));

        // No voucher balance check: checkGateway never offers the balance for Pro Flexi
        const {currency} = pro.propay.planObj;
        const isEuro = currency === 'EUR';
        const shown = isEuro ? activation.euro : activation.local;
        const money = (value) => `${formatCurrency(value, currency, 'narrowSymbol')} ${currency}`;

        $('.pre-tax-value', $planCard).text(money(shown.net));
        $('.tax-amount-value', $planCard).text(money(shown.tax));
        const total = formatCurrency(shown.gross, currency, 'narrowSymbol');
        const suffix = `<span class="local">${isEuro ? '' : '*'}</span><span class="currency"> ${currency}</span>`;
        $('.pricing-element .price', $planCard).safeHTML(total + suffix);

        $('.base .label', $breakdown).text(l.flexi_act_base.replace('%1', bytesToSize(activation.baseBytes, 1, 4)));
        $('.base .value', $breakdown).text(money(shown.base));
        $('.extra .label', $breakdown).text(l.flexi_act_extra.replace('%1', bytesToSize(activation.extraBytes, 1, 4)));
        $('.extra .value', $breakdown).text(money(shown.extra));
    },
};
