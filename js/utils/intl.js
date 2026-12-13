/** @property mega.intl */
lazy(mega, 'intl', function _() {
    'use strict';
    const ns = Object.create(null);

    /** @property mega.intl.number */
    lazy(ns, 'number', function() {
        return this.get('NumberFormat', {minimumFractionDigits: 2});
    });

    /** @property mega.intl.bitcoin */
    lazy(ns, 'bitcoin', function() {
        return this.get('NumberFormat', {minimumFractionDigits: 8});
    });

    /** @property mega.intl.collator */
    lazy(ns, 'collator', function() {
        return this.get('Collator');
    });

    /** @property mega.intl.decimal */
    lazy(ns, 'decimal', function() {
        return this.get('NumberFormat');
    });

    /** @property mega.intl.decimalSeparator */
    lazy(ns, 'decimalSeparator', function() {
        const value = tryCatch(() => this.number.formatToParts(1.1).find(obj => obj.type === 'decimal').value, false)();
        return value || '.';
    });

    /** @property mega.intl.locale */
    lazy(ns, 'locale', function() {
        const locale = window.locale || window.lang;
        const navLocales = Array.isArray(navigator.languages)
            && navigator.languages.filter(l => l !== locale && l.startsWith(locale))[0];

        // @todo Polyfill Intl.Locale() and return an instance of it instead?
        return navLocales && this.test(navLocales) || this.test(locale) || 'en';
    });

    /** @function mega.intl.get */
    ns.get = function(type, options) {
        let intl;

        tryCatch(() => {
            intl = new Intl[type](this.locale.replace('ar', 'en'), options);
        }, false)();

        return intl || new Intl[type]();
    };

    /** @function mega.intl.compare */
    ns.compare = function(a, b) {
        // compares two strings according to the sort order of the current locale.
        return this.collator.compare(a, b);
    };

    const foldMap = freeze({
        '\u00e6': 'ae', // ae ligature
        '\u00c6': 'AE', // AE ligature
        '\u00f8': 'o',  // o with stroke
        '\u00d8': 'O',  // O with stroke
        '\u00df': 'ss', // sharp s
        '\u00fe': 'p',  // thorn
        '\u0111': 'd',  // d with stroke
        '\u0110': 'D',  // D with stroke
        '\u0131': 'i',  // dotless i
        '\u0142': 'l',  // l with stroke
        '\u0153': 'oe', // oe ligature
        '\u0152': 'OE', // OE ligature
        '\u0259': 'e'   // schwa
    });
    const foldExp = RegExp(`[${Object.keys(foldMap).join('')}]`, 'g');
    const markExp = /[\u0300-\u036f]/g;

    /** @function mega.intl.fold */
    ns.fold = value => {
        const str = String(value || '');
        if (!str || !str.normalize) {
            return str;
        }
        return str.normalize('NFD').replace(markExp, '').replace(foldExp, ch => foldMap[ch]);
    };

    /** @function mega.intl.reset */
    ns.reset = function() {
        delete mega.intl;
        lazy(mega, 'intl', _);
    };

    /** @function mega.intl.test */
    ns.test = locale => tryCatch(() => Intl.NumberFormat.supportedLocalesOf(locale)[0], false)();
    // @todo ^ does this return the canonical even in browsers not supporting Intl.getCanonicalLocales() ?

    return ns;
});
