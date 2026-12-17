import React from 'react';
import AbstractGenericMessage from '../abstractGenericMessage.jsx';
import { Avatar, ContactAwareName, ContactFingerprint, ContactPresence, ContactVerified } from '../../contacts.jsx';
import { Dropdown, DropdownItem } from '../../../../ui/dropdowns.jsx';
import { Button } from '../../../../ui/buttons.jsx';
import { Emoji } from '../../../../ui/utils.jsx';

export default class Contact extends AbstractGenericMessage {
    DIALOG = {
        ADDED: addedEmail =>
            // `Contact invited`
            // `The user has been invited and will appear in your contact list once accepted.`
            msgDialog('info', l[150], l[5898].replace('[X]', escapeHTML(addedEmail))),
        DUPLICATE: () =>
            // `Invite already sent, waiting for response.`
            msgDialog('warningb', '', l[17545])
    };

    haveMoreContactListeners() {
        const { message } = this.props;
        const textContents = message.textContents.substring(2, message.textContents.length);
        const attachmentMeta = JSON.parse(textContents);
        if (!attachmentMeta) {
            return false;
        }

        const contacts = attachmentMeta.map(v => v.u);
        return contacts.length ? contacts : false;
    }

    _doAddContact(contactEmail) {
        return M.inviteContact(M.u[u_handle] ? M.u[u_handle].m : u_attr.email, contactEmail);
    }

    async _handleAddContact(handle, cardEmail) {
        // the card's e-mail is sender-supplied, prefer the one the API has for this user
        let contactEmail = await M.syncContactEmail(handle, true).catch(nop);

        if (!contactEmail) {
            // not known to us: only invite the card's address if the API maps it to the card's user
            const owner = await api.req({ a: 'uk', u: cardEmail }).then(({ result }) => result.u).catch(nop);
            if (owner !== handle) {
                return msgDialog('warninga', '', l.invalid_invitation_sent);
            }
            contactEmail = cardEmail;
        }

        // Anonymous view -> no `M.opc` available for this state; invoke directly contact request.
        // Render the resulting message dialog (`The user has been invited [...]` or `Invite already sent [...]`)
        // based on the actual API response.
        if (this.props.chatRoom?.isAnonymous()) {
            return this._doAddContact(contactEmail)
                .then(addedEmail => this.DIALOG.ADDED(addedEmail))
                .catch(this.DIALOG.DUPLICATE);
        }

        return (
            // Look into if contact request was already sent (`M.opc`) before invoking API request.
            Object.values(M.opc).some(opc => opc.m === contactEmail) ?
                this.DIALOG.DUPLICATE() :
                this._doAddContact(contactEmail)
                    .then(addedEmail => this.DIALOG.ADDED(addedEmail))
        );
    }

    _getContactAvatar(contact, className) {
        return (
            <Avatar
                className={`avatar-wrapper ${className}`}
                contact={M.u[contact.u]}
                chatRoom={this.props.chatRoom}
            />
        );
    }

    _getContactDeleteButton(message) {
        if (message.isEditable()) {
            return (
                <>
                    <hr/>
                    <DropdownItem
                        icon="sprite-fm-mono icon-dialog-close"
                        label={l[83] /* `Remove` */}
                        onClick={e => this.props.onDelete(e, message)}
                    />
                </>
            );
        }
    }

