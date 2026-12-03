/** @property mega.gallery.albumsEmpty */
lazy(mega.gallery, 'albumsEmpty', () => {
    'use strict';

    class AlbumsEmpty {
        constructor(image, title, hint, button) {
            this.el = document.createElement('div');
            this.el.className = 'text-center flex flex-column justify-center items-center empty-albums-section';

            this.setContents(image, title, hint, button);
        }

        setContents(image, title, hint, button) {
            this.el.appendChild(mCreateElement('div', {'class': image}));
            mCreateElement('div', {'class': 'pt-6 font-title-h2-bold text-color-high'}, this.el).textContent = title;

            if (hint) {
                mCreateElement('div', {'class': 'pt-2 text-color-medium'}, this.el).textContent = hint;
            }

            if (button) {
                MegaButton.factory({
                    ...button,
                    parentNode: mCreateElement('div', {'class': 'pt-6'}, this.el),
                    componentClassname: 'primary'
                });
            }
        }
    }

    class NoMedia extends MEmptyPad {
        constructor(title, subtitle) {
            super();
            this.setContents(title, subtitle);
        }

        setContents(title, subtitle) {
            this.el.appendChild(mCreateElement('div', {'class': 'empty-album-image'}));
            this.el.appendChild(MEmptyPad.createTxt(title, 'fm-empty-cloud-txt empty-albums-title'));
            this.el.appendChild(MEmptyPad.createTxt(subtitle, 'fm-empty-description'));

            this.appendOptions([
                [l.empty_album_instruction_1, 'sprite-fm-mono icon-camera-uploads'],
                [l.empty_album_instruction_2, 'sprite-fm-mono icon-mobile'],
                [l.empty_album_instruction_3, 'sprite-fm-mono icon-pc']
            ]);
        }
    }

    class NoAlbums extends MEmptyPad {
        constructor() {
            super();
            this.setContents();
        }

        setContents() {
            this.el.className = 'empty-albums-list-wrapper';
            this.el.appendChild(MEmptyPad.createIcon('sprite-fm-mono icon-album icon-size-14'));
            this.el.appendChild(MEmptyPad.createTxt(l.no_albums, 'fm-empty-cloud-txt empty-albums-title'));
        }
    }

    return freeze({
        album(albumId, hasMedia) {

            if (mega.ui.mNodeFilter.selectedFilters.value) {
                return new AlbumsEmpty('empty-album-image', l[8674]);
            }

            if (mega.gallery.albums.isPublic) {
                return new AlbumsEmpty('empty-album-image', l.public_album_empty_title);
            }

            if (hasMedia) {
                return new AlbumsEmpty('empty-album-image', l.album_empty_title, l.album_empty_hint, {
                    text: l.add_album_items,
                    icon: 'sprite-fm-mono icon-plus-light-solid',
                    onClick: () => {
                        if (M.isInvalidUserStatus()) {
                            return;
                        }

                        mega.gallery.albums.openDialog('AlbumItemsDialog', albumId);
                    }
                });
            }

            return new NoMedia(l.album_no_media, l.empty_album_subtitle);
        },

        grid() {

            if (mega.ui.mNodeFilter.selectedFilters.value) {
                return new AlbumsEmpty('empty-albums-image', l[8674]);
            }

            if (M.v.length) {
                return new AlbumsEmpty('empty-albums-image', l.no_albums_yet, l.no_albums_hint, {
                    text: l.new_album,
                    icon: 'sprite-fm-mono icon-rectangle-stack-plus-thin-outline',
                    onClick: () => {
                        if (M.isInvalidUserStatus()) {
                            return;
                        }

                        mega.gallery.albums.openDialog('AlbumNameDialog');
                    }
                });
            }

            return new NoMedia(l.no_albums, l.gallery_get_start);
        },

        addToAlbum() {
            return new NoAlbums();
        }
    });
});
