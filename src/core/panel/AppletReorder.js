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

import { moveWithSlide } from '../../ui/DragDrop.js';
import { createVirtualPointer, sendVirtualClick } from '../Compat.js';
import { isActorAlive, getBoxVertical } from '../Utils.js';


const LIFT_SCALE = 1.08;
const LIFT_OPACITY = 220;
const LIFT_MS = 140;
const SETTLE_MS = 240;
const SWAP_SLACK_PX = 4;

function isUnder(actor, x, y) {
    const [ax, ay] = actor.get_transformed_position();
    const [aw, ah] = actor.get_transformed_size();
    return x >= ax && x <= ax + aw && y >= ay && y <= ay + ah;
}

function layoutSpan(box, actor, isVertical) {
    const [bx, by] = box.get_transformed_position();
    const size = isVertical ? actor.height : actor.width;
    const start = isVertical ? by + actor.y : bx + actor.x;
    return { start, size, center: start + size / 2, end: start + size };
}

export default class AppletReorder {
    constructor(onReorder, dockUI, trayTransfer) {
        this._onReorder = onReorder;
        this._trayTransfer = trayTransfer;
        this._dockUI = dockUI;
        this._boxes = new Set();
        this._press = null;
        this._drag = null;
        this._virtualPointer = null;
        this._isReplayingClick = false;
    }

    watch(box, isMovable) {
        this._boxes.add(box);
        box.connectObject('captured-event', (_actor, event) => this._onPress(box, event, isMovable), this);
    }

    draggedActor() {
        return this._drag ? this._drag.item : null;
    }

    // Reuse the bar gesture when the menu overlay covers a pinned application.
    pressFromTray(box, arrow, event) {
        return this._onPress(box, event, child => child !== arrow, true);
    }

