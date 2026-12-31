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

import { Settings } from '../SettingsManager.js';
import { HYBRID_PANEL_CONFIG } from '../PanelConfig.js';
import { visualLeaves } from './TrayManager.js';
import { NativeActorState, watchTrayIconSize } from './NativeActorState.js';
import { hookPopupGap, unhookPopupGap } from './PopupGap.js';


const WIDE_ITEM_MAX_WIDTH = 240;

export const CONTENT_INSET = 6;

const ARROW_SIDES = { BOTTOM: St.Side.BOTTOM, TOP: St.Side.TOP, LEFT: St.Side.LEFT, RIGHT: St.Side.RIGHT };

function makeTreeInert(state, actor) {
    state.set(actor, { reactive: false, can_focus: false });
    for (const child of actor.get_children()) makeTreeInert(state, child);
}

// Size the actual pixmap as well as the themed icon so both fit the same grid.
function compactTree(state, actor, iconSize) {
    state.set(actor, { x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER });
    if ('icon_size' in actor) {
        const size = iconSize ?? HYBRID_PANEL_CONFIG.TRAY_ICON_SIZE;
        state.set(actor, { icon_size: size });
        if (iconSize) state.setSize(actor, size, size);
        state.setStyle(actor, `icon-size: ${size}px; width: ${size}px; height: ${size}px;`);
    } else if (iconSize && actor.has_style_class_name?.('panel-button')) {
        state.setStyle(actor, 'padding: 0; margin: 0; min-width: 0; min-height: 0;');
    } else if ('clutter_text' in actor) {
        state.setStyle(actor, `font-size: ${HYBRID_PANEL_CONFIG.TRAY_LABEL_FONT_SIZE}px;`);
    }
    for (const child of actor.get_children()) compactTree(state, child, iconSize);
}

export function createSlot(isIconLike) {
    const size = HYBRID_PANEL_CONFIG.TRAY_BUTTON_SIZE * Settings.uiScale;
    const slot = new St.Widget({ layout_manager: new Clutter.BinLayout(), height: size });
    if (isIconLike) {
        slot.width = size;
    } else {
        slot.clip_to_allocation = true;
        slot.style = `max-width: ${WIDE_ITEM_MAX_WIDTH}px;`;
    }
    return slot;
}

export function createPreview(source) {
    const slot = new St.Widget({
        layout_manager: new Clutter.FixedLayout(),
        clip_to_allocation: true,
        height: HYBRID_PANEL_CONFIG.TRAY_BUTTON_SIZE * Settings.uiScale,
    });
    slot.add_child(new Clutter.Clone({ source }));
    return slot;
}

export function fitPreview(slot) {
    const clone = slot.get_first_child();
    const { source } = clone;
    const [sourceX] = source.get_transformed_position();
    const spans = visualLeaves(source).map(leaf => {
        const start = leaf.get_transformed_position()[0] - sourceX;
        return [start, start + leaf.get_transformed_size()[0]];
    });
    if (spans.length === 0 || spans.flat().some(edge => !Number.isFinite(edge))) return;

    const inset = CONTENT_INSET * Settings.uiScale;
    const start = Math.min(...spans.map(([left]) => left));
    const end = Math.max(...spans.map(([, right]) => right));
    const width = Math.min(Math.round(end - start + inset * 2), WIDE_ITEM_MAX_WIDTH * Settings.uiScale);
    const x = Math.round(inset - start);
    const y = Math.round((slot.height - source.height) / 2);
    if (slot.width !== width) slot.width = width;
    if (clone.x !== x || clone.y !== y) clone.set_position(x, y);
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

    // Reuse the slot when the user adjusts the sliders with the popup open.
    adopt(entries) {
        const size = this._dockUI.settings.get_int('tray-icon-size');
        for (const entry of entries) {
            if (!this._slots.has(entry.name)) this._slots.set(entry.name, this._adopt(entry));
            const record = this._slots.get(entry.name);
            if (record.size === size) continue;
            record.size = size;
            compactTree(record.state, entry.actor, entry.isIconLike ? size : null);
            if (entry.isIconLike) record.slot.set_size(size * Settings.uiScale, size * Settings.uiScale);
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
        watchTrayIconSize(state, entry, this._dockUI.settings);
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
