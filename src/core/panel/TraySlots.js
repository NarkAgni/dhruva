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
import GObject from 'gi://GObject';
import Clutter from 'gi://Clutter';

import { isActorAlive } from '../Utils.js';
import { Settings } from '../SettingsManager.js';
import { visualLeaves } from './TrayManager.js';
import { TRAY_CELL, TRAY_COLUMNS, TRAY_GAP } from './TrayLayout.js';
import { NativeActorState } from './NativeActorState.js';
import { hookPopupGap, unhookPopupGap } from './PopupGap.js';


const ICON_SIZE = 24;
const WIDE_ICON_SIZE = 18;
const LABEL_SIZE = 13;
const CONTENT_INSET = 9;
const WIDE_CONTENT_WIDTH = TRAY_COLUMNS * (TRAY_CELL + TRAY_GAP) - TRAY_GAP - 2 * CONTENT_INSET;

const ARROW_SIDES = { BOTTOM: St.Side.BOTTOM, TOP: St.Side.TOP, LEFT: St.Side.LEFT, RIGHT: St.Side.RIGHT };

function makeTreeInert(state, actor) {
    state.set(actor, { reactive: false, can_focus: false });
    for (const child of actor.get_children()) makeTreeInert(state, child);
}

function compactTree(state, actor, iconSize) {
    state.set(actor, { x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER });
    if ('icon_size' in actor) {
        state.set(actor, { icon_size: iconSize });
        state.setStyle(actor, `icon-size: ${iconSize}px; width: ${iconSize}px; height: ${iconSize}px;`);
    } else if ('clutter_text' in actor) {
        state.setStyle(actor, `font-size: ${LABEL_SIZE}px; margin-left: 4px;`);
    }
    for (const child of actor.get_children()) compactTree(state, child, iconSize);
}

function createSlot(isIconLike) {
    const size = TRAY_CELL * Settings.uiScale;
    const slot = new St.Widget({
        layout_manager: new Clutter.BinLayout(),
        height: size,
        x_align: Clutter.ActorAlign.CENTER,
        y_align: Clutter.ActorAlign.CENTER,
    });
    if (isIconLike) {
        slot.width = size;
    } else {
        slot.clip_to_allocation = true;
        slot.style = `max-width: ${WIDE_CONTENT_WIDTH}px;`;
    }
    return slot;
}

export function slotWidth(slot) {
    const [, natural] = slot.get_preferred_width(-1);
    return natural + 2 * CONTENT_INSET * Settings.uiScale;
}

export class PanelPreview {
    constructor({ actor, isIconLike }) {
        this._source = actor;
        const size = TRAY_CELL * Settings.uiScale;
        this.actor = new St.Widget({
            layout_manager: new Clutter.FixedLayout(),
            clip_to_allocation: true,
            width: size,
            height: size,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        const leaves = visualLeaves(actor);
        this._leaf = isIconLike && leaves.length === 1 && 'icon_size' in leaves[0] ? leaves[0] : null;
        this._copy = this._leaf ? this._copyIcon(size) : new Clutter.Clone({ source: actor });
        this.actor.add_child(this._copy);
    }

    _copyIcon(size) {
        const icon = new St.Icon({ icon_size: ICON_SIZE, opacity: this._leaf.opacity });
        this._leaf.bind_property('gicon', icon, 'gicon', GObject.BindingFlags.SYNC_CREATE);
        const offset = Math.round((size - ICON_SIZE * Settings.uiScale) / 2);
        icon.set_position(offset, offset);
        return icon;
    }

    get width() {
        return this.actor.width + 2 * CONTENT_INSET * Settings.uiScale;
    }

    sync() {
        if (!isActorAlive(this._source) || !this._source.get_stage()) return;
        if (this._leaf) this._syncColor();
        else this._fit();
    }

    _syncColor() {
        if (!isActorAlive(this._leaf) || !this._leaf.get_stage()) return;
        const { red, green, blue, alpha } = this._leaf.get_theme_node().get_foreground_color();
        const style = `color: rgba(${red}, ${green}, ${blue}, ${alpha / 255});`;
        if (this._copy.style !== style) this._copy.style = style;
    }

    _fit() {
        const [sourceX] = this._source.get_transformed_position();
        const spans = visualLeaves(this._source).map(leaf => {
            const start = leaf.get_transformed_position()[0] - sourceX;
            return [start, start + leaf.get_transformed_size()[0]];
        });
        if (spans.length === 0 || spans.flat().some(edge => !Number.isFinite(edge))) return;

        const start = Math.min(...spans.map(([left]) => left));
        const end = Math.max(...spans.map(([, right]) => right));
        const width = Math.min(Math.round(end - start), WIDE_CONTENT_WIDTH * Settings.uiScale);
        const x = Math.round(-start);
        const y = Math.round((this.actor.height - this._source.height) / 2);
        if (this.actor.width !== width) this.actor.width = width;
        if (this._copy.x !== x || this._copy.y !== y) this._copy.set_position(x, y);
    }
}

export class TraySlots {
    constructor(dockUI, popupAnchor) {
        this._dockUI = dockUI;
        this._popupAnchor = popupAnchor;
        this._slots = new Map();
    }

    get(name) {
        return this._slots.get(name).slot;
    }

    releaseMissing(entries) {
        const isWanted = ({ entry }) => entries.some(({ actor, isIconLike }) => actor === entry.actor && isIconLike === entry.isIconLike);
        for (const [name, record] of [...this._slots].reverse()) {
            if (!isWanted(record)) this._release(name, record);
        }
    }

    adopt(entries) {
        for (const entry of entries) {
            if (!this._slots.has(entry.name)) this._slots.set(entry.name, this._adopt(entry));
        }
    }

    _adopt(entry) {
        const { actor, indicator: { menu }, isIconLike } = entry;
        const state = new NativeActorState();
        const parent = actor.get_parent();
        if (parent) {
            state.rememberPlace(actor);
            parent.remove_child(actor);
        }
        compactTree(state, actor, isIconLike ? ICON_SIZE : WIDE_ICON_SIZE);
        makeTreeInert(state, actor);
        state.set(actor, { visible: true, opacity: 255 });
        const isHooked = Boolean(menu && menu._boxPointer);
        if (isHooked) {
            state.setArrowSide(menu._boxPointer, ARROW_SIDES[this._dockUI.dockPosition]);
            hookPopupGap(this._dockUI, menu, false, this._popupAnchor);
        }
        const slot = createSlot(isIconLike);
        slot.add_child(actor);
        return { entry, slot, state, menu: isHooked ? menu : null };
    }

    _release(name, { slot, state, menu }) {
        this._slots.delete(name);
        if (menu) unhookPopupGap(menu);
        state.restore();
        slot.destroy();
    }

    destroy() {
        this.releaseMissing([]);
    }
}
