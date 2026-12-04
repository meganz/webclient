/* ***************** BEGIN MEGA LIMITED CODE REVIEW LICENCE *****************
 *
 * Copyright (c) 2026 by Mega Limited, Auckland, New Zealand
 * All rights reserved.
 *
 * This licence grants you the rights, and only the rights, set out below,
 * to access and review Mega's code. If you take advantage of these rights,
 * you accept this licence. If you do not accept the licence,
 * do not access the code.
 *
 * Words used in the Mega Limited Terms of Service [https://mega.nz/terms]
 * have the same meaning in this licence. Where there is any inconsistency
 * between this licence and those Terms of Service, these terms prevail.
 *
 * 1. This licence does not grant you any rights to use Mega's name, logo,
 *    or trademarks and you must not in any way indicate you are authorised
 *    to speak on behalf of Mega.
 *
 * 2. If you issue proceedings in any jurisdiction against Mega because you
 *    consider Mega has infringed copyright or any patent right in respect
 *    of the code (including any joinder or counterclaim), your licence to
 *    the code is automatically terminated.
 *
 * 3. THE CODE IS MADE AVAILABLE "AS-IS" AND WITHOUT ANY EXPRESS OF IMPLIED
 *    GUARANTEES AS TO FITNESS, MERCHANTABILITY, NON-INFRINGEMENT OR OTHERWISE.
 *    IT IS NOT BEING PROVIDED IN TRADE BUT ON A VOLUNTARY BASIS ON OUR PART
 *    AND YOURS AND IS NOT MADE AVAILABLE FOR CONSUMER USE OR ANY OTHER USE
 *    OUTSIDE THE TERMS OF THIS LICENCE. ANYONE ACCESSING THE CODE SHOULD HAVE
 *    THE REQUISITE EXPERTISE TO SECURE THEIR OWN SYSTEM AND DEVICES AND TO
 *    ACCESS AND USE THE CODE FOR REVIEW PURPOSES. YOU BEAR THE RISK OF
 *    ACCESSING AND USING IT. IN PARTICULAR, MEGA BEARS NO LIABILITY FOR ANY
 *    INTERFERENCE WITH OR ADVERSE EFFECT ON YOUR SYSTEM OR DEVICES AS A
 *    RESULT OF YOUR ACCESSING AND USING THE CODE.
 *
 * Read the full and most up-to-date version at:
 *    https://github.com/meganz/webclient/blob/master/LICENCE.md
 *
 * ***************** END MEGA LIMITED CODE REVIEW LICENCE ***************** */

/**
 * @file ZIP archive browser - present .zip files in MEGA as read-only folder views.
 *
 * Reads the central directory of a .zip stored in MEGA without downloading the
 * whole file: fetches the last ~64KB to locate the End-of-Central-Directory
 * (EOCD) record, then a second range fetch for the central directory itself.
 * Supports ZIP64. Decryption of the encrypted MEGA file bytes is done locally
 * via the WebCrypto SubtleCrypto AES-CTR primitive.
 * Supports .tar and .gz
 *
 * No fake nodes are added to M.d / M.c. Navigation uses HTML5 history state, so
 * the browser back / forward buttons step through in-archive paths and finally
 * close the view. The FM render pipeline is untouched; we mount an overlay
 * inside .fm-right-files-block while a zip is open and remove it on close.
 *
 * Public surface (mega.zipBrowser):
 *     openArchive(node)   Open a .zip/.tar/.gz node. Returns Promise<Boolean>.
 *     close()             Tear down the zip view and restore the FM.
 *     navigateTo(path)    Navigate to a sub-path inside the open archive.
 *     ownsState(state)    Whether a popped history entry belongs to the open archive.
 *
 * MEGA LIMITED - Internal development.
 */