    _onPress(box, event, isMovable, fromTray = false) {
        if (event.type() !== Clutter.EventType.BUTTON_PRESS || event.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;
        if (this._isReplayingClick) {
            this._isReplayingClick = false;
            return Clutter.EVENT_PROPAGATE;
        }
        if (this._press || this._drag) return Clutter.EVENT_PROPAGATE;

        const items = box.get_children().filter(child => isMovable(child) && child.visible);
        const [x, y] = event.get_coords();
        const item = items.find(child => isUnder(child, x, y));
        if (!item) return Clutter.EVENT_PROPAGATE;
        const transfer = this._trayTransfer(item);
        if (!transfer && (fromTray || items.length < 2)) return Clutter.EVENT_PROPAGATE;

        this._press = { box, item, isMovable, x, y, transfer, fromTray };
        // A separate grab on the box would bypass this stage handler on button release.
        global.stage.connectObject('captured-event', (_stage, stageEvent) => this._onStageEvent(stageEvent), this);
        return Clutter.EVENT_STOP;
    }

    _onStageEvent(event) {
        switch (event.type()) {
            case Clutter.EventType.MOTION:
                this._onMotion(event);
                return Clutter.EVENT_STOP;
            case Clutter.EventType.BUTTON_RELEASE:
                if (event.get_button() === Clutter.BUTTON_PRIMARY) this._onRelease(event);
                return Clutter.EVENT_STOP;
            case Clutter.EventType.BUTTON_PRESS:
                return Clutter.EVENT_STOP;
            case Clutter.EventType.KEY_PRESS:
                if (event.get_key_symbol() !== Clutter.KEY_Escape) return Clutter.EVENT_PROPAGATE;
                this.cancel();
                return Clutter.EVENT_STOP;
            default:
                return Clutter.EVENT_PROPAGATE;
        }
    }

    _onMotion(event) {
        const [x, y] = event.get_coords();
        const isHeld = (event.get_state() & Clutter.ModifierType.BUTTON1_MASK) !== 0;
        if (!isHeld || !isActorAlive(this._press.item)) {
            this.cancel();
        } else if (this._drag) {
            this._follow(x, y);
        } else if (Math.hypot(x - this._press.x, y - this._press.y) >= St.Settings.get().drag_threshold) {
            this._lift();
            this._follow(x, y);
        }
    }

    // Only an explicit drop over the arrow or the popup changes pinning.
    _onRelease(event) {
        if (this._drag) {
            const { menu, transfer } = this._drag;
            if (menu) {
                const accepted = menu === this._dockUI.activeTrayMenu &&
                    menu.previewReturn(transfer.icon, ...event.get_coords());
                this._drop(true);
                if (accepted) transfer.unpin();
            } else {
                this._drop();
                this._onReorder();
            }
            return;
        }
        const { fromTray } = this._press;
        this._stopTracking();
        if (fromTray) {
            this._dockUI.activeTrayMenu?.hide();
            return;
        }
        if (!this._virtualPointer) this._virtualPointer = createVirtualPointer();
        this._isReplayingClick = true;
        sendVirtualClick(this._virtualPointer, Clutter.BUTTON_PRIMARY);
    }

    _stopTracking() {
        global.stage.disconnectObject(this);
        this._press = null;
    }

    _lift() {
        const { box, item, isMovable, x, y, transfer } = this._press;
        const isVertical = getBoxVertical(box);
        const prop = isVertical ? 'translation_y' : 'translation_x';

        item.remove_all_transitions();
        this._drag = {
            box, item, isMovable, isVertical, prop, transfer,
            originalIndex: box.get_children().indexOf(item),
            grab: (isVertical ? y : x) - layoutSpan(box, item, isVertical).start - item[prop],
        };
        this._dockUI.autoHideManager.show();
        item.set_pivot_point(0.5, 0.5);
        item.ease({
            scale_x: LIFT_SCALE,
            scale_y: LIFT_SCALE,
            opacity: LIFT_OPACITY,
            duration: LIFT_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    // Open the tray when a pin crosses the arrow or leaves the panel toward the desktop.
    _previewReturn(x, y) {
        const drag = this._drag;
        const { box, item, transfer } = drag;
        const [left, top] = box.get_transformed_position();
        const [width, height] = box.get_transformed_size();
        const outside = drag.isVertical ? x < left || x > left + width : y < top || y > top + height;
        if (!outside && !isUnder(transfer.arrow, x, y)) {
            if (drag.menu) {
                drag.menu.endReturn();
                drag.menu = null;
                item.opacity = LIFT_OPACITY;
            }
            return false;
        }
        if (!drag.menu) {
            drag.menu = transfer.open();
            item.remove_transition('opacity');
            item.opacity = 80;
        }
        drag.menu.previewReturn(transfer.icon, x, y);
        return true;
    }

    _follow(x, y) {
        const { box, item, isMovable, isVertical, prop, grab } = this._drag;
        if (this._drag.transfer && this._previewReturn(x, y)) return;
        box.get_allocation_box();

        const spanOf = child => layoutSpan(box, child, isVertical);
        const children = box.get_children();
        const movable = children.filter(child => isMovable(child) && child.visible);
        const { size } = spanOf(item);
        const first = spanOf(movable[0]).start;
        const last = spanOf(movable[movable.length - 1]).end - size;
        const start = Math.max(first, Math.min(last, (isVertical ? y : x) - grab));

        const from = movable.indexOf(item);
        const isBefore = child => (movable.indexOf(child) < from
            ? spanOf(child).center <= start + SWAP_SLACK_PX
            : spanOf(child).center < start + size - SWAP_SLACK_PX);
        const slot = movable.filter(child => child !== item && isBefore(child)).length;
        if (slot !== from) moveWithSlide(box, item, children.indexOf(movable[slot]), isVertical);

        item.remove_transition(isVertical ? 'translation-y' : 'translation-x');
        item[prop] = start - spanOf(item).start;
    }

    // Roll back any in-bar preview before moving the real icon between containers.
    _drop(restore = false) {
        const { item, box, prop, menu, originalIndex } = this._drag;
        this._drag = null;
        this._stopTracking();
        menu?.endReturn();

        if (isActorAlive(item) && restore) {
            if (item.get_parent() === box) box.set_child_at_index(item, originalIndex);
            item.remove_all_transitions();
            item[prop] = 0;
            item.set_scale(1, 1);
            item.opacity = 255;
        } else if (isActorAlive(item)) {
            item.ease({
                [prop]: 0,
                scale_x: 1,
                scale_y: 1,
                opacity: 255,
                duration: SETTLE_MS,
                mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            });
        }
        this._dockUI.autoHideManager.scheduleCheck(150);
    }

    cancel() {
        if (this._drag) this._drop(true);
        else this._stopTracking();
    }

    release() {
        this.cancel();
        this._drag = null;
        this._isReplayingClick = false;
        this._virtualPointer = null;
        for (const box of this._boxes) {
            if (isActorAlive(box)) box.disconnectObject(this);
        }
        this._boxes.clear();
    }
}
