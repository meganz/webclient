/** @property s4.main */
lazy(s4, 'main', () => {
    'use strict';

    const ce = (n, t, a) => mCreateElement(n, a, t);
    const rd = (u, p, e) => {
        mega.redirect(u, p, false, false, false);
        eventlog(e);
    };

    const S4_TRIAL_DAYS = 14;

    // Get Trial start/end dates
    const trialDates = () => {
        const [start, end] = String(u_attr.s4t || '').split(',').map(v => v | 0);
        return {start, end: end || start + S4_TRIAL_DAYS * 86400};
    };

    // Trial days length
    const trialDays = () => {
        const {start, end} = trialDates();
        return start ? Math.round((end - start) / 86400) : S4_TRIAL_DAYS;
    };

    // Trial days remaining
    const trialDaysRemaining = () => {
        const {start, end} = trialDates();
        return start ? (end - Date.now() / 1000) / 86400 : 0;
    };

    // Whole trial days remaining
    const trialDaysLeft = () => Math.floor(trialDaysRemaining());

    // Set when server revokes a running trial mid-session
    let trialRevoked = false;

    // S4 free-trial state mega.flags.s4a:
    // 0 === no S4 / trial ended,
    // 1 === paid S4, availavable to activate or activated
    // 2 === trial available for free accounts || trial running regardless of account type
    const trialActive = () => mega.flags.s4a === 2 && !!u_attr.s4t && !trialRevoked;
    const trialAvailable = () => mega.flags.s4a === 2 && !u_attr.s4 && !trialRevoked;
    const trialEnded = () => (trialRevoked || mega.flags.s4a === 0) && !!u_attr.s4t;

    const activateReq = () => {
        loadingDialog.show('activates4.s4a');

        api.send({ a: 's4a', ...(!u_attr.p && { ft: 1 }) })
            .then(() => {
                // Don't block S4 trial activation reload when fmdb.pending
                $.s4ActivationReload = 1;

                loadSubPage('fm/s4');
                location.reload();
            })
            .catch(ex => {
                if (ex === EACCESS) {
                    console.error('Error activation S4...', ex);
                    loadSubPage('pro');
                    return;
                }
                tell(ex);
            })
            .finally(() => loadingDialog.hide('activates4.s4a'));
    };

    const fmNode = document.querySelector('.pm-main > .fm-right-files-block');

    const services = {
        rclone: {
            name: 'Rclone',
            guides: [
                {
                    info: l.s4_relcone_guide_info,
                    link: 'rclone-setup-guide-for-mega-s4',
                    eventName: 501171
                }
            ],
            ref: {
                items: [
                    l.s4_relcone_config,
                    l.s4_relcone_copy,
                    l.s4_relcone_sync,
                    l.s4_relcone_ls,
                    l.s4_relcone_mkdir
                ],
                tip: l.s4_relcone_refs_tip
            },
            eventName: 501168,
            s4PageEvt: 501201
        },
        synology: {
            name: 'Synology',
            header: l.s4_syn_hdr,
            guides: [
                {
                    name: l.s4_syn_backup_hdr,
                    info: l.s4_syn_backup_info,
                    link: 'hyper-backup-setup-guide-for-mega-s4',
                    eventName: 501173
                },
                {
                    name: l.s4_syn_cloud_hdr,
                    icon: 'icon-sync-folder-3d',
                    info: l.s4_syn_cloud_info,
                    link: 'synology-cloud-sync-setup-guide-for-mega-s4',
                    eventName: 501174
                }
            ],
            eventName: 501172,
            invLogo: true,
            s4PageEvt: 501202
        },
        truenas: {
            name: 'TrueNAS',
            header: l.s4_truenas_header,
            guides: [
                {
                    info: l.s4_truenas_guide_info,
                    link: 'truenas-setup-guide-for-mega-s4',
                    eventName: 501176
                }
            ],
            eventName: 501175,
            s4PageEvt: 501203
        },
        proxmox: {
            name: 'Proxmox',
            header: l.s4_proxmox_header,
            guides: [
                {
                    name: l.s4_proxmox_guide_hdr,
                    icon: 'icon-data-plus-3d',
                    info: l.s4_proxmox_guide_info,
                    link: 'proxmox-backup-server-setup-guide-for-mega-s4',
                    eventName: 501178
                }
            ],
            eventName: 501177,
            s4PageEvt: 501204
        },
        cyberduck: {
            name: 'Cyberduck',
            header: l.s4_cyberduck_hdr,
            guides: [
                {
                    info: l.s4_cyberduck_guide_info,
                    link: 'cyberduck-setup-guide-for-mega-s4',
                    eventName: 501180
                }
            ],
            eventName: 501179,
            s4PageEvt: 501205
        },
        s3browser: {
            name: 'S3 Browser',
            header: l.s4_s3_browser_hdr,
            guides: [
                {
                    info: l.s4_s3_browser_guide_info,
                    link: 's3-browser-setup-guide-for-mega-s4',
                    eventName: 501182
                }
            ],
            eventName: 501181,
            s4PageEvt: 501206
        },
        qnap: {
            name: 'QNAP',
            guides: [
                {
                    info: l.s4_qnap_guide_info,
                    link: 'qnap-hybridmount-and-hbs-setup-guide-for-mega-s4',
                    eventName: 501184
                }
            ],
            eventName: 501183,
            s4PageEvt: 501207
        },
        anchorpoint: {
            name: 'Anchorpoint',
            guides: [
                {
                    info: l.s4_anchorpoint_guide_info,
                    link: 'mega-s4-for-git-lfs-with-anchorpoint',
                    eventName: 501186
                }
            ],
            eventName: 501185,
            s4PageEvt: 501208
        },
        awscli: {
            name: 'AWS CLI',
            header: l.s4_aws_cli_hdr,
            guides: [
                {
                    info: l.s4_aws_cli_guide_info,
                    link: 'aws-cli-setup-guide-for-mega-s4',
                    eventName: 501188
                }
            ],
            eventName: 501187,
            s4PageEvt: 501209
        },
        minio: {
            name: 'MinIO',
            header: l.s4_minio_hdr,
            info: `${l.s4_minio_guide_info} ${l.s4_minio_guide_info2}`,
            guides: [
                {
                    info: l.s4_minio_guide_info,
                    link: 'miniio-client-setup-guide-for-mega-s4',
                    eventName: 501190
                }
            ],
            eventName: 501189,
            s4PageEvt: 501210
        },
        terraform: {
            name: 'Terraform',
            guides: [
                {
                    info: l.s4_terraform_guide_info,
                    link: 'terraform-setup-guide-for-mega-s4',
                    eventName: 501192
                }
            ],
            eventName: 501191,
            s4PageEvt: 501211
        },
        bunny: {
            name: 'Bunny CDN',
            guides: [
                {
                    info: l.s4_bunny_cdn_guide_info,
                    link: 'bunnycdn-setup-guide-for-mega-s4',
                    eventName: 501194
                }
            ],
            eventName: 501193,
            s4PageEvt: 501212
        }
    };

    const integrations = [
        {
            name: l.s4_onbd_backup_hdr,
            icon: 'icon-cloud-up-arrow-3d',
            services: [
                'rclone',
                'synology',
                'truenas',
                'proxmox'
            ]
        },
        {
            name: l.s4_onbd_manage_hdr,
            icon: 'icon-folder-switched-3d',
            services: [
                'cyberduck',
                's3browser',
                'qnap',
                'anchorpoint'
            ]
        },
        {
            name: l.s4_onbd_dev_hdr,
            icon: 'icon-data-3d',
            services: [
                'awscli',
                'minio',
                'terraform',
                'bunny'
            ]
        }
    ];

    const trialChips = [
        {name: l.s4_use_case_nas, eventName: 501443},
        {name: l.s4_use_case_pc, eventName: 501444},
        {name: l.s4_use_case_arch, eventName: 501445},
        {name: l.s4_use_case_media, eventName: 501446},
        {name: l.s4_use_case_apps, eventName: 501447},
        {name: l.s4_use_case_msp, eventName: 501448},
        {name: l.s4_use_case_more, eventName: 501449}
    ];

    const s4Plans = [
        {
            id: 101,
            info: l.storage_for_more_then.replace('%1', `3 ${l[20160]}`),
            eventName: 501450,
            recommended: true
        },
        {
            id: 1,
            info: l.storage_for_up_to.replace('%1', `3 ${l[20160]}`),
            eventName: 501451
        },
        {
            id: 4,
            info: l.storage_for_up_to.replace('%1', `750 ${l[17696]}`),
            eventName: 501452
        }
    ];

    // Render start free-trial dialog
    const renderStartTrialDialog = () => {
        if (!trialAvailable()) {
            return;
        }

        const name = 's4-trial-dialog';
        const {sheet} = mega.ui;
        const title = l.start_your_free_trial_lbl;
        const cn = ce('div', null, {class: 'cn-wrap'});
        const footerNode = ce('div', null, {class: 'flex flex-row-reverse'});
        let selectedChipEvt = null;

        const activateBtn = MegaButton.factory({
            disabled: true,
            parentNode: footerNode,
            text: l.start_free_trial,
            componentClassname: 'slim',
        }).on('click.starttrial', () => {
            eventlog(501453);

            if (selectedChipEvt) {
                eventlog(selectedChipEvt);
            }

            activateReq();
            sheet.close();
        });

        MegaButton.factory({
            parentNode: footerNode,
            text: l[1718],
            componentClassname: 'secondary slim mx-2',
        }).on('click.cancel', () => {
            sheet.close();
        });

        ce('p', cn).textContent = l.s4_trial_benefits_hdr;

        let node = ce('div', cn, {class: 'plans'});
        let subNode = ce('div', node, {class: 'plan'});

        ce('div', subNode, {class: 'val'}).textContent =
            mega.icu.format(l.days_chat_history_plural, trialDays());

        ce('div', subNode, {class: 'info'}).textContent = l.s4_trial_days_benefit;

        subNode = ce('div', node, {class: 'plan'});

        const strgNode = ce('div', subNode, {class: 'val'});
        if (M.storageQuotaCache) {
            strgNode.textContent = bytesToSize(M.storageQuotaCache.max, 0);
        }
        else {
            ce('i', strgNode, {
                class: 'sprite-fm-mono icon-loader-grad-small-regular-outline'
            });

            M.getStorageQuota().then((res) => {
                strgNode.textContent = bytesToSize(res.max, 0);
            }).catch(dump);
        }
        ce('div', subNode, {class: 'info'}).textContent = l.s4_trial_storage_benefit;

        subNode = ce('div', node, {class: 'plan'});

        ce('div', subNode, {class: 'val'}).textContent = '\u20AC0';
        ce('div', subNode, {class: 'info'}).textContent = l.s4_trial_price_benefit;

        node = ce('div', cn, {class: 'chips-wrap'});

        ce('h5', node).textContent = l.s4_use_cases_hdr;
        ce('p', node, {class: 'secondary'}).textContent = l.s4_use_cases_info;

        node = ce('div', node, {class: 'chips'});

        const onChipClick = (ev) => {
            const btn = ev.currentTarget;
            const prev = node.querySelector('.chip.selected');
            if (prev) {
                prev.classList.remove('selected');
            }
            btn.domNode.classList.add('selected');
            selectedChipEvt = btn.chipEvt;
        };

        for (const chip of trialChips) {
            const btn = MegaButton.factory({
                parentNode: node,
                text: chip.name,
                componentClassname: 'secondary chip'
            });
            btn.chipEvt = chip.eventName;
            btn.on('click.selectchip', onChipClick);
        }

        ce('p', cn, {class: 'secondary'}).textContent = l.s4_start_trial_answers_tip;

        const checkbox = MegaCheckbox.factory({
            parentNode: cn,
            componentClassname: 'mega-checkbox',
            labelTitle: l.s4_trial_terms_label.replace('[A]', '<a>').replace('[/A]', '</a>'),
            checked: false
        }).on('toggle.change', ev => {
            activateBtn.disabled = !ev.currentTarget.checked;
        });

        const link = checkbox.domNode.querySelector('a');

        if (link) {
            link.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                rd('mega.io', 'terms/s4-free-trial', 501454);
            });
        }

        sheet.show({
            name,
            title,
            contents: [cn],
            showClose: false,
            footer: {
                slot: [footerNode]
            }
        });

        eventlog(501463);
    };

    // Render free-trial expiry dialog
    const renderExpTrialDialog = () => {
        const name = 's4-trial-dialog';
        const {sheet} = mega.ui;
        const isEnded = trialEnded();
        const title = isEnded ? l.s4_exp_trial_hdr : l.s4_available_plans_hdr;
        const cn = ce('div', null, {class: 'cn-wrap'});
        const footerNode = ce('div', null, {class: 'flex flex-row-reverse'});
        const selectedPlan = Object.create(null);

        const upgradeBtn = MegaButton.factory({
            disabled: true,
            parentNode: footerNode,
            text: l[433],
            componentClassname: 'slim',
        }).on('click.upgrade', () => {
            const {id, evt} = selectedPlan;
            eventlog(evt);
            sheet.close();
            // Flag the trial-expired banner in propay
            sessionStorage.s4exptrupg = 1;
            loadSubPage(id ? `propay_${id}` : 'pro');
        });

        MegaButton.factory({
            parentNode: footerNode,
            text: l[18682],
            componentClassname: 'secondary slim mx-2',
        }).on('click.cancel', () => {
            sheet.close();
        });

        ce('p', cn).textContent = isEnded ? l.s4_exp_trial_nt_upgrade : '';

        const node = ce('div', cn, {class: 'plan-btns-grid'});

        ce('h5', node).textContent = l.s4_exp_trial_plan_sel;

        const onPlanClick = (ev) => {
            const target = ev.currentTarget;
            const prev = node.querySelector('.plan.selected');
            if (prev) {
                prev.classList.remove('selected');
            }
            target.classList.add('selected');
            selectedPlan.evt = target.dataset.evt;
            selectedPlan.id = target.dataset.id;
            upgradeBtn.disabled = false;
        };

        for (const plan of s4Plans) {
            const {id, info, eventName, recommended} = plan;
            const btnNode = ce('button', node, {class: 'plan'});
            const infoNode = ce('span', btnNode, {class: 'info-wrap'});
            const nameNode = ce('span', infoNode, {class: 'name-wrap'});
            ce('span', nameNode, {class: 'name'}).textContent = pro.getProPlanName(id);
            if (recommended) {
                ce('span', nameNode, {class: 'badge'}).textContent = l[23948];
            }
            ce('span', infoNode).textContent = info;
            ce('i', btnNode, {class: 'sprite-fm-mono icon-chevron-right-thin-outline'});

            btnNode.addEventListener('click', onPlanClick);
            btnNode.dataset.evt = eventName;
            btnNode.dataset.id = id;
        }

        sheet.show({
            icon: 'sprite-fm-mono icon-alert-triangle-thin-solid',
            name,
            title,
            contents: [cn],
            showClose: false,
            footer: {
                slot: [footerNode]
            },
            onShow: () => {
                fmconfig.s4exptrdlg = 1;
            }
        });
    };

    // Render top Hero
    const renderActivationBanner = (bodyNode) => {
        const {s4a} = mega.flags;
        const naPro = !s4a && !!(u_attr.p === 2 || u_attr.p === 3);

        // Top Hero banner
        const wrapNode = ce('div', bodyNode, { class: 'banner' });
        const infoNode = ce('div', wrapNode, { class: 'info' });

        // Banner info:
        // If trial is on (s4a === 2), but the user did opt-out - show its end date
        // Else if on trial is available - show X days offer
        // Else Get started
        const {start, end} = trialDates();
        let heroInfo = l.s4_get_started;
        if (trialAvailable()) {
            heroInfo = start
                ? l.s4_active_trial_full_info.replace('%1', time2date(end, 2))
                : l.s4_try_trial_hdr.replace('%1', trialDays());
        }
        ce('p', infoNode, { class: 'text-md-size' }).textContent = heroInfo;
        ce('h3', infoNode).textContent = l.s4_activate_bnr_header;
        ce('p', infoNode, { class: 'text-md-size' }).textContent = l.s4_activate_bnr_info;

        // Buttons wrap
        const subNode = ce('div', infoNode, { class: 'btns' });

        let btnLabel = l[433];
        if (s4a) {
            btnLabel = u_attr.p
                ? l.s4_activation_enable
                : u_attr.s4t ? l.continue_your_free_trial_lbl : l.start_your_free_trial_lbl;
        }

        let node = new MegaButton({
            parentNode: subNode,
            text: btnLabel,
            componentClassname: 'primary semibold theme-dark-forced',
            onClick: () => {
                if (!s4a) {
                    eventlog(naPro ? 501390 : 500887);

                    if (trialEnded()) {
                        renderExpTrialDialog();
                        return false;
                    }

                    loadSubPage(naPro ? 'propay_101' : 'pro');
                    return false;
                }

                // Free trial
                if (s4a === 2 && !start) {
                    renderStartTrialDialog();
                    return false;
                }

                eventlog(500857);
                activateReq();
            }
        });

        if (!s4a) {
            node = new MegaButton({
                parentNode: subNode,
                text: l.explore_more_btn,
                componentClassname: 'outline no-active semibold theme-dark-forced',
                onClick: () => rd('mega.io', 'objectstorage', 500858)
            });
        }

        if (!s4a || !u_attr.p) {
            const plansTip = ce('p', infoNode, { class: 'text-md-size nobr' });

            plansTip.append(parseHTML(naPro ? l.s4_recommended_plans : l.s4_supported_plans));
            eventlog(naPro ? 501389 : s4a ? 501455 : 501391);
        }

        node = ce('div', wrapNode, { class: 'illustration' });
        ce('i', node, { class: 's4-icon icon-glass' });

        // Terms
        if (s4a) {
            ce('p', bodyNode, {class: 'terms'}).append(parseHTML(l.s4_activation_terms));
        }
    };

    // Render section content
    const renderActivation = () => {
        const domNode = fmNode.querySelector('.fm-activate-section') || ce(
            'div', fmNode, { class: 'fm-empty-section s4 fm-activate-section hidden' }
        );
        domNode.textContent = '';

        const bodyNode = ce('div', domNode, { class: 'body' });

        renderActivationBanner(bodyNode);

        // Learn more sub-section
        ce('h3', bodyNode).textContent = l.s4_activate_header;
        const wrapNode = ce('div', bodyNode, { class: 'grid border' });
        let node;
        let subNode;

        // Products
        for (const int of integrations) {
            const {name, icon, services: serviceNames} = int;
            const col = ce('div', wrapNode, { class: 'col' });

            subNode = ce('div', col, {class: 'header'});
            ce('img', subNode, {
                alt: name,
                src: `${staticpath}images/mega/icons-3d/${icon}.png`
            });
            ce('span', subNode).textContent = name;

            node = ce('div', col, {class: 'body'});

            for (const srv of serviceNames) {
                const service = services[srv];
                const {name, s4PageEvt, guides, invLogo} = service;

                if (!service) {
                    continue;
                }

                const btn = ce('a', node, {
                    class: 'clickurl',
                    href: `https://help.mega.io/megas4/setup-guides/${guides[0].link}`,
                    target: '_blank'
                });

                ce('img', btn, {
                    alt: name,
                    class: invLogo ? 'invert' : '',
                    src: `${staticpath}images/mega/icons/logos/s4/${srv}.png`
                });
                ce('span', btn).textContent = name;
                ce('i', btn, {class: 'sprite-fm-mono icon-chevron-right-thin-outline'});

                btn.addEventListener('click', () => eventlog(s4PageEvt));
            }
        }

        // More guides
        node = ce('div', bodyNode, {class: 'm-guides'});
        subNode = ce('a', node, {
            class: 'clickurl link',
            href: 'https://help.mega.io/megas4/setup-guides',
            target: '_blank'
        });

        subNode.textContent = l.s4_more_guides;
        subNode.addEventListener('click', () => eventlog(500583));

        // Footer
        node = ce('div', bodyNode, {class: 'footer'});
        ce('span', node).textContent = l.s4_activate_learn_lnk;
        ce('a', node, {
            class: 'clickurl link',
            href: 'https://mega.io/objectstorage',
            target: '_blank'
        }).textContent = l[8742];

        if (!fmconfig.s4actupd) {
            fmconfig.s4actupd = 1;
            node = mega.ui.topmenu.getSubNode('s4');

            if (node && (node = node.querySelector('.indicator'))) {
                node.classList.add('hidden');
            }
        }

        // Init
        node = new PerfectScrollbar(domNode);
        clickURLs();
        if (mega.ui.mInfoPanel) {
            mega.ui.mInfoPanel.hide();
        }
        fileversioning.hide();
        domNode.classList.remove('hidden');
        domNode.scrollTop = 0;
    };

    let trialBanner = null;
    let expBanner = null;
    let revokeChecking = false;

    // Create banner
    const makeBanner = (opts = {}) => {
        const {type, title, message, link, href, onLink, onClose, holder} = opts;
        const parent = holder
            || mega.ui.secondaryNav && mega.ui.secondaryNav.bannerHolder;

        if (!parent) {
            return null;
        }

        const banner = new MegaComponent({
            parentNode: parent,
            prepend: true,
            componentClassname: `banner ${type}`
        });

        ce('i', banner.domNode, {
            class: 'sprite-fm-mono icon-info-thin-outline banner left-icon'
        });

        const box = ce('span', banner.domNode, {class: 'content-box'});
        ce('span', box, {class: 'banner title-text'}).textContent = title;
        ce('span', box, {class: 'banner message-text'}).textContent = message || '';

        if (link) {
            const linkNode = ce('a', box, {class: 'action-link'});
            linkNode.textContent = link;
            // With href it's an internal navigation link; otherwise a plain in-page action
            if (href) {
                linkNode.classList.add('clickurl');
                linkNode.href = href;
                clickURLs();
            }
            if (onLink) {
                linkNode.addEventListener('click', onLink);
            }
        }

        if (onClose) {
            MegaButton.factory({
                parentNode: ce('div', banner.domNode, {class: 'banner end-box'}),
                type: 'icon',
                icon: 'sprite-fm-mono icon-dialog-close',
                componentClassname: 'text-icon'
            }).on('click.closebanner', () => onClose(banner));
        }

        return banner;
    };

    // Remove free-trial countdown banner
    const removeTrialBanner = () => {
        if (trialBanner) {
            trialBanner.domNode.remove();
            trialBanner = null;
        }
    };

    // Render free-trial countdown banner
    const renderTrialBanner = () => {
        if (trialBanner || !trialActive()) {
            return;
        }

        const {start, end} = trialDates();
        const left = trialDaysRemaining();
        const daysLeft = trialDaysLeft();
        const ended = left <= 0;

        if (!ended && +sessionStorage.s4TrialBannerClosed === daysLeft) {
            return;
        }

        let title;
        let message;
        let type = 'success';

        // The first day
        if (start && Date.now() / 1000 - start < 86400) {
            title = l.s4_active_trial_full_hdr.replace('%1', trialDays());
            message = l.s4_active_trial_full_info.replace('%1', time2date(end, 2));
        }
        // Less then 14 days, Less then 3 days, Less then 1 day, Ended
        else {
            type = daysLeft <= 3 ? 'warning' : 'info';
            title = ended
                ? l.s4_exp_trial_hdr
                : daysLeft < 1
                    ? l.s4_active_trial_last_day_hdr
                    : mega.icu.format(l.s4_active_trial_ending_hdr, daysLeft);
            message = ended
                ? l.s4_exp_trial_info
                : daysLeft <= 3
                    ? l.s4_active_trial_ending_info
                    : l.s4_active_trial_mid_info;
        }

        trialBanner = makeBanner({
            type: `${type} s4-trial-banner`,
            title,
            message,
            link: l[433],
            onLink: () => {
                renderExpTrialDialog();
                eventlog(501456);
            },
            // Hide Close btn if trial is ended
            onClose: ended ? undefined : () => {
                sessionStorage.s4TrialBannerClosed = daysLeft;
                removeTrialBanner();
            }
        });
    };

    // Remove free-trial expiry banner
    const removeExpTrialBanner = () => {
        if (expBanner) {
            expBanner.domNode.remove();
            expBanner = null;
        }
    };

    // Render free-trial expiry banner
    const renderExpTrialBanner = () => {
        const upgraded = !!u_attr.s4 || mega.flags.s4a === 1;

        // Rebuild if user upgraded mid-session
        if (expBanner) {
            if (expBanner.upgraded === upgraded) {
                return;
            }
            removeExpTrialBanner();
        }
        else if (fmconfig.s4exptrbn || !trialEnded()) {
            return;
        }

        expBanner = makeBanner({
            type: 'warning s4-exp-trial-banner',
            title: l.s4_exp_trial_hdr,
            message: upgraded ? l.s4_exp_trial_after_upg_bn : l.s4_exp_trial_details_bn,
            link: upgraded ? l.s4_activation_enable : l.s4_upgrade_to_use_lbl,
            onLink: () => {
                eventlog(501457);
                return upgraded ? activateReq() : renderExpTrialDialog();
            },
            onClose: () => {
                fmconfig.s4exptrbn = 1;
                removeExpTrialBanner();
            }
        });
        expBanner.upgraded = upgraded;
    };

    // Ask user to reload page when server revokes a running trial mid-session
    const showRevokeDialog = () => {
        if (!trialRevoked) {
            return;
        }

        onIdle(() => {
            if ($.msgDialog) {
                return;
            }

            msgDialog(
                `confirmation:!^${l[85]}!${l.go_to_cd_label}`,
                '',
                l.s4_exp_trial_hdr,
                l.s4_ended_trial_ask_reload,
                (yes) => {
                    if (yes) {
                        location.replace(`${getBaseUrl()}/fm/s4`);
                    }
                    else {
                        loadSubPage('fm');
                    }
                }
            );
        });
    };

    // Update UI when server revokes a running trial mid-session
    const onTrialRevoked = () => {
        trialRevoked = true;
        removeTrialBanner();
        renderExpTrialBanner();

        if (M.tree.s4) {
            M.buildtree({h: 's4'}, M.buildtree.FORCE_REBUILD);
        }

        // Hide expand button
        const panel = document.querySelector('.js-s4-tree-panel');
        if (panel) {
            const expander = panel.querySelector('.tree-expander');
            const tree = panel.querySelector('.content-panel.s4');

            if (expander) {
                expander.remove();
            }
            if (tree) {
                tree.classList.remove('active');
            }
        }

        if (M.currentrootid === 's4') {
            showRevokeDialog();
        }
    };

    // Check whether the trial was revoked server-side
    if (trialActive() && u_attr.s4) {
        mBroadcaster.addListener('attr:s4', SoonFc(2000, () => {
            if (trialRevoked || revokeChecking) {
                return;
            }
            revokeChecking = true;

            M.getAccountDetails()
                .then((result) => {
                    if (result && !(result.s4 | 0)) {
                        onTrialRevoked();
                    }
                })
                .catch(dump)
                .finally(() => {
                    revokeChecking = false;
                });
        }));
    }

    return freeze({

        get services() {
            return services;
        },

        get integrations() {
            return integrations;
        },

        renderTrialBanner,
        removeTrialBanner,
        renderExpTrialBanner,
        removeExpTrialBanner,
        showRevokeDialog,

        /**
         * Render S4 section...
         * @memberOf s4.main
         */
        async render() {
            if (u_attr.s4) {
                showRevokeDialog();
                if (!('kernel' in s4)) {
                    loadingDialog.show('s4-init(C)');
                    await mBroadcaster.when('s4-init(C)')
                        .finally(() => loadingDialog.hide('s4-init(C)'));
                }
                return s4.ui.renderRoot();
            }

            if (page !== 'fm/s4') {
                return loadSubPage('fm/s4');
            }

            if (!fmNode) {
                return loadSubPage('fm');
            }

            // Render S4 activation page
            renderActivation();
            eventlog(500854);

            // Auto-launch the start-trial dialog when arriving from settings
            if (sessionStorage.s4startTrial) {
                delete sessionStorage.s4startTrial;
                renderStartTrialDialog();
            }

            // Show trial expiry dialog if needed
            if (trialEnded() && !fmconfig.s4exptrdlg) {
                renderExpTrialDialog();
            }
        },

        /**
         * Create the S4 free-trial promo in account settings
         * @param {Object} parentNode Container element to prepend the promo
         * @returns {void}
         * @memberOf s4.main
         */
        renderTrialSettingsInfo(parentNode) {
            if (!parentNode) {
                return;
            }

            const existing = parentNode.querySelector('.s4-trial-info');

            if (existing) {
                existing.remove();
            }

            // Don't show for paid accounts or if trial expired
            if (u_attr.p && !trialActive() || trialEnded()) {
                return;
            }

            const info = ce('div', null, {class: 'extra-info s4-trial-info'});
            const header = ce('div', info, {class: 'header'});
            ce('div', header, {class: 'subtitle-txt'}).textContent = l.ri_s4_tab;

            if (u_attr.s4) {
                const {start, end} = trialDates();
                const left = trialDaysRemaining();
                const daysLeft = trialDaysLeft();

                const hr = '\u00B7';
                let label = l.s4_trial_ended_lbl;
                if (daysLeft >= 1) {
                    label = mega.icu.format(l[16284], daysLeft);
                }
                else if (left > 0) {
                    label = l.less_a_day_left;
                }

                ce('div', header, {class: 'info-badge'})
                    .textContent = `${l.s4_x_days_trial.replace('%1', trialDays())} ${hr} ${label}`;

                const started = l.s4_trial_started_status.replace('%1', time2date(start, 2));
                const ended = (left > 0 ? l.s4_trial_ends_status : l.s4_trial_ended_status)
                    .replace('%1', time2date(end, 2));

                ce('p', info).textContent = `${started} ${hr} ${ended}`;

                const linkNode = ce('a', ce('div', info));

                linkNode.textContent = left > 0 ? l.s4_manage_in_settings_lbl : l[433];
                linkNode.addEventListener('click', () => {
                    eventlog(left > 0 ? 501458 : 501459);
                    loadSubPage(left > 0 ? 'fm/account/s4' :  'pro');
                });
            }
            else {
                ce('div', header, {class: 'info-badge'}).textContent = l.s4_trial_available_status;
                ce('p', info).textContent = l.s4_trial_available_info.replace('%1', trialDays());

                const startBtn = ce('button', ce('div', info), {class: 'mega-button'});
                ce('span', startBtn).textContent = l.start_free_trial;

                // Open the S4 section and auto-launch the start-trial dialog there
                startBtn.addEventListener('click', () => {
                    eventlog(501460);
                    sessionStorage.s4startTrial = 1;
                    loadSubPage('fm/s4');
                });
            }

            parentNode.prepend(info);
        },

        /**
         * Show trial-expired banner on the propay page
         * @param {Object} afterNode The lement to insert the banner after
         * @returns {void}
         * @memberOf s4.main
         */
        renderExpiredPropayBanner(afterNode) {
            if (!afterNode || !self.u_attr || !trialEnded()) {
                return;
            }

            const existing = afterNode.parentNode.querySelector('.s4-exp-propay-banner');
            if (existing) {
                existing.remove();
            }

            const holder = ce('div', null, {class: 'propay-banner s4-exp-propay-banner'});
            afterNode.after(holder);

            makeBanner({
                type: 'error',
                title: l.s4_exp_trial_hdr,
                message: l.s4_exp_trial_info,
                holder
            });
        },

        /**
         * Render S4 endpoints in any section
         * @returns {void}
         */
        renderEndpoints(parentNode) {
            if (!parentNode) {
                return false;
            }

            const tableNode = parentNode.querySelector('.js-endpoints-table');
            const tipsNode = parentNode.querySelector('.js-endpoints-desc');
            let rowNode = null;

            if (!tableNode || !tipsNode) {
                return false;
            }

            tableNode.textContent = '';
            tipsNode.textContent = '';

            // Create table header
            rowNode = ce('tr', tableNode);
            ce('th', rowNode).textContent = l[17818];
            ce('th', rowNode).textContent = l.region_header;
            ce('th', rowNode).textContent = l.s4_endpoint_header;
            ce('th', rowNode);

            // Create enpoint rows
            for (const {region, location, host} of s4.endpoints) {
                let subNode = null;

                // Create table header
                rowNode = ce('tr', tableNode);
                ce('td', rowNode).textContent = location;
                ce('td', rowNode).textContent = region;
                ce('td', rowNode).textContent = host;
                subNode = ce('td', rowNode);

                // Create copy to clipboard button
                subNode = ce('button', subNode, {
                    'class': 'mega-button small action copy'
                });
                ce('i', subNode, {class: 'sprite-fm-mono icon-copy'});

                subNode.addEventListener('click', () => {
                    if ($.dialog === 's4-managed-setup') {
                        // Copy endpoints btn evt
                        eventlog(500582, JSON.stringify([region]));
                    }

                    copyToClipboard(host, l.s4_endpoint_copied, 'hidden');
                });
            }

            // Fill URL examples in the tips
            ce('li', tipsNode).append(parseHTML(l.s4_s3_prefix_usage));
            ce('li', tipsNode).append(parseHTML(
                l.s4_iam_prefix_usage.replace('%1', s4.endpoints[0].iamHost)
            ));
        },
    });
});
