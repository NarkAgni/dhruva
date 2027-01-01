/*
* Dhruva GNOME Extension
* Copyright (C) 2026 NarkAgni
*
* This program is free software: you can redistribute it and/or modify
* it under the terms of the GNU General Public License as published by
* the Free Software Foundation, either version 3 of the License, or
* any later version.
*
* This program is distributed in the hope that it will be useful,
* but WITHOUT ANY WARRANTY; without even the implied warranty of
* MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
* GNU General Public License for more details.
*
* You should have received a copy of the GNU General Public License
* along with this program. If not, see <https://www.gnu.org/licenses/>.
*/


import St from 'gi://St';
import Pango from 'gi://Pango';
import Clutter from 'gi://Clutter';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

import { HoverHint } from './HoverHint.js';
import { setBoxVertical } from '../../core/Utils.js';


const DEFAULT_COLUMNS = 5;
const HINT_DELAY_MS = 450;
const PRIVATE_ACTION = /private|incognito/i;
const DEFAULT_ACTION_ICON = 'system-run-symbolic';
const ACTION_ICONS = [
    [PRIVATE_ACTION, 'view-conceal-symbolic'],
    [/window/i, 'window-new-symbolic'],
    [/tab/i, 'tab-new-symbolic'],
    [/document/i, 'document-new-symbolic'],
    [/profile|contact/i, 'avatar-default-symbolic'],
    [/preference|setting|config/i, 'preferences-system-symbolic'],
    [/compose|mail/i, 'mail-message-new-symbolic'],
    [/capture|screenshot/i, 'camera-photo-symbolic'],
    [/quit|exit/i, 'application-exit-symbolic'],
    [/play|pause/i, 'media-playback-start-symbolic'],
    [/next/i, 'media-skip-forward-symbolic'],
    [/previous/i, 'media-skip-backward-symbolic']
];

export function iconForAppAction(actionId) {
    const match = ACTION_ICONS.find(([pattern]) => pattern.test(actionId));
    return match ? match[1] : DEFAULT_ACTION_ICON;
}

export function shortActionName(actionId, name) {
    return PRIVATE_ACTION.test(actionId) ? _('Private') : name;
}

export function setTileOpen(button, isOpen) {
    if (isOpen) button.add_style_class_name('open');
    else button.remove_style_class_name('open');
}

export class ActionBar {
    constructor(panel, hintLayer, { columns = DEFAULT_COLUMNS, tileWidth = -1 } = {}) {
        this._columns = columns;
        this._tileWidth = tileWidth;
        this._hint = new HoverHint(hintLayer, HINT_DELAY_MS);
        this._buttons = [];
        this._rows = new St.BoxLayout({ style_class: 'dhruva-action-bar', x_align: Clutter.ActorAlign.CENTER });
        setBoxVertical(this._rows, true);
        panel.add_child(this._rows);
        this._rows.connectObject('destroy', () => this._hint.destroy(), this._rows);
    }

    add(text, fullText, iconName, onClick, isDestructive = false) {
        const label = new St.Label({ text, style_class: 'dhruva-action-tile-label', x_align: Clutter.ActorAlign.CENTER });
        label.clutter_text.set({
            ellipsize: Pango.EllipsizeMode.END
        });

        const content = new St.BoxLayout({ style_class: 'dhruva-action-tile-content', y_expand: true, y_align: Clutter.ActorAlign.START });
        setBoxVertical(content, true);
        content.add_child(new St.Icon({ icon_name: iconName, style_class: 'dhruva-action-tile-icon', x_align: Clutter.ActorAlign.CENTER }));
        content.add_child(label);

        const button = new St.Button({
            style_class: 'dhruva-action-tile',
            width: this._tileWidth,
            y_align: Clutter.ActorAlign.FILL,
            accessible_name: fullText,
            track_hover: true,
            child: content
        });
        if (isDestructive) button.add_style_class_name('destructive');
        button.connectObject('clicked', () => {
            this._hint.hide();
            onClick();
        }, button);
        button.fullText = fullText;
        button.isListed = true;
        button.connectObject('notify::hover', () => this._onHover(button, label), button);
        this._buttons.push(button);
        return button;
    }

    _onHover(button, label) {
        const isShortened = button.fullText !== label.text || label.clutter_text.get_layout().is_ellipsized();
        if (button.hover && isShortened && !button.has_style_class_name('open')) this._hint.schedule(button, button.fullText);
        else this._hint.hide();
    }

    layout() {
        this._buttons.forEach(button => {
            const row = button.get_parent();
            if (row) row.remove_child(button);
        });
        this._rows.destroy_all_children();

        const shown = this._buttons.filter(button => button.isListed);
        const rowCount = Math.max(1, Math.ceil(shown.length / this._columns));
        const columns = Math.ceil(shown.length / rowCount);
        for (let start = 0; start < shown.length; start += columns) {
            const row = new St.BoxLayout({ style_class: 'dhruva-action-bar-row', x_align: Clutter.ActorAlign.CENTER });
            setBoxVertical(row, false);
            shown.slice(start, start + columns).forEach(button => row.add_child(button));
            this._rows.add_child(row);
        }
    }
}
