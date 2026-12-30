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
import Clutter from 'gi://Clutter';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

import { Settings } from '../SettingsManager.js';
import { setBoxVertical } from '../Utils.js';
import { visualLeaves } from './TrayManager.js';
import { CONTENT_INSET, createPreview, fitPreview } from './TraySlots.js';
import { createScroller, setScrollFade, slideFrom } from '../../ui/shared/GridMotion.js';


const ROW_FADE_MS = 200;

export function createIconButton(iconName, accessibleName) {
    return new St.Button({
        child: new St.Icon({ icon_name: iconName, icon_size: 14 }),
        style_class: 'dhruva-tray-button',
        accessible_name: accessibleName,
        can_focus: false,
        track_hover: true,
        y_align: Clutter.ActorAlign.CENTER,
    });
}

export function createTextButton(text, extraClass = '') {
    return new St.Button({
        label: text,
        style_class: `dhruva-tray-button dhruva-tray-text-button ${extraClass}`,
        can_focus: false,
        track_hover: true,
    });
}

export class TrayManageView {
    constructor({ slots, trayManager }) {
        this._slots = slots;
        this._trayManager = trayManager;
        this._rows = new Map();
        this._trayNames = [];
        this._previews = [];
        this._height = 0;

        this._viewport = new St.BoxLayout({ style_class: 'dhruva-tray-content', x_expand: true });
        setBoxVertical(this._viewport, true);
        this._scroller = createScroller(this._viewport);
        this._scroller.x_align = Clutter.ActorAlign.FILL;

        this.actor = new St.BoxLayout({ style_class: 'dhruva-tray-content', x_expand: true });
        setBoxVertical(this.actor, true);
        this.actor.add_child(this._scroller);
        this.actor.add_child(this._buildFooter());
    }

    isDragging() {
        return false;
    }

    setMaxHeight(maxHeight) {
        const [, total] = this.actor.get_preferred_height(-1);
        const [, scroller] = this._scroller.get_preferred_height(-1);
        const [, natural] = this._viewport.get_preferred_height(-1);
        const available = maxHeight - (total - scroller);
        const height = Math.min(natural, available);
        if (this._height === height) return;
        this._height = height;
        setScrollFade(this._scroller, natural > available);
        this._scroller.set_height(height);
    }

    sync() {
        this._previews.forEach(fitPreview);
        this._trayNames.forEach(name => this._alignToStart(this._slots.get(name)));
    }

    refresh({ tray, panel }) {
        const before = this._rowTops();
        this._detachSlots();
        this._viewport.destroy_all_children();
        this._rows.clear();
        this._previews = [];
        this._trayNames = tray.map(({ name }) => name);

        this._addSection('@tray', _('In tray'), tray, _('No icons in the tray'), ({ name }) => this._buildRow(
            this._slots.get(name), 'view-pin-symbolic', _('Show on panel'), () => this._trayManager.moveToPanel(name)));
        this._addSection('@panel', _('On panel'), panel, _('Nothing on the panel'), ({ name, actor }) => {
            const preview = createPreview(actor);
            this._previews.push(preview);
            return this._buildRow(preview, 'go-down-symbolic', _('Move to tray'), () => this._trayManager.moveToTray(name));
        });
        if (before.size > 0) this._animateFrom(before);
    }

    _rowTops() {
        return new Map([...this._rows].map(([key, row]) => {
            const [, top] = row.get_transformed_position();
            return [key, top];
        }));
    }

    _animateFrom(before) {
        const [, scrollTop] = this._viewport.get_transformed_position();
        this._viewport.get_allocation_box();
        const drift = this._viewport.get_transformed_position()[1] - scrollTop;
        const after = this._rowTops();
        this._rows.forEach((row, key) => {
            if (before.has(key)) {
                slideFrom(row, 0, before.get(key) + drift - after.get(key));
                return;
            }
            row.opacity = 0;
            row.ease({ opacity: 255, duration: ROW_FADE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
        });
    }

    _addSection(key, title, items, emptyText, buildRow) {
        const section = new St.BoxLayout({ style_class: 'dhruva-tray-section' });
        setBoxVertical(section, true);
        const heading = new St.Label({ text: title.toUpperCase(), style_class: 'dhruva-tray-section-title' });
        section.add_child(heading);
        this._rows.set(key, heading);

        if (items.length === 0) {
            const emptyLabel = new St.Label({ text: emptyText, style_class: 'dhruva-tray-empty', x_align: Clutter.ActorAlign.CENTER });
            section.add_child(emptyLabel);
            this._rows.set(`${key}-empty`, emptyLabel);
        }
        for (const item of items) {
            const row = buildRow(item);
            section.add_child(row);
            this._rows.set(item.name, row);
        }
        this._viewport.add_child(section);
    }

    _buildRow(iconActor, actionIcon, actionName, onAction) {
        const row = new St.BoxLayout({ style_class: 'dhruva-tray-row', reactive: true, track_hover: true, x_expand: true });
        const button = createIconButton(actionIcon, actionName);
        button.connectObject('clicked', onAction, this);
        row.add_child(iconActor);
        row.add_child(new St.Widget({ x_expand: true }));
        row.add_child(button);
        return row;
    }

    _buildFooter() {
        const footer = new St.BoxLayout({ style_class: 'dhruva-tray-footer', x_expand: true });
        footer.add_child(new St.Label({
            text: _('Wide applets get their own row in the tray'),
            style_class: 'dhruva-tray-note',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        }));
        const resetButton = createTextButton(_('Reset'));
        resetButton.connectObject('clicked', () => this._trayManager.resetToDefaults(), this);
        footer.add_child(resetButton);
        return footer;
    }

    _alignToStart(slot) {
        const lefts = visualLeaves(slot.get_first_child()).map(leaf => leaf.get_transformed_position()[0]).filter(Number.isFinite);
        if (lefts.length === 0) return;
        const [slotX] = slot.get_transformed_position();
        const shift = Math.round(slotX + CONTENT_INSET * Settings.uiScale - Math.min(...lefts));
        if (slot.translation_x !== shift) slot.translation_x = shift;
    }

    _detachSlots() {
        for (const name of this._trayNames) {
            const row = this._rows.get(name);
            row.remove_child(row.get_first_child());
        }
    }

    destroy() {
        this._detachSlots();
        this._rows.clear();
        this._previews = [];
        this.actor.destroy();
    }
}
