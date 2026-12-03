/**
 * @fileOverview
 * Sets (albums) unit tests.
 */

describe("mega.sets", function() {
    "use strict";

    const {assert} = chai;
    const rnd = (n) => Array.from(crypto.getRandomValues(new Uint32Array(n)), (v) => v | 0);
    const A = 'AlbumAAA';
    const B = 'AlbumBBB';
    const H = 'NodeHHHH';
    const kA = rnd(4);
    const kB = rnd(4);
    const fileKey = rnd(8);
    let savedSets, sent, subscriber, unsubscribe;

    const asp = (id, key, name, ts = 1) => mega.sets.parseActionPacket({
        a: 'asp', id, ts, u: 'me3456789xw', t: 0,
        k: a32_to_base64(encrypt_key(u_k_aes, key)),
        at: tlvstore.encrypt({n: name}, true, key)
    });

    // Unwraps an element key the way a public album link holder would.
    const unwrap = (k, key) => {
        const pt = asmCrypto.AES_CBC.decrypt(base64_to_ab(k), a32_to_ab(key), false);
        return JSON.stringify(str_to_a32(asmCrypto.bytes_to_string(pt)));
    };
    const addH = async() => {
        await mega.sets.elements.bulkAdd([{h: H, o: 1000}], B, M.sets[B].k);
        return sent.e[0].k;
    };

    beforeEach(() => {
        mStub(window, 'u_k_aes', new sjcl.cipher.aes(rnd(4)));
        mStub(window, 'MegaGallery', {});
        if (!mega.gallery) {
            mStub(mega, 'gallery', {});
        }
        mStub(api, 'screq').callsFake((req) => {
            sent = req;
            return Promise.resolve({result: [{id: 'Elem0001', o: 1000}]});
        });

        savedSets = M.sets;
        M.sets = Object.create(null);
        M.d[H] = {h: H, t: 0, k: fileKey, p: 'Root0000'};

        // A is public, B is private, both empty
        asp(A, kA, 'Public album');
        mega.sets.parseActionPacket({a: 'ass', s: A, ph: 'PubAlbA1'});
        asp(B, kB, 'Private album');

        subscriber = sinon.spy();
        unsubscribe = mega.sets.subscribe('asp', 'sets_test', subscriber);
    });

    afterEach(() => {
        unsubscribe();
        mStub.restore();
        M.sets = savedSets;
        delete M.d[H];
    });

    it("refuses an asp replaying another set's key", async() => {
        mega.sets.parseActionPacket({
            a: 'asp', id: B, ts: 2, u: 'me3456789xw', t: 0,
            k: a32_to_base64(encrypt_key(u_k_aes, kA)),
            at: tlvstore.encrypt({n: 'Private album'}, true, kA)
        });

        assert.deepEqual(decrypt_key(u_k_aes, M.sets[B].k), kB);
        assert.strictEqual(subscriber.callCount, 0);

        const k = await addH();
        assert.strictEqual(sent.s, B);
        assert.strictEqual(unwrap(k, kB), JSON.stringify(fileKey));
        assert.notStrictEqual(unwrap(k, kA), JSON.stringify(fileKey));
    });

    it("refuses an asp whose key is not a string", async() => {
        mega.sets.parseActionPacket({
            a: 'asp', id: B, ts: 2, u: 'me3456789xw', t: 0,
            k: encrypt_key(u_k_aes, kA),
            name: 'Private album'
        });

        assert.deepEqual(decrypt_key(u_k_aes, M.sets[B].k), kB);
        assert.strictEqual(subscriber.callCount, 0);

        const k = await addH();
        assert.strictEqual(unwrap(k, kB), JSON.stringify(fileKey));
    });

    it("refuses an asp without a key", () => {
        mega.sets.parseActionPacket({
            a: 'asp', id: B, ts: 2, u: 'me3456789xw', t: 0,
            at: tlvstore.encrypt({n: 'Renamed album'}, true, kB)
        });

        assert.strictEqual(M.sets[B].name, 'Private album');
        assert.deepEqual(decrypt_key(u_k_aes, M.sets[B].k), kB);
        assert.strictEqual(subscriber.callCount, 0);
    });

    it("refuses re-adding a removed set with another key", () => {
        const C = 'AlbumCCC';
        const kC = rnd(4);

        asp(C, kC, 'Another album');
        mega.sets.parseActionPacket({a: 'asr', id: C});
        asp(C, kA, 'Another album', 2);

        assert.isUndefined(M.sets[C]);
        assert.strictEqual(subscriber.callCount, 1);

        // the same key may come back
        asp(C, kC, 'Another album', 3);
        assert.deepEqual(decrypt_key(u_k_aes, M.sets[C].k), kC);
        assert.strictEqual(subscriber.callCount, 2);
    });

    it("still applies updates that keep the set's key", () => {
        asp(B, kB, 'Renamed album', 2);

        assert.strictEqual(M.sets[B].name, 'Renamed album');
        assert.deepEqual(decrypt_key(u_k_aes, M.sets[B].k), kB);
        assert.strictEqual(subscriber.callCount, 1);
    });
});
