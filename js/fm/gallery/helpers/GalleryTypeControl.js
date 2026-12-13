lazy(mega.gallery, 'GalleryTypeControl', () => {
    'use strict';

    const scope = mega.gallery;

    const prefixes = ['cloud-drive-', 'camera-uploads-'];

    let selectedIndex = 0;

    /**
     * @param {String} type File type to work with
     * @returns {String} Location of the file type
     */
    const getLocation = (type) => {
        const section = scope.sections[M.currentdirid];

        if (section) {
            for (let i = 0; i < prefixes.length; i++) {
                const p = prefixes[i];

                if (section.path.startsWith(p)) {
                    return p + type;
                }
            }
        }

        return type;
    };

    class GalleryTypeControl extends MComponent {
        constructor(parent) {
            super(parent, null);

            this.attachTitle();
            this.attachCaret();
            this.attachEvent('click', this.toggleMenu.bind(this));

            this._parent.prepend(this.el);
        }

        buildElement() {
            this.el = document.createElement('div');
            this.el.className = 'fm-filter-chip-button flex flex-row gap-2';
        }

        attachTitle() {
            this.titleEl = document.createElement('span');
            this.el.appendChild(this.titleEl);
        }

        attachCaret() {
            const caret = document.createElement('span');
            caret.classList.add('nw-fm-tree-arrow', 'rot-90', 'ml-1');
            this.el.appendChild(caret);
        }

        updateTitle(root) {
            if (root === 'images') {
                this.titleEl.textContent = l.gallery_images;
                this.el.classList.add('selected');
                selectedIndex = 1;
            }
            else if (root === 'videos') {
                this.titleEl.textContent = l.gallery_videos;
                this.el.classList.add('selected');
                selectedIndex = 2;
            }
            else {
                this.titleEl.textContent = l[93];
                this.el.classList.remove('selected');
                selectedIndex = 0;
            }
        }

        toggleMenu(ev) {
            ev.stopPropagation();

            if (mega.ui.menu.name === 'gallery-type-filter') {
                $.hideContextMenu();
                return;
            }

            $.hideContextMenu();

            if (!this.menuNode) {
                const _addItem = (type, text, icon, eid) => {
                    const index = this.items.length + 1;

                    this.items.push(new MegaButton({
                        parentNode: this.menuNode,
                        type: 'fullwidth',
                        componentClassname: 'text-icon',
                        icon: `sprite-fm-mono icon-${icon}`,
                        text,
                        onClick: () => {
                            mega.ui.menu.hide();
                            M.openFolder(getLocation(selectedIndex === index ? 'photos' : type), true);
                            eventlog(selectedIndex === index ? 501096 : eid);
                        }
                    }));
                };

                this.menuNode = document.createElement('div');
                this.menuNode.className = 'gallery-filter-dropdown';
                mCreateElement('span', {'class': 'layout-label'}, this.menuNode).textContent = l[93];
                this.items = [];

                _addItem('images', l.gallery_images, 'image-01-thin-outline', 501094);
                _addItem('videos', l.gallery_videos, 'film-thin', 501095);
            }

            for (let i = 0; i < this.items.length; i++) {
                this.items[i].rightIcon = selectedIndex === i + 1 ?
                    `sprite-fm-mono icon-check-thin-outline ${MegaInteractable.iconSizesClass[24]}` : '';
            }

            mega.ui.menu.show({
                name: 'gallery-type-filter',
                classList: ['gallery-filter-menu'],
                event: ev,
                eventTarget: this.el,
                contents: [this.menuNode],
                resizeHandler: true,
                pos: 'bottomRight'
            });

            eventlog(501093);
        }

        getSelectedIndex() {
            return selectedIndex;
        }
    }

    return GalleryTypeControl;
});
