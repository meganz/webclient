/**
 * @fileOverview
 * fileconflict unit tests.
 */

describe('fileconflict Unit Test', () => {
    'use strict';

    const {expect} = chai;

    // fails a looping caller instead of hanging the browser
    const guard = () => {
        let calls = 0;
        return () => expect(++calls).to.be.below(100, 'no free name found');
    };

    const check = (cases, isFolder) => {
        for (const [name, expected] of cases) {
            expect(fileconflict.getNewName(name, isFolder)).to.eql(expected, name);
        }
    };

    afterEach(() => {
        mStub.restore();
    });

    describe('getNewName', () => {
        it('adds a counter to a name without one', () => {
            check([
                ['report.txt', 'report (1).txt'],
                ['report', 'report (1)'],
                ['archive.tar.gz', 'archive.tar (1).gz']
            ]);
            check([['photos', 'photos (1)'], ['photos.2024', 'photos.2024 (1)']], true);
        });

        it('increments an existing counter', () => {
            check([
                ['report (1).txt', 'report (2).txt'],
                ['report (9)', 'report (10)'],
                ['report (1).tar.gz', 'report (2).tar.gz']
            ]);
            check([['photos (1)', 'photos (2)']], true);
        });

        it('increments a zero-padded counter', () => {
            check([
                ['report (01).txt', 'report (2).txt'],
                ['r (007).txt', 'r (8).txt'],
                ['report (00)', 'report (1)']
            ]);
            check([['photos (01)', 'photos (2)']], true);
        });

        it('increments a counter of 2^31 or more', () => {
            check([
                ['big (2147483647).txt', 'big (2147483648).txt'],
                ['big (3000000000).txt', 'big (3000000001).txt'],
                ['big (99999999999999999999).txt', 'big (100000000000000000000).txt']
            ]);
            check([['photos (4294967295)', 'photos (4294967296)']], true);
        });

        it('increments the counter it matched when there are two', () => {
            check([
                ['a (1) (1).txt', 'a (1) (2).txt'],
                ['(1) a (01).txt', '(1) a (2).txt']
            ]);
        });

        it('gives unique names to same-name ZIP entries', () => {
            // same loop as the ZIP dedup in MegaData.prototype.addDownloadSync
            const taken = new Set();
            const names = [
                'report (01).txt', 'Report (01).txt', 'report (01).txt',
                'big (3000000000).txt', 'big (3000000000).txt'
            ];
            const result = names.map((name) => {
                const step = guard();
                let entry = name;

                while (taken.has(entry.toLowerCase())) {
                    step();
                    entry = fileconflict.getNewName(entry);
                }
                taken.add(entry.toLowerCase());
                return entry;
            });

            expect(result).to.eql([
                'report (01).txt', 'Report (2).txt', 'report (3).txt',
                'big (3000000000).txt', 'big (3000000001).txt'
            ]);
        });
    });

    describe('findNewName', () => {
        it('skips taken names after a zero-padded counter', () => {
            const taken = new Set(['report (01).txt', 'report (2).txt', 'photos (01)', 'photos (2)']);
            const step = guard();

            mStub(fileconflict, 'getNodeByName', (target, name) => {
                step();
                return taken.has(name);
            });
            mStub(fileconflict, 'locateFileInUploadQueue', () => false);

            expect(fileconflict.findNewName('report (01).txt', 'target')).to.eql('report (3).txt');
            expect(fileconflict.findNewName('photos (01)', 'target', true)).to.eql('photos (3)');
        });
    });
});
