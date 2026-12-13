class GalleryEmpty extends MEmptyPad {
    constructor(parent) {
        super(parent);
        this.setContents();
    }

    setContents() {
        this.el.className = 'drop-area flex-1 flex flex-column items-center justify-center text-center';

        const title = mCreateElement('div', { class: 'heading pt-6' });
        const hint = mCreateElement('div', { class: 'hint pt-4' });

        title.textContent = l.empty_media_title;
        hint.textContent = l.empty_media_txt;

        this.el.append(mCreateElement('div', { class: 'empty-media-image' }), title, hint);

        MegaButton.factory({
            parentNode: mCreateElement('div', { class: 'pt-6' }, this.el),
            text: l[372],
            componentClassname: 'primary',
            rightIcon: 'sprite-fm-mono icon-chevron-down-thin-outline',
            rightIconSize: 24,
            onClick: ev => {

                M.contextMenuUI(ev, 8, [
                    '.fileupload-item', '.folderupload-item', '.import-from-another-cloud', '.import-from-link',
                    '.app-dl-hint'
                ]);
            }
        });
    }
}