// Lazy-instantiated via the standard MEGA pattern (mega.zipBrowser); the class is built
// only on first use.
lazy(mega, 'zipBrowser', () => {
    'use strict';

    // The max EOCD region is: 22 (fixed EOCD) + 65535 (max comment) = 65557.
    // ZIP64 locator (if present) is 20 bytes immediately preceding the EOCD.
    // Round up to 66000 to comfortably catch both with one read.
    const TAIL_BUFFER_SIZE = 66000;

    // Signatures (little-endian, the leading "PK\x05\x06" etc.).
    const SIG_EOCD     = 0x06054B50;
    const SIG_EOCD64   = 0x06064B50;
    const SIG_LOC64    = 0x07064B50;
    const SIG_CD_ENTRY = 0x02014B50;

    // Header IDs of extra fields we care about.
    const ZIP64_EXTRA_ID = 0x0001;

    // General-purpose bit flags (central-directory entry, offset +8).
    const GPFLAG_ENCRYPTED        = 0x0001;   // bit 0: entry data is encrypted
    const GPFLAG_STRONG_ENCRYPTED = 0x2000;   // bit 13: strong encryption (central dir may be encrypted)

    // Local file header: fixed portion size and signature.
    const LOCAL_HEADER_SIZE = 30;
    const SIG_LOCAL_HEADER  = 0x04034B50;

    // Compression methods we can extract.
    const METHOD_STORED  = 0;
    const METHOD_DEFLATE = 8;

    // Plaintext read chunk for streaming extraction (bytes).
    const DOWNLOAD_CHUNK = 4 * 1024 * 1024;

    // Max size we will buffer in memory when the File System Access API is not
    // available (no true streaming-to-disk). Above this we refuse and ask the
    // user to use a browser that supports streaming saves.
    const DOWNLOAD_BUFFER_CAP = 512 * 1024 * 1024;

    // sessionStorage key for passing a save-to-MEGA request from a file link to the FM
    const PENDING_SAVE_KEY = 'zipimp';

    // Marks a cancelled transfer, so its failure isn't reported as an error
    const CANCELLED = 'zip-transfer-cancelled';

    // Monotonic counter to make each synthetic TPW download transfer id unique.
    let downloadSeq = 0;

    // Single reusable UTF-8 decoder (TextDecoder instances are reusable; used in hot loops).
    const utf8Decoder = new TextDecoder('utf-8', {fatal: false});

    // Display glyphs built from char codes to keep this source file ASCII-only.
    const CRUMB_SEP = ` ${String.fromCharCode(0x203A)} `;   // ' > ', for plain-text paths only
    const CRUMB_ELLIPSIS = String.fromCharCode(0x2026);     // horizontal ellipsis
    const EMPTY_CELL = String.fromCharCode(0x2014);         // em-dash placeholder for empty cells

    // Styling lives in css/zipbrowser.css (registered in secureboot.js).

    /**
     * ZipBrowser - single-class implementation for the entire feature.
     */
    return new class ZipBrowser {

        constructor() {
            /**
             * The active session, or null if no zip is open.
             * @type {?{node: Object, format: String, dlData: Object,
             *         entries: Array, tree: Object, path: String,
             *         container: HTMLElement, pageChangeListener: Array}}
             */
            this.active = null;

            /**
             * Callbacks for dismissing context menus on standalone hosts
             * @type {?Object}
             */
            this.menuDismissal = null;

            /**
             * Last opened archive, so a Forward can bring back one a Back has closed
             * @type {?{node: Object, options: Object}}
             */
            this.lastSession = null;

            /**
             * popstate handler, outliving the session it was installed for
             * @type {?Function}
             */
            this.historyWatcher = null;
        }

        // ---------------------------------------------------------------------
        // Public API
        // ---------------------------------------------------------------------

        /**
         * Decide whether a node is an archive we can open, and which format.
         * @param {Object} node MEGA file node
         * @returns {('zip'|'tar'|'gz'|false)} the format, or false
         */
        canOpen(node) {
            // gz and DEFLATE-zip entries decompress with DecompressionStream, which is native
            // and NOT polyfilled - don't offer the feature where it isn't available.
            if (!self.DecompressionStream) {
                return false;
            }
            if (typeof node === 'string') {
                node = M.getNodeByHandle(node);
            }
            if (!node || node.t || !node.s || typeof node.name !== 'string') {
                return false;
            }
            const name = node.name.toLowerCase();
            if (name.endsWith('.zip')) {
                return 'zip';
            }
            if (name.endsWith('.tar')) {
                return 'tar';
            }
            // Plain gzip only - a .tar.gz/.tgz would need whole-file decompression
            // just to list, which we deliberately don't support.
            if (name.endsWith('.gz') && !name.endsWith('.tar.gz')) {
                return 'gz';
            }
            return false;
        }

        /**
         * Tells whether a popped history entry belongs to the open archive session.
         * @param {Object} state History entry state
         * @returns {Boolean} true when the entry is one of ours
         */
        ownsState(state) {
            const {zipBrowser} = Object(state);

            return !!zipBrowser && !!this.active && zipBrowser.handle === this.active.node.h;
        }

        /**
         * Open an archive file node (.zip/.tar/.gz) as a read-only folder view.
         * @param {Object} node MEGA file node (must have a decrypted key in node.k)
         * @param {Object} options Optional host and display settings
         * @returns {Promise<Boolean>} true on success, false on failure
         */
        async openArchive(node, options) {
            if (typeof node === 'string') {
                node = M.getNodeByHandle(node);
            }
            const format = this.canOpen(node);
            if (!format) {
                if (d) {
                    console.info('[zipBrowser] openArchive(): not a supported archive node', node);
                }
                return false;
            }
            const {deferred, headless} = options || {};

            // A deferred session reports when the archive is actually opened, and a headless
            // one is resuming a save rather than browsing
            if (!deferred && !headless) {
                eventlog(501257); // Archive opened in FM zip browser
            }
            if (this.active) {
                this.close(true);
            }

            // Kept for _restoreSession(), which reopens this same archive on a Forward
            if (!headless) {
                this.lastSession = {node, options: {...options}};
            }

            // Mount the overlay immediately so the user sees feedback while we fetch
            this._mount(node, format, options || false);

            // In deferred mode, show the archive as a single folder and load its contents only when opened
            if (deferred) {
                eventlog(501439); // Archive file link opened
                this._render();
                return true;
            }
            this._renderStatus(l.zip_reading_archive, true);

            // Promise chain (no try/catch): worker reads + renders (resolving to a
            // boolean), the catch surfaces a localized message.
            return this._loadArchive(node)
                .catch((ex) => {
                    if (d) {
                        console.warn('[zipBrowser] openArchive() failed:', ex);
                    }
                    this.errorOnOverquota(ex);

                    // Friendly errors carry a localized, user-ready message; any
                    // other (technical) failure shows a generic localized one -
                    // the raw detail is already in the console.warn above.
                    const msg = ex && ex.zipFriendly ? ex.message : l.zip_read_error;

                    if (this.active && this.active.headless) {
                        // Nothing is mounted to show the message in, and no session is worth
                        // keeping around for a read that failed.
                        mega.ui.toast.show(msg);
                        this.close();
                    }
                    else {
                        this._renderStatus(msg);
                    }
                    return false;
                });
        }

        /**
         * Fetch the key + entry list and render. Throws on failure (the caller's
         * .catch() surfaces it) - no try/catch here.
         */
        async _loadArchive(node) {
            const dlData = await this._getTicket(node);
            const ctx = {node, format: this.active.format, dlData};

            const {entries, tree} = await this._readArchive(ctx);

            this.active.dlData = dlData;
            this.active.entries = entries;
            this.active.tree = tree;
            this.active.path = '';
            return this._render();
        }

        /**
         * Close the zip view and let the FM resume.
         * @param {Boolean} silent Skip the host's onClose callback.
         */
        close(silent) {
            if (!this.active) {
                return;
            }
            if (this.active.onResize) {
                window.removeEventListener('resize', this.active.onResize);
            }
            if (this.active.onDocClick) {
                document.removeEventListener('click', this.active.onDocClick);
            }
            if (this.active.pageChangeListener) {
                for (const listener of this.active.pageChangeListener) {
                    mBroadcaster.removeListener(listener);
                }
            }
            this._destroyGridScroll();

            if (this.active.container && this.active.container.parentNode) {
                this.active.container.parentNode.removeChild(this.active.container);
            }
            if (this.active.host) {
                this.active.host.classList.remove('zip-browser-open');

                // Recalculate MegaList after restoring the previously hidden host views
                if (M.megaRender && M.megaRender.megaList) {
                    M.megaRender.megaList.resized();
                }
            }
            const {onClose, standalone} = this.active;
            this.active = null;

            if (standalone) {
                this._restoreHistoryPath();
            }

            if (onClose && !silent) {
                onClose();
            }
        }

        /**
         * Navigate to a sub-path inside the open archive.
         * @param {String} path Slash-separated path inside the zip ('' = root)
         * @param {Boolean} [silent] Skip the history entry, for a path restored from one
         * @returns {void}
         */
        navigateTo(path, silent) {
            path = path || '';

            // Clicking the crumb of the current folder changes nothing
            if (!this.active || path === this.active.path) {
                return;
            }
            this.active.path = path;

            // A path restored from history is already where it belongs
            if (!silent) {
                this._pushState();
            }
            this._render();
        }

        /**
         * Watches archive history states, including Forward after closing an archive
         * @returns {void}
         */
        _watchHistory() {
            if (this.historyWatcher) {
                return;
            }
            this.historyWatcher = (ev) => {
                const st = ev.state && ev.state.zipBrowser;

                if (!st) {
                    if (this.active) {
                        this.close();
                    }
                    return;
                }
                if (!this.active) {
                    this._restoreSession(st);
                    return;
                }
                if (st.handle !== this.active.node.h) {
                    return;
                }

                // Reload the archive contents if they haven't been loaded yet
                if (this.active.deferred && !this.active.tree) {
                    this._openDeferred(true)
                        .then((ok) => ok && st.path && this.navigateTo(st.path, true))
                        .catch(dump);
                    return;
                }
                this.navigateTo(st.path, true);
            };

            window.addEventListener('popstate', this.historyWatcher);
        }

        /**
         * Reopen the archive at the path stored in the history without adding another entry
         * @param {Object} st The state's zipBrowser entry
         * @returns {void}
         */
        _restoreSession(st) {
            const last = this.lastSession;

            if (!last || last.node.h !== st.handle) {
                return;
            }

            // Restore the existing history entry without adding another one
            this.openArchive(last.node, {...last.options, restore: true, deferred: false})
                .then((ok) => ok && st.path && this.navigateTo(st.path, true))
                .catch(dump);
        }

        /**
         * Adds the current archive path to browser history
         * @returns {void}
         */
        _pushState() {
            const {node, path, standalone, historyPath} = this.active;
            const state = {zipBrowser: {handle: node.h, path}};

            if (!standalone) {
                pushHistoryState(historyPath, state);
                return;
            }

            // Keep the file link's URL, and name the page loadSubPage() is already on: a
            // Back then lands in its tpage === page early return instead of reloading
            // _restoreHistoryPath() puts the real path back before we leave the page
            tryCatch(() => {
                history.pushState({...state, subpage: page}, '', location.href);
            })();
        }

        /**
         * Restores the file link path in the current history entry.
         * Archive navigation uses 'download' to trigger loadSubPage()'s early return,
         * but that path is not routable when navigating back from another page
         * @returns {void}
         */
        _restoreHistoryPath() {
            tryCatch(() => {
                const {subpage} = Object(history.state);

                if (subpage === page) {
                    history.replaceState({subpage: getCleanSitePath()}, '', location.href);
                }
            })();
        }

        /**
         * Close the viewer and return to the FM folder that holds the .zip.
         * The FM underneath is already at that folder (we only overlaid it), so
         * a plain close() reveals it - no history unwinding needed.
         */
        _closeToParent() {
            this.close();
        }

        // ---------------------------------------------------------------------
        // Archive reading
        // ---------------------------------------------------------------------

        /**
         * Read the archive's entry list, dispatching by detected format.
         * @returns {Promise<{entries: Array, tree: Object}>}
         */
        _readArchive(ctx) {
            switch (this.active.format) {
                case 'tar':
                    return this._readTarArchive(ctx);
                case 'gz':
                    return this._readGzArchive(ctx);
                default:
                    return this._readZipArchive(ctx);
            }
        }

        async _readZipArchive(ctx) {
            const fileSize = ctx.node.s;
            const tailLen = Math.min(TAIL_BUFFER_SIZE, fileSize);
            const tailOffset = fileSize - tailLen;
            const tailBytes = await this._fetchRange(ctx, tailOffset, tailLen);

            const eocdOffInBuf = this._findEOCD(tailBytes);
            if (eocdOffInBuf < 0) {
                throw new Error('Not a valid ZIP archive (EOCD not found).');
            }

            const eocd = this._parseEOCD(tailBytes, eocdOffInBuf);
            let cdInfo = eocd;
            if (eocd.isZip64) {
                cdInfo = await this._readZip64Eocd(ctx, tailBytes, eocdOffInBuf);
            }

            if (!cdInfo.cdSize) {
                // An empty archive has no central directory. Any entries or offset without a
                // directory size indicate a malformed archive
                if (cdInfo.totalEntries || cdInfo.cdOffset) {
                    throw new Error('Archive central directory is unreadable.');
                }
                return {entries: [], tree: this._buildTree([])};
            }

            const cdBytes = await this._fetchRange(ctx, cdInfo.cdOffset, cdInfo.cdSize);
            const entries = this._parseCentralDirectory(cdBytes);

            // If the EOCD claims entries but we parsed none, the central directory
            // is most likely encrypted (PKWARE strong encryption / "masked" mode)
            // or otherwise unreadable. Surface a clear, friendly message.
            if (!entries.length && cdInfo.totalEntries > 0) {
                const err = new Error(l.zip_dir_encrypted);
                err.zipFriendly = true;
                throw err;
            }
            if (entries.some((e) => e.isStrongEncrypted)) {
                const err = new Error(l.zip_strong_encryption);
                err.zipFriendly = true;
                throw err;
            }

            const tree = this._buildTree(entries);
            return {entries, tree};
        }

        // ---------------------------------------------------------------------
        // TAR reading
        // ---------------------------------------------------------------------

        /**
         * List a (uncompressed) TAR archive by walking its 512-byte headers from
         * the start. Handles ustar (name + prefix), PAX extended headers
         * (typeflag 'x' -> path/size/mtime), and GNU long names (typeflag 'L').
         * @returns {Promise<{entries: Array, tree: Object}>}
         */
        async _readTarArchive(ctx) {
            const BLOCK = 512;
            const total = ctx.node.s;
            const entries = [];

            // Pending overrides from a preceding PAX 'x' / GNU 'L' meta entry.
            const ov = {path: null, size: null, mtime: null, gnuName: null};

            let offset = 0;
            let zeroBlocks = 0;

            while (offset + BLOCK <= total) {
                const hdr = await this._fetchRange(ctx, offset, BLOCK);

                if (this._isZeroBlock(hdr)) {
                    // Two consecutive zero blocks mark the end of the archive.
                    if (++zeroBlocks >= 2) {
                        break;
                    }
                    offset += BLOCK;
                    continue;
                }
                zeroBlocks = 0;

                const typeflag = String.fromCharCode(hdr[156] || 0);
                const size = this._tarSize(hdr, ov.size);
                const dataBlocks = Math.ceil(size / BLOCK) * BLOCK;

                // Meta records (PAX x/g, GNU L) describe the NEXT entry: read their
                // payload into `ov` and skip to the following header.
                if (typeflag === 'x' || typeflag === 'g' || typeflag === 'L') {
                    await this._readTarMeta(ctx, typeflag, offset + BLOCK, size, ov);
                    offset += BLOCK + dataBlocks;
                    continue;
                }

                const entry = this._tarEntry(hdr, typeflag, size, offset + BLOCK, ov);
                if (entry) {
                    entries.push(entry);
                }

                // Clear one-shot overrides.
                ov.path = ov.size = ov.mtime = ov.gnuName = null;

                const next = offset + BLOCK + dataBlocks;
                if (next <= offset) {
                    // Defensive: never go backwards / stall on a malformed header.
                    break;
                }
                offset = next;
            }

            const tree = this._buildTree(entries);
            return {entries, tree};
        }

        /**
         * Read a PAX ('x'/'g') or GNU long-name ('L') meta record payload into `ov`,
         * overriding the next entry's name/size/mtime. ('g' is read but not applied.)
         */
        async _readTarMeta(ctx, typeflag, dataOffset, size, ov) {
            const buf = await this._fetchRange(ctx, dataOffset, size);
            if (typeflag === 'L') {
                ov.gnuName = this._cstr(buf, 0, buf.length);
                return;
            }
            if (typeflag === 'x') {
                const pax = this._parsePax(buf);
                if (pax.path !== undefined) {
                    ov.path = pax.path;
                }
                if (pax.size !== undefined) {
                    ov.size = parseInt(pax.size, 10);
                }
                if (pax.mtime !== undefined) {
                    ov.mtime = Math.floor(parseFloat(pax.mtime));
                }
            }
        }

        /**
         * Build a normalized entry from a tar header (applying pending `ov` overrides),
         * or null for records we skip (hardlink '1' / symlink '2' / nameless).
         * Name precedence: PAX path > GNU long name > ustar prefix+name.
         */
        _tarEntry(hdr, typeflag, size, dataOffset, ov) {
            const rawName = this._cstr(hdr, 0, 100);
            const prefix = this._cstr(hdr, 345, 155);
            const mtime = ov.mtime === null ? this._tarOctal(hdr, 136, 12) : ov.mtime;

            let name = ov.path || ov.gnuName || (prefix ? `${prefix}/${rawName}` : rawName);
            name = name.replace(/\/+$/, '');

            if (!name || typeflag === '1' || typeflag === '2') {
                return null;
            }
            const isDir = typeflag === '5' || (ov.path === null && ov.gnuName === null && rawName.endsWith('/'));
            const isFile = typeflag === '0' || typeflag === '\0' || typeflag === '';

            return {
                name,
                isDir,
                isFile: isFile && !isDir,
                size: isDir ? 0 : size,
                mtime,
                dataOffset,
                isEncrypted: false,
                isStrongEncrypted: false
            };
        }

        _isZeroBlock(buf) {
            for (let i = 0; i < buf.length; i++) {
                if (buf[i] !== 0) {
                    return false;
                }
            }
            return true;
        }

        /** Read a NUL-terminated string from a byte range (UTF-8, tolerant). */
        _cstr(buf, start, len) {
            let end = start;
            const limit = Math.min(start + len, buf.length);
            while (end < limit && buf[end] !== 0) {
                end++;
            }
            return utf8Decoder.decode(buf.subarray(start, end));
        }

        /** Parse a tar octal numeric field. */
        _tarOctal(buf, start, len) {
            const s = this._cstr(buf, start, len).trim();
            const n = parseInt(s, 8);
            return Number.isFinite(n) ? n : 0;
        }

        /** Tar size field: PAX override, else base-256 (GNU) or octal. */
        _tarSize(buf, paxSize) {
            if (paxSize !== null && Number.isFinite(paxSize) && paxSize >= 0) {
                return paxSize;
            }
            // GNU base-256 encoding: high bit of the first byte is set.
            if (buf[124] & 0x80) {
                let n = buf[124] & 0x7f;
                for (let i = 125; i < 136; i++) {
                    n = n * 256 + buf[i];
                }
                return n;
            }
            return Math.max(0, this._tarOctal(buf, 124, 12));
        }

        /**
         * Parse PAX extended-header records ("<len> <key>=<value>\n").
         * @returns {Object} map of key -> value (strings)
         */
        _parsePax(buf) {
            const text = utf8Decoder.decode(buf);
            const out = Object.create(null);
            let i = 0;
            while (i < text.length) {
                const sp = text.indexOf(' ', i);
                if (sp < 0) {
                    break;
                }
                const recLen = parseInt(text.slice(i, sp), 10);
                if (!Number.isFinite(recLen) || recLen <= 0 || i + recLen > text.length) {
                    break;
                }
                const record = text.slice(sp + 1, i + recLen - 1); // drop trailing \n
                const eq = record.indexOf('=');
                if (eq > 0) {
                    out[record.slice(0, eq)] = record.slice(eq + 1);
                }
                i += recLen;
            }
            return out;
        }

        // ---------------------------------------------------------------------
        // GZIP reading (single compressed file)
        // ---------------------------------------------------------------------

        /**
         * A .gz holds a single compressed member - present it as one entry.
         * @returns {Promise<{entries: Array, tree: Object}>}
         */
        async _readGzArchive(ctx) {
            const node = ctx.node;
            // Strip the trailing .gz for the inner file name.
            const name = node.name.replace(/\.gz$/i, '') || node.name;

            // The gzip ISIZE trailer (last 4 bytes, little-endian) is the
            // uncompressed size mod 2^32 - display-only.
            let size = 0;
            if (node.s >= 4) {
                const tail = await this._fetchRange(ctx, node.s - 4, 4);
                const dv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
                size = dv.getUint32(0, true);
            }

            const entries = [{
                name,
                isDir: false,
                isFile: true,
                size,
                mtime: node.ts || 0,
                isGz: true,
                isEncrypted: false,
                isStrongEncrypted: false
            }];
            return {entries, tree: this._buildTree(entries)};
        }

        _findEOCD(buf) {
            const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
            // EOCD is at least 22 bytes; comment is up to 65535. Walk backwards.
            const start = buf.length - 22;
            const minOffset = Math.max(0, buf.length - 22 - 65535);
            for (let i = start; i >= minOffset; i--) {
                if (dv.getUint32(i, true) === SIG_EOCD) {
                    return i;
                }
            }
            return -1;
        }

        _parseEOCD(buf, off) {
            const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
            // Layout of EOCD:
            //   0  sig (4)
            //   4  disk# (2)
            //   6  disk# of cd start (2)
            //   8  entries on this disk (2)
            //  10  total entries (2)
            //  12  cd size (4)
            //  16  cd offset (4)
            //  20  comment length (2)
            const totalEntries = dv.getUint16(off + 10, true);
            const cdSize = dv.getUint32(off + 12, true);
            const cdOffset = dv.getUint32(off + 16, true);

            const isZip64 = (totalEntries === 0xFFFF) ||
                            (cdSize === 0xFFFFFFFF) ||
                            (cdOffset === 0xFFFFFFFF);
            return {totalEntries, cdSize, cdOffset, isZip64};
        }

        async _readZip64Eocd(ctx, tailBytes, eocdOffInBuf) {
            // ZIP64 EOCD locator (20 bytes) sits immediately before the regular EOCD.
            const locOffInBuf = eocdOffInBuf - 20;
            if (locOffInBuf < 0) {
                throw new Error('ZIP64 archive but locator not in tail buffer.');
            }
            const dv = new DataView(tailBytes.buffer, tailBytes.byteOffset, tailBytes.byteLength);
            if (dv.getUint32(locOffInBuf, true) !== SIG_LOC64) {
                throw new Error('ZIP64 EOCD locator signature missing.');
            }
            // Locator layout:
            //   0  sig (4)
            //   4  disk# of zip64 eocd start (4)
            //   8  zip64 eocd offset (8)
            //  16  total disks (4)
            const eocd64Low = dv.getUint32(locOffInBuf + 8, true);
            const eocd64High = dv.getUint32(locOffInBuf + 12, true);
            const eocd64Off = eocd64High * 0x100000000 + eocd64Low;

            // Read the fixed portion (56 bytes) of the ZIP64 EOCD record.
            const eocd64Bytes = await this._fetchRange(ctx, eocd64Off, 56);
            const e64 = new DataView(eocd64Bytes.buffer, eocd64Bytes.byteOffset, eocd64Bytes.byteLength);
            if (e64.getUint32(0, true) !== SIG_EOCD64) {
                throw new Error('ZIP64 EOCD record signature missing.');
            }
            // ZIP64 EOCD layout (selected):
            //   0  sig (4)
            //   4  size of zip64 eocd (8)
            //  12  version made by (2)
            //  14  version needed (2)
            //  16  this disk (4)
            //  20  cd start disk (4)
            //  24  entries on this disk (8)
            //  32  total entries (8)
            //  40  cd size (8)
            //  48  cd offset (8)
            const totalEntries = e64.getUint32(36, true) * 0x100000000 + e64.getUint32(32, true);
            const cdSize = e64.getUint32(44, true) * 0x100000000 + e64.getUint32(40, true);
            const cdOffset = e64.getUint32(52, true) * 0x100000000 + e64.getUint32(48, true);
            return {totalEntries, cdSize, cdOffset, isZip64: true};
        }

        _parseCentralDirectory(buf) {
            const entries = [];
            const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
            let off = 0;
            while (off + 46 <= buf.byteLength) {
                if (dv.getUint32(off, true) !== SIG_CD_ENTRY) {
                    break;
                }
                const entry = this._parseEntry(buf, dv, off);
                entries.push(entry);
                off = entry._nextOffset;
            }
            return entries;
        }

        _parseEntry(buf, dv, off) {
            // Central directory file header layout:
            //   0  sig (4)
            //   4  version made by (2)
            //   6  version needed (2)
            //   8  general purpose bit flag (2)
            //  10  compression method (2)
            //  12  last mod time (2, DOS)
            //  14  last mod date (2, DOS)
            //  16  crc-32 (4)
            //  20  compressed size (4)
            //  24  uncompressed size (4)
            //  28  file name length (2)
            //  30  extra field length (2)
            //  32  file comment length (2)
            //  34  disk number start (2)
            //  36  internal file attributes (2)
            //  38  external file attributes (4)
            //  42  local header offset (4)
            //  46  file name (variable)
            //   ... extra field (variable)
            //   ... file comment (variable)
            const gpFlag = dv.getUint16(off + 8, true);
            const compressionMethod = dv.getUint16(off + 10, true);
            const dosTime = dv.getUint16(off + 12, true);
            const dosDate = dv.getUint16(off + 14, true);
            const crc32 = dv.getUint32(off + 16, true);
            let compSize = dv.getUint32(off + 20, true);
            let uncompSize = dv.getUint32(off + 24, true);
            const nameLen = dv.getUint16(off + 28, true);
            const extraLen = dv.getUint16(off + 30, true);
            const commentLen = dv.getUint16(off + 32, true);
            const externalAttrs = dv.getUint32(off + 38, true);
            let localHeaderOffset = dv.getUint32(off + 42, true);

            const nameBytes = buf.subarray(off + 46, off + 46 + nameLen);
            // GP bit 11 indicates UTF-8; in practice we decode UTF-8 either way
            // (with fatal:false to tolerate legacy CP437 names that happen to
            // contain bytes >= 0x80).
            const name = utf8Decoder.decode(nameBytes);
            const isEncrypted = (gpFlag & GPFLAG_ENCRYPTED) !== 0;
            const isStrongEncrypted = (gpFlag & GPFLAG_STRONG_ENCRYPTED) !== 0;

            // ZIP64 extra field - only present if any of the four sentinel fields
            // (uncompSize, compSize, localHeaderOffset, diskStart) is set.
            if (compSize === 0xFFFFFFFF || uncompSize === 0xFFFFFFFF || localHeaderOffset === 0xFFFFFFFF) {
                const extraStart = off + 46 + nameLen;
                let ei = 0;
                while (ei + 4 <= extraLen) {
                    const headerId = dv.getUint16(extraStart + ei, true);
                    const dataSize = dv.getUint16(extraStart + ei + 2, true);
                    if (headerId === ZIP64_EXTRA_ID) {
                        let ej = extraStart + ei + 4;
                        // Fields appear in this fixed order, each only present if the
                        // corresponding 32-bit field was the sentinel.
                        if (uncompSize === 0xFFFFFFFF) {
                            uncompSize = dv.getUint32(ej, true) +
                                         dv.getUint32(ej + 4, true) * 0x100000000;
                            ej += 8;
                        }
                        if (compSize === 0xFFFFFFFF) {
                            compSize = dv.getUint32(ej, true) +
                                       dv.getUint32(ej + 4, true) * 0x100000000;
                            ej += 8;
                        }
                        if (localHeaderOffset === 0xFFFFFFFF) {
                            localHeaderOffset = dv.getUint32(ej, true) +
                                                dv.getUint32(ej + 4, true) * 0x100000000;
                            ej += 8;
                        }
                        break;
                    }
                    ei += 4 + dataSize;
                }
            }

            // Directory if name ends with '/', or MS-DOS dir attribute is set on
            // the external attrs with zero content.
            const isDir = name.endsWith('/') ||
                          ((externalAttrs & 0x10) !== 0 && uncompSize === 0);

            return {
                name: name.endsWith('/') ? name.slice(0, -1) : name,
                rawName: name,
                isDir,
                isEncrypted,
                isStrongEncrypted,
                compressionMethod,
                compressedSize: compSize,
                uncompressedSize: uncompSize,
                crc32,
                mtime: this._dosToUnix(dosDate, dosTime),
                localHeaderOffset,
                _nextOffset: off + 46 + nameLen + extraLen + commentLen
            };
        }

        _dosToUnix(dosDate, dosTime) {
            if (dosDate === 0 && dosTime === 0) {
                return 0;
            }
            const year   = ((dosDate >> 9) & 0x7F) + 1980;
            const month  = ((dosDate >> 5) & 0x0F);
            const day    = dosDate & 0x1F;
            const hour   = (dosTime >> 11) & 0x1F;
            const minute = (dosTime >> 5) & 0x3F;
            const second = (dosTime & 0x1F) * 2;

            // ZIP stores wall-clock time with no zone, so build it in the viewer's zone:
            // time2date() formats locally, and Date.UTC() here shifted every entry by the
            // viewer's offset
            return Math.floor(new Date(year, month - 1, day, hour, minute, second) / 1000);
        }

        _buildTree(entries) {
            const root = {dirs: Object.create(null), files: []};
            for (let i = 0; i < entries.length; i++) {
                const entry = entries[i];
                const parts = entry.name.split('/').filter(Boolean);
                if (!parts.length) {
                    continue;
                }
                let node = root;
                for (let p = 0; p < parts.length - 1; p++) {
                    const part = parts[p];
                    if (!node.dirs[part]) {
                        node.dirs[part] = {dirs: Object.create(null), files: []};
                    }
                    node = node.dirs[part];
                }
                const leaf = parts[parts.length - 1];
                if (entry.isDir) {
                    if (!node.dirs[leaf]) {
                        node.dirs[leaf] = {dirs: Object.create(null), files: []};
                    }
                }
                else {
                    // Carry every format-specific field through to the leaf, and
                    // normalise a `size` (zip exposes uncompressedSize; tar/gz size).
                    node.files.push({
                        ...entry,
                        name: leaf,
                        size: entry.size === undefined ? entry.uncompressedSize : entry.size
                    });
                }
            }
            return root;
        }

        _treeAt(path) {
            const parts = (path || '').split('/').filter(Boolean);
            let node = this.active.tree;
            for (let i = 0; i < parts.length; i++) {
                node = node && node.dirs[parts[i]];
                if (!node) {
                    return null;
                }
            }
            return node;
        }

        // ---------------------------------------------------------------------
        // Byte-range fetch + decryption
        // ---------------------------------------------------------------------

        /**
         * Resolve a reusable download ticket for a node via M.gfsfetch. The resolved object
         * carries the storage URL(s), size and key, so it can be passed back to M.gfsfetch for
         * many ranged reads without re-requesting a ticket each time. RAID, the folder-link API
         * channel and decryption are all handled by gfsfetch.
         * @param {Object} node MEGA file node
         * @returns {Promise<Object>} the gfsfetch ticket data
         */
        _getTicket(node) {
            // File-link nodes are not in M.d, so use the public link instead of the node handle
            return M.gfsfetch.getTicketData(this.active && this.active.ticket || node.h);
        }

        /**
         * Read a decrypted byte range of the archive's encrypted file, via M.gfsfetch
         * (handles 16-byte alignment, RAID reconstruction, folder links and decryption).
         * @param {Object} ctx active context (ctx.dlData is the gfsfetch ticket)
         * @param {Number} offset Byte offset within the plaintext file
         * @param {Number} length Number of plaintext bytes wanted
         * @returns {Promise<Uint8Array>}
         */
        _fetchRange(ctx, offset, length) {
            if (length <= 0) {
                return Promise.resolve(new Uint8Array(0));
            }
            return M.gfsfetch(ctx.dlData, offset, offset + length);
        }

        /**
         * Show the out of bandwidth error if ex is of that type.
         * @param {*} ex Exception/error code
         * @returns {void} void
         */
        errorOnOverquota(ex) {
            if (ex !== EOVERQUOTA && !(ex && ex.target && ex.target.status === 509)) {
                return;
            }
            dlmanager.setUserFlags();
            dlmanager.showOverQuotaDialog();
        }

        // ---------------------------------------------------------------------
        // Single-file extraction / download
        // ---------------------------------------------------------------------

        /**
         * Download (extract) one file entry from the open archive. Streams to
         * disk via the File System Access API where available; otherwise buffers
         * in memory (capped) and saves via M.saveAs.
         * @param {Object} file A file entry from the archive tree.
         * @returns {Promise<void>}
         */
        async _downloadEntry(file) {
            if (!this.active || !file || file.isDir) {
                return;
            }
            if (file.isEncrypted || file.isStrongEncrypted) {
                mega.ui.toast.show(l.zip_download_encrypted_unsupported);
                return;
            }
            if (!this._isExtractable(file)) {
                mega.ui.toast.show(l.zip_download_unsupported_method);
                return;
            }

            const name = this._safeName(file.name);
            const total = file.size;
            const hasFsApi = typeof self.showSaveFilePicker === 'function';

            if (!hasFsApi && total > DOWNLOAD_BUFFER_CAP) {
                mega.ui.toast.show(l.zip_download_too_large);
                return;
            }

            // Open the save picker FIRST, while we still hold transient user
            // activation (before any network await). null = user cancelled.
            const writable = hasFsApi ? await this._pickSaveTarget(name) : false;
            if (writable === null) {
                return;
            }

            const node = this.active.node;
            const ctx = {node, format: this.active.format};

            // Report early, before the slow ticket request and extraction
            const tracker = this._beginTransfer(node, name, total);

            return this._pumpDownload(ctx, file, name, total, tracker, writable)
                .then(() => tracker.finish())
                .catch((ex) => {
                    if (writable) {
                        // pipeTo aborts the writable on source error; abort anyway
                        // for failures that happen before piping starts.
                        writable.abort().catch(nop);
                    }

                    // Cancelled by the user, not an error to report
                    if (ex && ex.message === CANCELLED) {
                        return;
                    }

                    if (d) {
                        console.warn('[zipBrowser] download failed:', ex);
                    }
                    this.errorOnOverquota(ex);
                    tracker.error(l.zip_download_error);
                });
        }

        /**
         * Show the save-file picker and return its writable, or null if the user
         * cancelled. Uses promise rejection handling (no try/catch); a non-cancel
         * error rejects so the caller's .catch() handles it.
         * @returns {Promise<FileSystemWritableFileStream|null>}
         */
        _pickSaveTarget(name) {
            return self.showSaveFilePicker({suggestedName: name})
                .then((handle) => handle.createWritable(), (ex) => {
                    if (ex && ex.name === 'AbortError') {
                        return null;
                    }
                    throw ex;
                });
        }

        /**
         * Fetch a fresh download ticket, build the entry stream + progress, and pump
         * it to the sink (disk writable or buffered M.saveAs). Throws on failure
         * (the caller's .catch() handles it) - no try/catch here.
         * @param {Object} ctx Active context
         * @param {Object} file Archive entry to extract
         * @param {String} name Filename to save as
         * @param {Number} total Entry size in bytes
         * @param {Object} tracker Transfer handle
         * @param {Object|Boolean} writable Disk sink, or false to buffer in memory
         * @returns {Promise<void>} Resolves once every byte has reached the sink
         */
        async _pumpDownload(ctx, file, name, total, tracker, writable) {
            // Re-request a fresh ticket (the one obtained at open() may have aged).
            ctx.dlData = await this._getTicket(ctx.node);

            let stream = await this._entryReadable(ctx, file);
            stream = this._progressStream(stream, total, tracker);

            if (writable) {
                await stream.pipeTo(writable);
            }
            else {
                await this._saveStreamBuffered(stream, name);
            }
        }

        /**
         * Starts reporting a transfer and returns the handle to drive it with.
         * Reports to the Transfer Progress Widget in the FM, and to the download
         * page's own widget on a file link, where the TPW has no DOM
         *
         * @param {Object} node Archive node
         * @param {String} name Entry filename
         * @param {Number} size Entry size in bytes
         * @returns {Object} Handle with update, finish, error and cancelled
         */
        _beginTransfer(node, name, size) {
            const tracker = {cancelled: false};

            if (this.active && this.active.standalone && mega.ui.dlPage) {
                const wg = mega.ui.dlPage.trackEntryDownload({
                    name,
                    onCancel: () => {
                        // _progressStream() fails the stream on the next chunk
                        tracker.cancelled = true;
                    }
                });

                return Object.assign(tracker, wg);
            }

            const tpw = this._tpwBegin(node, name, size);

            return Object.assign(tracker, {
                update: (perc, loaded, total) => {
                    if (mega.tpw) {
                        mega.tpw.updateDownloadUpload(
                            mega.tpw.DOWNLOAD, tpw.gid, perc, loaded, total, 0, 0, tpw.startTime
                        );
                    }
                },
                finish: () => {
                    if (tpw.rowAdded) {
                        mega.tpw.finishDownloadUpload(tpw.gid, tpw.entry, node.h);
                        this._tfsHead({f: tpw.gid});
                    }
                },
                error: (msg) => {
                    if (tpw.rowAdded && mega.tpw) {
                        mega.tpw.errorDownloadUpload(tpw.gid, msg);
                        this._tfsHead({e: tpw.gid});
                    }
                    else {
                        mega.ui.toast.show(msg);
                    }
                }
            });
        }

        /**
         * Create a synthetic Transfer Progress Widget row immediately, shown as
         * "Initialising...", so the user gets instant feedback before the slow
         * fetch/extract work begins. Returns the ids needed to drive/finish it.
         *
         * GID shape: dl_zipbrowser<seq>_<zipNodeHandle>:
         *  - the 'dl_zipbrowser' prefix (>11 chars) can't collide with a real
         *    download GID (dl_ + 8-char handle), so CSS targets our rows
         *    (css/zipbrowser.css hides their pause/cancel actions);
         *  - the trailing segment is the real zip node handle, so the TPW's
         *    completed-row hover handler (M.getNodeRoot(id.split('_').pop()))
         *    resolves instead of throwing on a synthetic id.
         *
         * @returns {{gid:String, entry:Object, startTime:Number, rowAdded:Boolean}}
         */
        _tpwBegin(node, name, size) {
            const uid = `zipbrowser${++downloadSeq}_${node.h}`;
            const gid = `dl_${uid}`;
            const entry = {dl_id: uid, id: uid, n: name, size};
            const startTime = Date.now();
            let rowAdded = false;

            if (mega.tpw) {
                mega.tpw.showWidget();
                mega.tpw.addDownloadUpload(mega.tpw.DOWNLOAD, entry);
                rowAdded = mega.tpw.domReady;
                if (rowAdded) {
                    // Register in the header stats (also lazily initialises
                    // tfsheadupdate.stats, which the tab handlers destructure).
                    this._tfsHead({a: gid});
                    // Label it "Initialising..." until the first progress chunk.
                    mega.tpw.updateDOMRow(gid, {statusText: l[17794]});
                    mega.tpw.showWidget();
                }
            }
            return {gid, entry, startTime, rowAdded};
        }

        /**
         * Mirror the header-stats bookkeeping a real transfer performs, so the
         * Transfer Progress Widget's tab handlers (which destructure
         * tfsheadupdate.stats) work and the Active/Completed/Error counts stay
         * accurate for our synthetic transfers. No-op if the helper is absent.
         * @param {Object} update Single-key op, e.g. {a|f|e: gid}
         */
        _tfsHead(update) {
            if (typeof tfsheadupdate === 'function') {
                tryCatch(() => tfsheadupdate(update))();
            }
        }

        /**
         * Wraps a stream so each chunk advances the transfer's progress, throttled,
         * with a final 100% update on flush. Cancelling happens here too,
         * a pipe cannot be stopped mid-chunk
         *
         * @param {ReadableStream} stream Entry plaintext stream
         * @param {Number} total Entry size in bytes
         * @param {Object} tracker Transfer handle
         * @returns {ReadableStream} The same bytes, reported as they pass
         */
        _progressStream(stream, total, tracker) {
            let counted = 0;
            let lastTick = 0;
            const push = (final) => {
                const now = Date.now();
                if (!final && now - lastTick < 150) {
                    return;
                }
                lastTick = now;
                const perc = total ? Math.min(100, Math.round(counted / total * 100)) : 100;
                tracker.update(perc, counted, total);
            };
            // eslint-disable-next-line compat/compat -- Streams API; web-streams-polyfill is bundled.
            return stream.pipeThrough(new TransformStream({
                transform: (chunk, controller) => {
                    if (tracker.cancelled) {
                        // Fails the pipe, which aborts the sink
                        controller.error(new Error(CANCELLED));
                        return;
                    }
                    counted += chunk.byteLength;
                    push(false);
                    controller.enqueue(chunk);
                },
                flush: () => push(true)
            }));
        }

        /**
         * Resolve the byte offset of an entry's file data by reading its LOCAL
         * file header. The central-directory offset points at the local header,
         * whose name/extra lengths may differ from the central record.
         */
        async _entryDataOffset(ctx, file) {
            const hdr = await this._fetchRange(ctx, file.localHeaderOffset, LOCAL_HEADER_SIZE);
            const dv = new DataView(hdr.buffer, hdr.byteOffset, hdr.byteLength);
            if (dv.getUint32(0, true) !== SIG_LOCAL_HEADER) {
                throw new Error('Local file header signature missing.');
            }
            const nameLen = dv.getUint16(26, true);
            const extraLen = dv.getUint16(28, true);
            return file.localHeaderOffset + LOCAL_HEADER_SIZE + nameLen + extraLen;
        }

        /**
         * A pull-based ReadableStream of `byteLength` raw bytes starting at
         * `dataOffset`, fetched + AES-decrypted in chunks. Backpressure from the
         * sink keeps memory flat for arbitrarily large entries.
         */
        _entryStream(ctx, dataOffset, byteLength) {
            const total = byteLength;
            let produced = 0;
            return new ReadableStream({
                pull: async(controller) => {
                    if (produced >= total) {
                        controller.close();
                        return;
                    }
                    const want = Math.min(DOWNLOAD_CHUNK, total - produced);
                    const chunk = await this._fetchRange(ctx, dataOffset + produced, want);
                    if (!chunk.byteLength) {
                        // Guard against a stuck stream on a short/zero read.
                        controller.close();
                        return;
                    }
                    produced += chunk.byteLength;
                    controller.enqueue(chunk);
                    if (produced >= total) {
                        controller.close();
                    }
                }
            });
        }

        /**
         * Whether an entry can be extracted (download/copy) in the current format.
         * @param {Object} file entry from the tree
         * @returns {Boolean}
         */
        _isExtractable(file) {
            switch (this.active.format) {
                case 'gz':
                    return true;
                case 'tar':
                    return !!file.isFile;
                default:
                    // zip: STORED or DEFLATE only.
                    return file.compressionMethod === METHOD_STORED
                        || file.compressionMethod === METHOD_DEFLATE;
            }
        }

        /**
         * Build a plaintext ReadableStream of an entry's contents, per format.
         * @returns {Promise<ReadableStream>}
         */
        async _entryReadable(ctx, file) {
            if (ctx.format === 'gz') {
                // Single gzip member - decompress the whole file stream.
                const gz = this._entryStream(ctx, 0, ctx.node.s);
                // eslint-disable-next-line compat/compat -- Compression Streams API (native; not
                // polyfilled). canOpen() gates the feature on self.DecompressionStream.
                return gz.pipeThrough(new DecompressionStream('gzip'));
            }
            if (ctx.format === 'tar') {
                // Stored (uncompressed) - raw bytes at the entry's data offset.
                return this._entryStream(ctx, file.dataOffset, file.size);
            }
            // zip
            const dataOffset = await this._entryDataOffset(ctx, file);
            const stream = this._entryStream(ctx, dataOffset, file.compressedSize);
            if (file.compressionMethod !== METHOD_DEFLATE) {
                return stream;
            }
            // eslint-disable-next-line compat/compat -- Streams API; web-streams-polyfill is bundled.
            return stream.pipeThrough(new DecompressionStream('deflate-raw'));
        }

        /**
         * Buffer the stream fully into a single Uint8Array (capped). Shared by
         * the buffered download fallback and the copy-to-cloud flow.
         */
        async _collectStream(stream) {
            const reader = stream.getReader();
            const chunks = [];
            let total = 0;
            for (;;) {
                const {done, value} = await reader.read();
                if (done) {
                    break;
                }
                total += value.byteLength;
                if (total > DOWNLOAD_BUFFER_CAP) {
                    reader.cancel().catch(nop);
                    throw new Error('Decompressed size exceeds the in-memory cap.');
                }
                chunks.push(value);
            }
            const out = new Uint8Array(total);
            let off = 0;
            for (let i = 0; i < chunks.length; i++) {
                out.set(chunks[i], off);
                off += chunks[i].byteLength;
            }
            return out;
        }

        /**
         * Buffer the stream in memory (capped) then save via M.saveAs. Used when
         * the File System Access API is unavailable.
         */
        async _saveStreamBuffered(stream, name) {
            M.saveAs(await this._collectStream(stream), name);
        }

        /**
         * Saves an archive entry to the user's cloud.
         * Copies it directly in the FM. On a file link, stores the request and resumes
         * in the FM after sign-in, if needed
         *
         * @param {Object} file Archive entry to save
         * @returns {Promise<void>} Resolves when the copy or hand-over is complete
         */
        async _saveEntryToMega(file) {
            if (!this.active) {
                return;
            }
            if (!this.active.standalone) {
                // _copyEntry() runs the same checks itself; don't toast them twice
                return this._copyEntry(file);
            }
            if (!this._canCopyEntry(file)) {
                return;
            }

            const {node, path, ticket} = this.active;

            if (!ticket || typeof requireAccountToSave !== 'function') {
                // The FM needs the public link to reopen the archive
                if (d) {
                    console.warn('[zipBrowser] save to MEGA needs a public link to resume with.');
                }
                mega.ui.toast.show(l.zip_copy_error);
                return;
            }

            tryCatch(() => {
                sessionStorage[PENDING_SAVE_KEY] = JSON.stringify({
                    link: ticket,
                    name: node.name,
                    size: node.s,
                    path: path || '',
                    entry: file.name
                });
            })();

            // Same prompt start_import() shows for a whole file link
            return requireAccountToSave()
                .then(() => loadSubPage('fm'))
                .catch(() => {
                    // Backed out - don't leave the hand-over behind to fire on some
                    // unrelated later visit to the FM
                    delete sessionStorage[PENDING_SAVE_KEY];
                });
        }

        /**
         * Starts saving an archive entry to MEGA and handles errors
         * @param {Object} file A file entry from the archive tree.
         * @returns {void}
         */
        _triggerSave(file) {
            this._saveEntryToMega(file).catch((ex) => {
                if (d) {
                    console.warn('[zipBrowser] save to MEGA failed:', ex);
                }
                mega.ui.toast.show(l.zip_copy_error);
            });
            eventlog(501441); // Save to MEGA from a file link
        }

        /**
         * Resumes a pending save-to-MEGA from a file link by reopening the archive
         * and copying the requested entry. Does nothing if no request is pending.
         * @returns {Promise<void>} Resolves when the copy is complete or skipped
         */
        async resumePendingSave() {
            const raw = sessionStorage[PENDING_SAVE_KEY];
            if (!raw) {
                return;
            }
            delete sessionStorage[PENDING_SAVE_KEY];

            const pending = tryCatch(() => JSON.parse(raw))();
            if (!pending || !pending.link || !pending.entry) {
                return;
            }

            // Hold back the onboarding and the storage dialog until the save is queued -
            // either would take the slot our picker needs, and closing it cancels the save
            self.zipImportPending = true;
            const done = (res) => {
                self.zipImportPending = false;
                return res;
            };

            const [handle] = String(pending.link).split('!');
            const node = new MegaNode({
                h: handle,
                t: 0,
                name: pending.name,
                s: pending.size,
                link: pending.link
            });

            // Only the import dialog should appear; the user didn't ask to browse the archive
            if (!await this.openArchive(node, {ticket: pending.link, headless: true})) {
                return done();
            }

            const treeNode = this._treeAt(pending.path);
            const file = treeNode && treeNode.files.find((f) => f.name === pending.entry);

            if (!file) {
                if (d) {
                    console.warn('[zipBrowser] resumed entry is gone from the archive', pending);
                }
                mega.ui.toast.show(l.zip_copy_error);
                this.close();
                return done();
            }

            // _copyEntry() captures the required data before awaiting the dialog, so the session can close
            return this._copyEntry(file).finally(() => {
                done();

                if (this.active && this.active.headless) {
                    this.close();
                }
            });
        }

        /**
         * Checks whether an archive entry can be copied, showing an error toast if not.
         * Used by both the file-link and FM flows.
         * @param {Object} file Archive entry to check
         * @returns {Boolean} Whether the entry can be copied
         */
        _canCopyEntry(file) {
            if (!this.active || !file || file.isDir) {
                return false;
            }
            if (file.isEncrypted || file.isStrongEncrypted) {
                mega.ui.toast.show(l.zip_copy_encrypted_unsupported);
                return false;
            }
            if (!this._isExtractable(file)) {
                mega.ui.toast.show(l.zip_copy_unsupported_method);
                return false;
            }
            if (file.size > DOWNLOAD_BUFFER_CAP) {
                mega.ui.toast.show(l.zip_copy_too_large);
                return false;
            }
            return true;
        }

        /**
         * Copy (extract + upload) one file entry into a cloud folder the user
         * picks. Buffers the inflated bytes (the uploader needs a full File), so
         * a size cap applies. The upload surfaces in the Transfer Progress Widget
         * automatically via ulmanager.
         * @param {Object} file A file entry from the archive tree.
         * @returns {Promise<void>}
         */
        async _copyEntry(file) {
            if (!this._canCopyEntry(file)) {
                return;
            }

            // Capture everything we need BEFORE opening the dialog: the picker
            // could outlive the overlay (a stray navigation would close it), so
            // we must not read this.active afterwards.
            const name = this._safeName(file.name);
            const ctx = {node: this.active.node, format: this.active.format};

            // Read through a public link, so the entry comes from outside
            const isImport = !!this.active.ticket;

            // Let the user choose a destination folder in their cloud drive.
            const target = await this._pickCloudTarget({h: ctx.node.h, name}, isImport);
            if (!target) {
                return;   // dialog closed
            }

            // Check quota before uploading so imports and uploads report the same error
            const quota = await M.getStorageQuota().catch(nop);

            if (quota && quota.used + file.size > quota.max) {
                M.ulerror(null, EOVERQUOTA);
                return;
            }

            // Instant "Initialising..." row for the extraction phase. The upload
            // row (from M.addUpload) only appears once we have the full File, so
            // without this the user would see nothing while a large entry is
            // fetched + decompressed into memory.
            const tracker = this._beginTransfer(ctx.node, name, file.size);

            return this._pumpCopy(ctx, file, name, target, tracker, isImport)
                .catch((ex) => {
                    if (ex && ex.message === CANCELLED) {
                        return;
                    }
                    if (d) {
                        console.warn('[zipBrowser] copy failed:', ex);
                    }
                    this.errorOnOverquota(ex);
                    tracker.error(l.zip_copy_error);
                });
        }

        /**
         * Opens the FM's folder picker, titled as a save or as a copy
         * @param {Object} node Stand-in node used for the dialog title
         * @param {Boolean} isImport Whether this is a save resumed from a file link
         * @returns {Promise<String|Boolean>} Target folder handle, or false if closed
         */
        _pickCloudTarget(node, isImport) {
            return new Promise((resolve) => {

                // Set these when the dialog actually opens
                openCopyDialog(() => {
                    $.saveToDialogNode = node;
                    $.saveToDialogCb = (srcNode, target) => resolve(target);
                    $.saveToDialogPromise = () => resolve(false);

                    // mcImport for "Save" title
                    // saveToDialog keeps that button if $.selected === []
                    if (isImport) {
                        $.mcImport = true;
                        $.saveToDialog = true;
                    }
                });
            });
        }

        /**
         * Extract an entry fully into memory, close out the prep row, then hand
         * the bytes to the upload pipeline. Throws on failure (caller's .catch()
         * handles it) - no try/catch here.
         * @param {Object} ctx Active context
         * @param {Object} file Archive entry to extract
         * @param {String} name Filename to upload as
         * @param {String} target Target folder handle
         * @param {Object} tracker Transfer handle
         * @param {Boolean} isImport Whether the entry comes from a public link
         * @returns {Promise<void>} Resolves once the upload has been queued
         */
        async _pumpCopy(ctx, file, name, target, tracker, isImport) {
            ctx.dlData = await this._getTicket(ctx.node);
            let stream = await this._entryReadable(ctx, file);
            stream = this._progressStream(stream, file.size, tracker);

            const bytes = await this._collectStream(stream);

            // Extraction done - close out the prep row; the upload pipeline
            // (M.addUpload) then shows its own row for the upload phase and
            // encrypts client-side.
            tracker.finish();

            const f = new File([bytes], name, {type: 'application/octet-stream'});

            this._toastWhenUploaded(f, target, isImport);
            M.addUpload([f], false, null, target);
        }

        /**
         * Shows a toast once the file is successfully uploaded
         * @param {File} file File passed to M.addUpload()
         * @param {String} target Target folder handle
         * @param {Boolean} isImport Whether the entry comes from a public link
         * @returns {void}
         */
        _toastWhenUploaded(file, target, isImport) {
            const events = [];
            const stop = () => {
                for (let i = events.length; i--;) {
                    mBroadcaster.removeListener(events[i]);
                }
            };

            // addUpload() assigns the queue id asyncly, so check it when the event arrives
            const isOurs = (id) => file.id !== undefined && id === file.id;

            events.push(mBroadcaster.addListener('upload:completion', (id, handle) => {
                if (!isOurs(id)) {
                    return;
                }
                stop();

                if (!handle || handle === -0xBADF) {
                    return;
                }
                const folder = escapeHTML(M.getNameByHandle(target));

                // Same strings showItemOperationToast() picks for an import and a copy
                const str = isImport ? l.toast_import_file : l.toast_copy_files;
                const text = escapeHTML(mega.icu.format(str, 1))
                    .replace(/%s/g, `<span class="long-title-truncate">${folder}</span>`);

                mega.ui.toast.show(parseHTML(text), 6, l[16797], {
                    actionButtonCallback: () => this._showInLocation(handle)
                });
            }));

            // Clean up listeners if the upload fails or is aborted
            for (const ev of ['upload:error', 'upload:abort']) {
                events.push(mBroadcaster.addListener(ev, (id) => {
                    if (isOurs(id)) {
                        stop();
                    }
                }));
            }
        }

        /**
         * Opens the node's parent folder and selects it
         * @param {String} handle Node handle
         * @returns {void}
         */
        _showInLocation(handle) {
            const node = M.getNodeByHandle(handle);

            if (!node || !node.p) {
                return;
            }
            $.autoSelectNode = node.h;

            M.openFolder(node.p).always((res) => {
                if (res === EEXIST && selectionManager) {
                    selectionManager.clear_selection();
                    selectionManager.add_to_selection($.autoSelectNode, true);
                    delete $.autoSelectNode;
                }
            });
        }

        /**
         * Sanitize an in-archive entry name into a safe download file name:
         * basename only, control + reserved characters replaced.
         */
        _safeName(name) {
            return M.getSafeName(`${name}`.split(/[/\\]/).pop()) || 'download';
        }

        // ---------------------------------------------------------------------
        // DOM mount / unmount / render
        // ---------------------------------------------------------------------

        /**
         * Starts an archive session without mounting any UI
         * Used to resume a pending save-to-MEGA
         * @param {Object} node Archive node
         * @param {String} format Archive format
         * @param {Object} options openArchive() options
         * @returns {void}
         */
        _mountHeadless(node, format, options) {
            this.active = {
                node,
                format,
                host: null,
                dlData: null,
                entries: null,
                tree: null,
                path: '',
                container: null,
                grid: null,
                crumbs: null,
                sort: {by: 'name', dir: 1},
                onResize: false,
                onDocClick: false,
                pageChangeListener: false,
                ticket: options.ticket || false,
                onClose: options.onClose || false,
                standalone: false,
                breadcrumbHost: null,
                headless: true,
                historyPath: false
            };
        }

        _mount(node, format, options) {
            if (options && options.headless) {
                return this._mountHeadless(node, format, options);
            }

            const {
                host: givenHost = null,
                ticket = false,
                onClose = false,
                standalone = false,
                breadcrumbHost = null,
                deferred = false,
                restore = false,
                historyPath = getCleanSitePath()
            } = options || {};
            let host = givenHost;

            if (!host) {
                // Recents has its own container; mount into the currently active FM view
                const hostSelector = M.currentdirid === 'recents'
                    ? '.fm-recents.container'
                    : '.fm-right-files-block';
                host = document.querySelector(hostSelector);
                if (!host) {
                    throw new Error(`FM container (${hostSelector}) not found.`);
                }
            }
            // Marker class - css/zipbrowser.css hides the host's own views/headers
            // underneath while this is set. Reversible on close.
            host.classList.add('zip-browser-open');

            const overlay = document.createElement('div');
            overlay.className = 'zip-explorer-overlay';
            // Block FM's contextmenu handler from popping for our rows.
            overlay.addEventListener('contextmenu', (e) => e.preventDefault());
            host.appendChild(overlay);

            // Refit the breadcrumbs when the available space changes
            const onResize = () => delay('zipBrowser:crumbs', () => this._fitCrumbs(), 50);
            window.addEventListener('resize', onResize);

            // Clicking away from a row drops its highlight, with or without a menu open
            const onDocClick = (ev) => {
                if (!ev.target.closest('.zip-explorer-row')) {
                    this._selectRow(false);
                }
            };
            document.addEventListener('click', onDocClick);

            // Browser Back/Forward: re-render the popped in-archive path, or
            // close once we step out of our own entries.
            this._watchHistory();

            // FM navigation does not fire popstate, so listen for its events to close the overlay
            // when navigating to another folder or page.
            const close = () => {
                if (!this.active) {
                    return;
                }
                this.close();

                // Refresh the search box when the URL matches
                if (mega.ui.searchbar) {
                    mega.ui.searchbar.refresh();
                }
            };
            const pageChangeListener = standalone
                ? [mBroadcaster.addListener('beforepagechange', () => this._restoreHistoryPath())]
                : [
                    mBroadcaster.addListener('pagechange', close),
                    mBroadcaster.addListener('mega:openfolder', close)
                ];

            this.active = {
                node,
                format,
                host,
                dlData: null,
                entries: null,
                tree: null,
                path: '',
                container: overlay,
                grid: null,
                crumbs: null,
                sort: {by: 'name', dir: 1},
                onResize,
                onDocClick,
                pageChangeListener,
                ticket,
                onClose,
                standalone,
                deferred,
                breadcrumbHost,
                historyPath
            };

            // Push an entry so Back closes the view. navigateTo() handles in-archive navigation.
            // Skip this on restore or deferred open to preserve the existing Forward history.
            if (!restore && !deferred) {
                this._pushState();
            }
        }

        /**
        * Destroys the listing's Perfect Scrollbar before its element is removed
         * @returns {void}
         */
        _destroyGridScroll() {
            if (this.active && this.active.grid) {
                tryCatch(() => Ps.destroy(this.active.grid))();
                this.active.grid = null;
            }
        }

        _renderStatus(message, loading) {
            if (!this.active || this.active.headless) {
                return;
            }
            const container = this.active.container;
            const bar = this._renderBreadcrumb(true);

            this._destroyGridScroll();
            container.textContent = '';

            if (bar) {
                container.appendChild(bar);
            }
            const status = document.createElement('div');
            status.className = 'zip-explorer-status';

            if (loading) {
                status.appendChild(this._spriteIcon('icon-loader-grad-small-regular-outline', 'loader'));
            }
            const text = document.createElement('span');
            text.textContent = message;
            status.appendChild(text);

            container.appendChild(status);
        }

        _render() {
            if (!this.active) {
                return false;
            }
            if (this.active.headless) {
                // Nothing is mounted; the entries are read and that's all the caller wanted.
                return true;
            }
            const container = this.active.container;
            const bar = this._renderBreadcrumb(false);

            this._destroyGridScroll();
            container.textContent = '';

            if (bar) {
                container.appendChild(bar);

                // Now in the document, so the trail can be measured.
                this._fitCrumbs();
            }

            const grid = document.createElement('div');
            grid.className = 'zip-explorer-grid';

            // Not read yet: the archive stands in for itself as a single folder
            const unopened = this.active.deferred && !this.active.tree;

            container.classList.toggle('unopened', unopened);

            if (unopened) {
                container.appendChild(this._renderHeaderRow());
                grid.appendChild(this._renderArchiveRow());
            }
            else {
                this._renderEntries(grid, container);
            }

            container.appendChild(grid);

            // Init after attaching the listing so its dimensions can be measured
            this.active.grid = grid;
            initPerfectScrollbar($(grid));

            return !!this.active;
        }

        /**
         * Fills the listing with the current folder's entries
         * @param {HTMLElement} grid Element holding the rows
         * @param {HTMLElement} container Element holding the column header
         * @returns {void}
         */
        _renderEntries(grid, container) {
            const treeNode = this._treeAt(this.active.path);

            if (treeNode) {
                const {folderNames, files} = this._sortEntries(
                    Object.keys(treeNode.dirs), treeNode.files
                );

                if (folderNames.length || files.length) {
                    // Keep the column header fixed while the entries scroll
                    container.appendChild(this._renderHeaderRow());

                    for (let i = 0; i < folderNames.length; i++) {
                        grid.appendChild(this._renderFolderRow(folderNames[i]));
                    }
                    for (let i = 0; i < files.length; i++) {
                        grid.appendChild(this._renderFileRow(files[i]));
                    }
                }
                else {
                    grid.appendChild(this._renderEmpty(l.zip_folder_empty));
                }
            }
            else {
                grid.appendChild(this._renderEmpty(l.zip_folder_not_found));
            }
        }

        /**
         * Renders empty folder screen
         * @param {String} message Placeholder text
         * @returns {HTMLElement} Placeholder element
         */
        _renderEmpty(message) {
            const empty = document.createElement('div');
            empty.className = 'zip-explorer-empty';

            // Theme sprite, not the mono one _spriteIcon() builds.
            const icon = document.createElement('i');
            icon.className = 'section-icon';
            empty.appendChild(icon);

            const text = document.createElement('span');
            text.textContent = message;
            empty.appendChild(text);

            return empty;
        }

        _renderBreadcrumb(loading) {
            // Use the host's breadcrumb element when provided; otherwise create our own
            const host = this.active.breadcrumbHost;
            const bar = host || document.createElement('div');

            if (host) {
                bar.textContent = '';

                // The host already shows the archive name at the root
                if (!this.active.path) {
                    return null;
                }
            }
            else {
                bar.className = 'zip-explorer-breadcrumb';

                const badge = document.createElement('span');
                badge.className = 'zip-explorer-badge simpletip';
                badge.dataset.simpletip = l.zip_browser_badge_tooltip;
                badge.appendChild(this._spriteIcon('icon-download-zip'));
                bar.appendChild(badge);
            }

            const crumbs = document.createElement('span');
            crumbs.className = 'zip-explorer-crumbs';

            this._renderCrumbs(crumbs, loading);

            bar.appendChild(crumbs);

            if (host) {
                // The host already contains the breadcrumb, so just update its layout
                this._fitCrumbs();
                return null;
            }

            const spacer = document.createElement('span');
            spacer.className = 'zip-explorer-spacer';
            bar.appendChild(spacer);

            const closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'zip-explorer-close';
            closeBtn.title = l[148] || 'Close';
            closeBtn.appendChild(this._spriteIcon('icon-dialog-close'));
            closeBtn.addEventListener('click', () => {
                // Fully close and return to the .zip's parent FM folder.
                this._closeToParent();
            });
            bar.appendChild(closeBtn);

            return bar;
        }

        /**
         * Builds the breadcrumb path from the archive root to the current folder.
         * @param {Boolean} loading Whether the archive is still loading
         * @returns {Array} Breadcrumb items ({name, path})
         */
        _pathCrumbs(loading) {
            const list = [];

            // Leading crumb back to the FM folder holding the archive. A host-owned
            // breadcrumb has no FM underneath to return to
            const parentName = this.active.breadcrumbHost
                ? ''
                : M.getNameByHandle(this.active.node.p);

            if (parentName) {
                list.push({name: parentName, exit: true});
            }
            list.push({name: this.active.node.name || 'archive.zip', path: ''});
            const parts = loading ? [] : (this.active.path || '').split('/').filter(Boolean);
            let accum = '';

            for (let i = 0; i < parts.length; i++) {
                accum = accum ? `${accum}/${parts[i]}` : parts[i];
                list.push({name: parts[i], path: accum});
            }
            return list;
        }

        /**
         * Renders the breadcrumb trail
         * @param {HTMLElement} crumbs Breadcrumb container
         * @param {Boolean} loading Whether the archive is still loading
         * @returns {void}
         */
        _renderCrumbs(crumbs, loading) {
            // Kept for _fitCrumbs(), which can only measure once this is in the document.
            this.active.crumbs = {node: crumbs, list: this._pathCrumbs(loading)};
            this._paintCrumbs(crumbs, this.active.crumbs.list, []);
        }

        /**
         * Renders visible breadcrumbs and the overflow menu.
         * @param {HTMLElement} crumbs Breadcrumb container
         * @param {Array} visible Breadcrumbs to display
         * @param {Array} folded Breadcrumbs hidden behind the ellipsis
         * @returns {void}
         */
        _paintCrumbs(crumbs, visible, folded) {
            crumbs.textContent = '';

            for (let i = 0; i < visible.length; i++) {
                if (i) {
                    crumbs.appendChild(this._crumbSeparator());
                }
                crumbs.appendChild(this._crumbLink(visible[i]));

                if (i === 0 && folded.length) {
                    crumbs.appendChild(this._crumbSeparator());
                    crumbs.appendChild(this._crumbOverflow(folded));
                }
            }
        }

        /**
         * Hides middle breadcrumbs until the trail fits its container.
         * @returns {void}
         */
        _fitCrumbs() {
            const crumbs = this.active && this.active.crumbs;

            if (!crumbs || !crumbs.node.isConnected) {
                return;
            }
            const {node, list} = crumbs;
            const visible = [...list];
            const folded = [];

            node.classList.remove('truncated');
            this._paintCrumbs(node, visible, folded);

            while (visible.length > 2 && node.scrollWidth > node.clientWidth) {
                folded.push(visible.splice(1, 1)[0]);
                this._paintCrumbs(node, visible, folded);
            }

            node.classList.toggle('truncated', node.scrollWidth > node.clientWidth);
        }

        /**
         * Creates a breadcrumb link
         * @param {Object} item Breadcrumb, exiting the archive when it carries `exit`
         * @returns {HTMLElement}
         */
        _crumbLink(item) {
            const crumb = document.createElement('a');
            crumb.href = '#';
            crumb.className = 'zip-explorer-crumb';
            crumb.textContent = item.name;
            crumb.addEventListener('click', (e) => {
                e.preventDefault();

                if (item.exit) {
                    this._closeToParent();
                }
                else {
                    this.navigateTo(item.path);
                }
            });
            return crumb;
        }

        /**
         * Creates a breadcrumb separator.
         * @returns {HTMLElement}
         */
        _crumbSeparator() {
            return this._spriteIcon('icon-chevron-right-thin-solid', 'zip-explorer-sep');
        }

        /**
         * Creates an ellipsis for hidden breadcrumbs
         * @param {Array} folded Hidden breadcrumbs
         * @returns {HTMLElement}
         */
        _crumbOverflow(folded) {
            const crumb = document.createElement('a');
            crumb.href = '#';
            crumb.className = 'zip-explorer-crumb zip-explorer-crumb-folded';
            crumb.textContent = CRUMB_ELLIPSIS;
            crumb.title = folded.map((c) => c.name).join(CRUMB_SEP);
            crumb.addEventListener('click', (e) => {
                e.preventDefault();

                // Prevent the menu's doc-lvl dismissal handler from closing it immediately
                e.stopPropagation();
                this._showCrumbMenu(e, crumb, folded);
            });
            return crumb;
        }

        /**
         * Shows a menu with hidden breadcrumbs
         * @param {Object} e Click event
         * @param {HTMLElement} target Ellipsis element
         * @param {Array} folded Hidden breadcrumbs
         * @returns {void}
         */
        _showCrumbMenu(e, target, folded) {
            const items = folded.map(({name, path}) => ({
                text: name,
                icon: 'sprite-fm-mono icon-folder-thin-outline',
                onClick: () => this.navigateTo(path)
            }));

            this._showMenu(e, target, items, 'bottomRight');
        }

        _renderHeaderRow() {
            const row = document.createElement('div');
            row.className = 'zip-explorer-row zip-explorer-header';
            row.appendChild(this._headerCell('col-name', 'name', l[86]));   // Name
            row.appendChild(this._headerCell('col-type', 'type', l[93]));   // Type
            row.appendChild(this._headerCell('col-size', 'size', l[87]));   // Size
            row.appendChild(this._headerCell('col-date', 'date', l[94]));   // Last modified
            row.appendChild(this._cell('col-actions', ''));
            return row;
        }

        /**
         * Creates a sortable column header, styled like the FM grid's own
         * @param {String} cls Cell class
         * @param {String} field Field to sort by
         * @param {String} label Column label
         * @returns {HTMLElement} Header cell
         */
        _headerCell(cls, field, label) {
            const cell = document.createElement('div');
            const arrow = document.createElement('div');
            const {by, dir} = this.active.sort;

            cell.className = cls;
            arrow.className = `arrow ${field} sprite-fm-mono icon-arrow-left-thin-solid`;
            arrow.textContent = label;

            if (by === field) {
                arrow.classList.add(dir > 0 ? 'desc' : 'asc');
            }
            arrow.addEventListener('click', () => this._sortBy(field));

            cell.appendChild(arrow);
            return cell;
        }

        /**
         * Sorts the listing by a column, reversing it when already sorted by that one
         * @param {String} field Field to sort by
         * @returns {void}
         */
        _sortBy(field) {
            const {sort} = this.active;

            sort.dir = sort.by === field ? -sort.dir : 1;
            sort.by = field;

            this._render();
        }

        /**
         * Sorts folders and files using the active sort, falling back to name
         * @param {Array} folderNames Folder names in the current path
         * @param {Array} files File entries in the current path
         * @returns {Object} Sorted folder names and files
         */
        _sortEntries(folderNames, files) {
            const {by, dir} = this.active.sort;

            // Folders are always sorted by name and stay above files, matching the FM
            const names = [...folderNames].sort((a, b) => M.compareStrings(a, b, dir));

            const value = {
                size: (f) => f.size || 0,
                date: (f) => f.mtime || 0,
                type: (f) => this._typeLabel(f)
            }[by];

            const sorted = [...files].sort((a, b) => {
                const x = value && value(a);
                const y = value && value(b);
                let res = 0;

                if (typeof x === 'string') {
                    res = M.compareStrings(x, y, 1);
                }
                else if (value) {
                    res = x - y;
                }
                return dir * (res || M.compareStrings(a.name, b.name, 1));
            });

            return {folderNames: names, files: sorted};
        }

        /**
         * Renders the archive itself as a single folder, before it has been read
         * @returns {HTMLElement} Folder row
         */
        _renderArchiveRow() {
            const {node} = this.active;
            const name = String(node.name || '').replace(/\.[^.]+$/, '');
            const row = document.createElement('div');

            row.className = 'zip-explorer-row zip-explorer-folder';
            row.appendChild(this._nameCell(name, 'icon-folder-24'));
            row.appendChild(this._cell('col-type', l[1049]));   // Folder
            row.appendChild(this._cell('col-size', bytesToSize(node.s, 1)));
            row.appendChild(this._cell('col-date', EMPTY_CELL));
            const items = [this._openItem(() => this._openDeferred())];
            const openMenu = (e, target, pos) => this._showMenu(e, target, items, pos);

            row.appendChild(this._actionsCell(openMenu));
            row.addEventListener('dblclick', () => this._openDeferred());
            this._bindRowMenu(row, openMenu);

            return row;
        }

        /**
         * Loads and displays the contents of a deferred archive
         * @param {Boolean} [silent] Skip the history entry, when restoring from one
         * @returns {Promise<Boolean>} Whether the archive could be read
         */
        _openDeferred(silent) {
            if (!this.active || this.active.tree) {
                return Promise.resolve(false);
            }
            eventlog(501440); // Open archive contents clicked

            const {node} = this.active;
            this._renderStatus(l.zip_reading_archive, true);

            return this._loadArchive(node).then((ok) => {
                // Push a history entry for Back navigation, unless restoring from history
                if (ok && !silent) {
                    this._pushState();
                }
                return ok;
            }).catch((ex) => {
                if (d) {
                    console.warn('[zipBrowser] openArchive() failed:', ex);
                }
                this.errorOnOverquota(ex);
                this._renderStatus(ex && ex.zipFriendly ? ex.message : l.zip_read_error);
                return false;
            });
        }

        _renderFolderRow(name) {
            const row = document.createElement('div');
            row.className = 'zip-explorer-row zip-explorer-folder';
            row.appendChild(this._nameCell(name, 'icon-folder-24'));
            row.appendChild(this._cell('col-type', l[1049]));   // Folder
            row.appendChild(this._cell('col-size', EMPTY_CELL));
            row.appendChild(this._cell('col-date', EMPTY_CELL));

            const enter = () => {
                const newPath = this.active.path ? `${this.active.path}/${name}` : name;
                this.navigateTo(newPath);
            };
            const items = [this._openItem(enter)];
            const openMenu = (e, target, pos) => this._showMenu(e, target, items, pos);

            row.appendChild(this._actionsCell(openMenu));
            row.addEventListener('dblclick', enter);
            this._bindRowMenu(row, openMenu);

            return row;
        }

        /**
         * Returns an entry's file type label
         * @param {Object} file Archive entry
         * @returns {String} Type label
         */
        _typeLabel(file) {
            let label = '';

            if (typeof filetype === 'function') {
                // tryCatch wraps the (sync) filetype call; `false` suppresses logging.
                label = tryCatch(() => filetype({name: file.name}, false), false)() || '';
            }
            if (!label) {
                const ext = file.name.includes('.') ? file.name.split('.').pop().toUpperCase() : '';
                label = ext ? l.zip_filetype_ext.replace('[X]', ext) : l.zip_filetype_file;
            }
            return label;
        }

        _renderFileRow(file) {
            const locked = file.isEncrypted || file.isStrongEncrypted;
            const row = document.createElement('div');

            row.className = `zip-explorer-row zip-explorer-file${locked ? ' zip-explorer-locked' : ''}`;

            const typeLabel = this._typeLabel(file);
            const sizeText = typeof bytesToSize === 'function'
                ? bytesToSize(file.size, 1)
                : `${file.size} B`;

            const dateText = file.mtime && typeof time2date === 'function'
                ? time2date(file.mtime, 0)
                : '';

            const lock = locked ? this._spriteIcon('icon-lock-thin-outline', 'simpletip') : null;
            if (lock) {
                lock.dataset.simpletip = l.zip_entry_encrypted_tooltip;
                lock.dataset.simpletipposition = 'top';
                lock.dataset.simpletipoffset = '4';
            }

            row.appendChild(this._nameCell(file.name, this._iconClass(file), lock));
            row.appendChild(this._cell('col-type', typeLabel));
            row.appendChild(this._cell('col-size', sizeText));
            row.appendChild(this._cell('col-date', dateText));

            // @todo Remove condition once password-protected entries can be read
            if (locked) {
                row.appendChild(this._cell('col-actions', ''));
                row.addEventListener('click', () => this._selectRow(row));

                return row;
            }

            const items = this._fileMenuItems(file);
            const openMenu = (e, target, pos) => this._showMenu(e, target, items, pos);

            row.appendChild(this._actionsCell(openMenu));

            // Double-click a file to download (extract) it from the archive
            row.addEventListener('dblclick', () => this._triggerDownload(file));
            this._bindRowMenu(row, openMenu);

            return row;
        }

        /**
         * Creates the actions cell with a button that opens the row's context menu
         * @param {Function} openMenu Called with the click event and the button
         * @returns {HTMLElement}
         */
        _actionsCell(openMenu) {
            const cell = document.createElement('div');
            cell.className = 'col-actions';

            const link = document.createElement('a');
            link.className = 'grid-url-arrow';

            const icon = this._spriteIcon('icon-more-vertical-thin-outline', 'simpletip');
            icon.dataset.simpletip = l.more_actions;
            icon.dataset.simpletipposition = 'top';
            link.appendChild(icon);

            link.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this._selectRow(link.closest('.zip-explorer-row'));
                openMenu(e, link, 'bottomRight');
            });

            // The row downloads on double-click; double-clicking the button must not.
            link.addEventListener('dblclick', (e) => e.stopPropagation());

            cell.appendChild(link);
            return cell;
        }

        /**
         * Kick off a download, surfacing any rejection as an error toast.
         * (_downloadEntry handles in-flight errors itself; this catches the
         * pre-stream rejections, e.g. a save-picker failure.)
         */
        _triggerDownload(file) {
            this._downloadEntry(file).catch((ex) => {
                if (d) {
                    console.warn('[zipBrowser] download failed:', ex);
                }
                mega.ui.toast.show(l.zip_download_error);
            });
            eventlog(501258);   // download triggered from the zip browser
        }

        /**
         * Kick off a copy-to-cloud, surfacing any rejection as an error toast.
         */
        _triggerCopy(file) {
            this._copyEntry(file).catch((ex) => {
                if (d) {
                    console.warn('[zipBrowser] copy failed:', ex);
                }
                mega.ui.toast.show(l.zip_copy_error);
            });
            eventlog(501259);   // copy triggered from the zip browser
        }

        /**
         * Selects a row, clearing the previous selection
         * @param {HTMLElement} row Row element
         * @returns {void}
         */
        _selectRow(row) {
            const {grid} = this.active || {};

            if (grid) {
                for (const selected of grid.querySelectorAll('.ui-selected')) {
                    selected.classList.remove('ui-selected');
                }
            }
            if (row) {
                row.classList.add('ui-selected');
            }
        }

        /**
         * Selects a row on click, and opens its menu on right-click
         * @param {HTMLElement} row Row element
         * @param {Function} openMenu Menu opener for that row
         * @returns {void}
         */
        _bindRowMenu(row, openMenu) {
            row.addEventListener('click', () => this._selectRow(row));

            row.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this._selectRow(row);
                openMenu(e, row);
            });
        }

        /**
         * Shows a row's context menu
         * @param {Object} e Event that opened it
         * @param {HTMLElement} target Element to anchor the menu to
         * @param {Array} items Menu items as {text, icon, onClick}
         * @param {String} [pos] Anchoring mode, defaults to the pointer
         * @returns {void}
         */
        _showMenu(e, target, items, pos) {
            if (!(mega.ui && mega.ui.menu) || typeof MegaButton !== 'function') {
                // No menu component available, fall back to the primary action
                if (items.length) {
                    items[0].onClick();
                }
                return;
            }
            const contents = document.createElement('div');

            for (let i = 0; i < items.length; i++) {
                const {text, icon, onClick} = items[i];

                // eslint-disable-next-line no-new
                new MegaButton({
                    parentNode: this._menuSection(contents),
                    type: 'fullwidth',
                    text,
                    icon,
                    iconSize: 24,
                    componentClassname: 'context-button text-icon',
                    onClick: () => {
                        this._hideMenu();
                        onClick();
                    }
                });
            }

            // mega.ui.menu uses originalEvent.clientX/Y for positioning
            // and gets the target's bounding rect from eventTarget or currentTarget
            const jev = new $.Event('contextmenu');
            jev.originalEvent = e;

            const {menu} = mega.ui;

            // Clear the row highlight whenever the menu is hidden
            menu.off('hide.zipSelection');
            menu.one('hide.zipSelection', () => this._selectRow(false));

            menu.show({
                name: 'zip-context-menu',
                event: jev,
                eventTarget: target,
                contents: [contents],
                ...pos ? {pos} : {},
                ...this.active && this.active.standalone ? this._standaloneMenuDismissal() : {}
            });
        }

        /**
         * Builds the "Open" menu item
         * @param {Function} onClick Action to run
         * @returns {Object} Menu item
         */
        _openItem(onClick) {
            return {text: l[865], icon: 'sprite-fm-mono icon-opened-folder', onClick};
        }

        /**
         * Builds the menu items for a file entry
         * @param {Object} file Archive entry
         * @returns {Array} Menu items
         */
        _fileMenuItems(file) {
            const items = [{
                text: l[58],   // Download
                icon: 'sprite-fm-mono icon-arrow-down-circle-thin-outline',
                onClick: () => this._triggerDownload(file)
            }];

            // Saving into the cloud is offered everywhere but folder links, which have no
            // signed-in upload target by design - download is the only action there. In the
            // FM it copies straight into a folder the user picks ("Copy"); on a file link
            // the FM isn't loaded, so it reads as "Save to MEGA" and continues there.
            if (!folderlink) {
                const {standalone} = this.active;

                items.push({
                    text: standalone
                        ? self.u_attr ? l.btn_imptomega : l.save_to_mega_acc
                        : l[63],   // Copy
                    icon: `sprite-fm-mono icon-${standalone ? 'cloud-upload' : 'copy'}-thin-outline`,
                    onClick: () => {
                        if (standalone) {
                            this._triggerSave(file);
                        }
                        else {
                            this._triggerCopy(file);
                        }
                    }
                });
            }
            return items;
        }

        /**
         * Creates a menu section for an item
         * @param {HTMLElement} parent Menu contents element
         * @returns {HTMLElement} Menu section
         */
        _menuSection(parent) {
            const section = document.createElement('div');

            section.className = 'context-section';
            parent.appendChild(section);

            return section;
        }

        /**
         * Hides the shared menu
         * @returns {void}
         */
        _hideMenu() {
            const {menu} = mega.ui;

            menu.hide();
            menu.trigger('close');
        }

        /**
         * Returns menu callbacks for handling dismissal outside the FM
         * Standalone hosts are outside $fmholder, so the FM's global dismissal handler
         * does not reach them.
         * @returns {Object} Callbacks to pass to mega.ui.menu.show()
         */
        _standaloneMenuDismissal() {
            if (this.menuDismissal) {
                return this.menuDismissal;
            }
            const {menu} = mega.ui;

            const close = (ev) => {
                // Ignore clicks inside the menu; its items handle those themselves
                if (ev.type === 'click' && menu.domNode && menu.domNode.contains(ev.target)) {
                    return;
                }
                menu.hide();
                menu.trigger('close');
            };

            const onKeyDown = (ev) => {
                if (ev.key === 'Escape') {
                    close(ev);
                }
            };

            // Safe to call multiple times; removing unbound listeners has no effect
            const detach = () => {
                document.removeEventListener('click', close);
                document.removeEventListener('contextmenu', close);
                window.removeEventListener('popstate', close);
                window.removeEventListener('keydown', onKeyDown, false);
                menu.off('clear.zipBrowserMenu');
            };

            // Reuse the callbacks so repeated show() calls don't stack up listeners
            this.menuDismissal = {
                onShow: () => {
                    document.addEventListener('click', close);
                    document.addEventListener('contextmenu', close);
                    window.addEventListener('popstate', close);
                    window.addEventListener('keydown', onKeyDown, false);

                    // Another menu can clear this shared menu without firing onClose
                    // Detach the listeners so they don't affect the next menu
                    menu.one('clear.zipBrowserMenu', detach);
                },
                onClose: detach
            };

            return this.menuDismissal;
        }

        /**
         * Build the Name cell: type icon + (text) name + optional trailing icon.
         * All text via textContent; no HTML sink - safe for hostile filenames.
         */
        _nameCell(name, iconClass, trailingIcon) {
            const cell = document.createElement('div');
            cell.className = 'col-name';

            const icon = document.createElement('span');
            icon.className = 'item-type-icon';
            if (iconClass) {
                icon.classList.add(iconClass);
            }
            cell.appendChild(icon);

            const label = document.createElement('span');
            label.className = 'zip-explorer-name';
            label.textContent = name;
            cell.appendChild(label);

            if (trailingIcon) {
                cell.appendChild(trailingIcon);
            }
            return cell;
        }

        /**
         * Map a zip entry to a MEGA file-type sprite class, mirroring the core of
         * fileIcon() but without its dependency on real M.d nodes / getNodeRoot.
         * Returns a whitelisted `icon-<type>-24` token (defense-in-depth; the
         * value is only ever used via classList.add, never an HTML sink).
         */
        _iconClass(entry) {
            if (entry.isDir) {
                return 'icon-folder-24';
            }
            let type = 'generic';
            const e = typeof ext === 'object' && ext[fileext(entry.name, 0, 1)];
            if (e && e[0] && e[0] !== 'mega') {
                type = e[0];
            }
            else if (typeof is_video === 'function') {
                const v = is_video({name: entry.name});
                type = v > 1 ? 'audio' : v > 0 ? 'video' : 'generic';
            }
            if (!/^[\da-z-]+$/.test(type)) {
                type = 'generic';
            }
            return `icon-${type}-24`;
        }

        /**
         * Create a MEGA mono-sprite UI icon element.
         * @param {String} iconClass e.g. 'icon-dialog-close' (whitelisted)
         * @param {String} [extraClass] optional extra class
         * @returns {HTMLElement}
         */
        _spriteIcon(iconClass, extraClass) {
            const i = document.createElement('i');
            i.className = 'sprite-fm-mono';
            if (/^[\da-z-]+$/.test(iconClass)) {
                i.classList.add(iconClass);
            }
            if (extraClass) {
                i.classList.add(extraClass);
            }
            return i;
        }

        _cell(cls, text) {
            const cell = document.createElement('div');
            cell.className = cls;
            cell.textContent = text;
            return cell;
        }
    };
});
