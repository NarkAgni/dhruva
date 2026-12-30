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
    constructor(onReorder, dockUI) {
        this._onReorder = onReorder;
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

    _onPress(box, event, isMovable) {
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
        if (!item || items.length < 2) return Clutter.EVENT_PROPAGATE;

        this._press = { box, item, isMovable, x, y };
        global.stage.connectObject('captured-event', (_stage, stageEvent) => this._onStageEvent(stageEvent), this);
        return Clutter.EVENT_STOP;
    }

    _onStageEvent(event) {
        switch (event.type()) {
            case Clutter.EventType.MOTION:
                this._onMotion(event);
                return Clutter.EVENT_STOP;
            case Clutter.EventType.BUTTON_RELEASE:
                if (event.get_button() === Clutter.BUTTON_PRIMARY) this._onRelease();
                return Clutter.EVENT_STOP;
            case Clutter.EventType.BUTTON_PRESS:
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

    _onRelease() {
        if (this._drag) {
            this._drop();
            this._onReorder();
            return;
        }
        this._stopTracking();
        if (!this._virtualPointer) this._virtualPointer = createVirtualPointer();
        this._isReplayingClick = true;
        sendVirtualClick(this._virtualPointer, Clutter.BUTTON_PRIMARY);
    }

    _stopTracking() {
        global.stage.disconnectObject(this);
        this._press = null;
    }

    _lift() {
        const { box, item, isMovable, x, y } = this._press;
        const isVertical = getBoxVertical(box);
        const prop = isVertical ? 'translation_y' : 'translation_x';

        item.remove_all_transitions();
        this._drag = {
            box, item, isMovable, isVertical, prop,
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

    _follow(x, y) {
        const { box, item, isMovable, isVertical, prop, grab } = this._drag;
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

    _drop() {
        const { item, prop } = this._drag;
        this._drag = null;
        this._stopTracking();

        if (isActorAlive(item)) {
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
        if (this._drag) this._drop();
        else this._stopTracking();
    }

    release() {
        this._stopTracking();
        this._drag = null;
        this._isReplayingClick = false;
        this._virtualPointer = null;
        for (const box of this._boxes) {
            if (isActorAlive(box)) box.disconnectObject(this);
        }
        this._boxes.clear();
    }
}
