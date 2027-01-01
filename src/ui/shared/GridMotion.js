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
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { Settings } from '../../core/SettingsManager.js';


const MOVE_MS = 220;
const ENTER_MS = 260;
const EXIT_MS = 160;
const FLIGHT_MS = 220;
const SMALL_SCALE = 0.3;
const SCROLL_FADE = 24;
const SCROLL_EDGE = 28;
const SCROLL_STEP = 14;
const CELL_PADDING = 12;
const CELL_GAP = 4;
const MIN_CELL_SIZE = 62;
const MIN_ICON_SIZE = 42;

export const POPUP_COLUMNS = 5;
export const NAME_DELAY_MS = 200;


export function popupCellMetrics() {
    const scale = Settings.uiScale;
    const icon = Math.max(Settings.iconSize, MIN_ICON_SIZE * scale);
    return { icon, cell: Math.max(icon + CELL_PADDING * scale, MIN_CELL_SIZE * scale), gap: CELL_GAP * scale };
}


export function isSameOrder(a, b) {
    return a.length === b.length && a.every((key, i) => key === b[i]);
}

export function moveInOrder(order, key, index) {
    const next = order.filter(other => other !== key);
    next.splice(index, 0, key);
    return next;
}

export function centerOf(actor) {
    const [x, y] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    return { x: x + width / 2, y: y + height / 2 };
}

export function isNearActor(actor, x, y, margin) {
    const [left, top] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    return x >= left - margin && x <= left + width + margin && y >= top - margin && y <= top + height + margin;
}

export function gridIndexAt(grid, x, y, pitchX, pitchY, columns, count) {
    const [, localX, localY] = grid.transform_stage_point(x, y);
    const column = Math.max(0, Math.min(columns - 1, Math.floor(localX / pitchX)));
    const lastRow = Math.floor((count - 1) / columns);
    const row = Math.max(0, Math.min(lastRow, Math.floor(localY / pitchY)));
    return Math.min(count - 1, row * columns + column);
}

export function createScroller(viewport) {
    const scroller = new St.ScrollView({
        x_align: Clutter.ActorAlign.CENTER,
        hscrollbar_policy: St.PolicyType.NEVER,
        vscrollbar_policy: St.PolicyType.EXTERNAL
    });
    scroller.add_child(viewport);
    return scroller;
}

export function scrollAdjustment(scroller) {
    return scroller.vadjustment || scroller.get_vscroll_bar().get_adjustment();
}

export function scrollAtEdge(scroller, y) {
    const [, top] = scroller.get_transformed_position();
    const [, height] = scroller.get_transformed_size();
    const edge = SCROLL_EDGE * Settings.uiScale;
    const adjustment = scrollAdjustment(scroller);
    const before = adjustment.value;
    if (y < top + edge) adjustment.value -= SCROLL_STEP;
    else if (y > top + height - edge) adjustment.value += SCROLL_STEP;
    return adjustment.value !== before;
}

export function setScrollFade(scroller, isScrollable) {
    scroller.style = isScrollable ? `-st-vfade-offset: ${SCROLL_FADE}px;` : '';
}

export function slideFrom(actor, dx, dy) {
    const startX = actor.translation_x + dx;
    const startY = actor.translation_y + dy;
    actor.remove_transition('translation-x');
    actor.remove_transition('translation-y');
    actor.translation_x = startX;
    actor.translation_y = startY;
    actor.ease({ translation_x: 0, translation_y: 0, duration: MOVE_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC });
}

export function moveToSlot(actor, slot, shift = 0) {
    const from = actor._slot;
    actor._slot = slot;
    if (!from) {
        actor.set_position(slot.x, slot.y);
        return;
    }

    const dx = from.x - slot.x + shift;
    const dy = from.y - slot.y;
    if (dx === 0 && dy === 0) return;
    actor.set_position(slot.x, slot.y);
    slideFrom(actor, dx, dy);
}

export function growIn(actor) {
    actor.opacity = 0;
    actor.set_scale(SMALL_SCALE, SMALL_SCALE);
    actor.ease({ opacity: 255, scale_x: 1, scale_y: 1, duration: ENTER_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC });
}

export function shrinkOut(actor) {
    actor.ease({
        opacity: 0,
        scale_x: SMALL_SCALE,
        scale_y: SMALL_SCALE,
        duration: EXIT_MS,
        mode: Clutter.AnimationMode.EASE_IN_QUAD,
        onStopped: () => actor.destroy()
    });
}

export function flyClone(clone, from, to, onLanded) {
    clone.set_position(from.x - clone.width / 2, from.y - clone.height / 2);
    Main.layoutManager.uiGroup.add_child(clone);
    clone.ease({
        x: to.x - clone.width / 2,
        y: to.y - clone.height / 2,
        duration: FLIGHT_MS,
        mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
        onStopped: () => {
            onLanded();
            clone.destroy();
        }
    });
}