    _getContactCard(message, contact, contactEmail) {
        const HAS_RELATIONSHIP = M.u[contact.u].c === 1;
        let name = <ContactAwareName emoji={true} contact={M.u[contact.u]} />;
        const { chatRoom } = this.props;
        const isAnonView = chatRoom.isAnonymous();
        if (megaChat.FORCE_EMAIL_LOADING) {
            name += "(" + contact.m + ")";
        }

        return (
            <Button
                ref={ref => {
                    this.buttonRef = ref;
                }}
                className="tiny-button"
                icon="tiny-icon icons-sprite grey-dots">
                <Dropdown
                    className="white-context-menu shared-contact-dropdown"
                    noArrow={true}
                    positionMy="left bottom"
                    positionAt="right bottom"
                    horizOffset={4}>
                    <div className="dropdown-avatar rounded">
                        {this._getContactAvatar(contact, 'context-avatar')}
                        {isAnonView ?
                            <div className="dropdown-user-name" /> :
                            <div className="dropdown-user-name">
                                <div className="name">
                                    {HAS_RELATIONSHIP && (
                                        // Contact is present within the contact list,
                                        // i.e. contact relationship already established
                                        this.isLoadingContactInfo() ? <em className="contact-name-loading"/> : name
                                    )}
                                    {!HAS_RELATIONSHIP && name}
                                    <ContactPresence className="small" contact={contact} />
                                </div>
                                <div className="email">
                                    {M.u[contact.u].m}
                                </div>
                            </div>}
                    </div>
                    <ContactFingerprint contact={M.u[contact.u]} />

                    {HAS_RELATIONSHIP && (
                        <>
                            <DropdownItem
                                icon="sprite-fm-mono icon-user-filled"
                                label={l[5868] /* `View profile` */}
                                onClick={() => {
                                    loadSubPage("fm/chat/contacts/" + contact.u);
                                    mBroadcaster.sendMessage('contact:open');
                                }}
                            />
                            <hr/>
                            <DropdownItem
                                icon="sprite-fm-mono icon-chat-filled"
                                label={l[8632] /* `Start new chat` */}
                                onClick={() => {
                                    loadSubPage("fm/chat/p/" + contact.u);
                                    mBroadcaster.sendMessage('chat:open');
                                }}
                            />
                        </>
                    )}

                    {u_type && u_type > 2 && contact.u !== u_handle && !HAS_RELATIONSHIP && !is_eplusplus && (
                        <DropdownItem
                            icon="sprite-fm-mono icon-add"
                            label={l[71] /* `Add contact` */}
                            onClick={() => this._handleAddContact(contact.u, contactEmail)}
                        />
                    )}

                    {this._getContactDeleteButton(message)}
                </Dropdown>
            </Button>
        );
    }

    getContents() {
        const { message, chatRoom } = this.props;
        const textContents = message.textContents.substr(2, message.textContents.length);
        const attachmentMeta = JSON.parse(textContents);
        const isAnonView = chatRoom.isAnonymous();

        if (!attachmentMeta) {
            return console.error(`Message w/ type: ${message.type} -- no attachment meta defined. Message: ${message}`);
        }

        let contacts = [];

        attachmentMeta.forEach((v) => {
            const contact = M.u && v.u in M.u && M.u[v.u].m ? M.u[v.u] : v;
            const contactEmail = contact.email ? contact.email : contact.m;

            // never cache the sender-supplied e-mail or name as this user's, load the real name instead
            if (!M.u[contact.u]) {
                M.u.set(contact.u, new MegaDataObject(MEGA_USER_STRUCT, {
                    'u': contact.u,
                    'name': '',
                    'm': '',
                    'c': undefined
                }));
                M.syncUsersFullname(contact.u).catch(dump);
            }

            contacts = [
                ...contacts,
                <div key={contact.u}>
                    {isAnonView ?
                        <div className="message shared-info" /> :
                        <div className="message shared-info">
                            <div
                                className="message data-title selectable-txt"
                                onClick={this.buttonRef?.onClick}>
                                <Emoji>{M.getNameByHandle(contact.u)}</Emoji>
                            </div>
                            {M.u[contact.u] ?
                                <ContactVerified className="right-align" contact={M.u[contact.u]}/> :
                                null
                            }
                            {/* only an address we know is this user's, not the one the card claims */}
                            <div className="user-card-email selectable-txt">{M.u[contact.u].m}</div>
                        </div>
                    }
                    <div className="message shared-data">
                        <div className="data-block-view semi-big">
                            {
                                M.u[contact.u] ?
                                    <ContactPresence className="small" contact={M.u[contact.u]} /> :
                                    null
                            }
                            {this._getContactCard(message, contact, contactEmail)}
                            {this._getContactAvatar(contact, 'medium-avatar')}
                        </div>
                        <div className="clear" />
                    </div>
                </div>
            ];
        });

        return (
            <div className="message shared-block">
                {contacts}
            </div>
        );
    }
}
