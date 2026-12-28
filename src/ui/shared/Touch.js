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

import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';

import { TimeoutTracker } from '../../core/TimeoutTracker.js';


const LONG_PRESS_MS = 500;
const MOVE_CANCEL_PX = 16;

export class TapDetector {
    constructor(actor, onTap, canTap = () => true) {
        this._actor = actor;
        this._canTap = canTap;
        this._onTap = onTap;
        this._timers = new TimeoutTracker();
        this._longPressId = 0;
        this._target = null;

        actor.connectObject(
            'touch-event', (_actor, event) => this._onTouch(event),
            'leave-event', () => {
                this._cancel();
                return Clutter.EVENT_PROPAGATE;
            },
            this
        );
    }

    _onTouch(event) {
        switch (event.type()) {
        case Clutter.EventType.TOUCH_BEGIN:
            this._begin(event);
            break;
        case Clutter.EventType.TOUCH_UPDATE:
            if (this._hasMoved(event)) this._cancel();
            break;
        case Clutter.EventType.TOUCH_END:
            this._finish(Clutter.BUTTON_PRIMARY);
            break;
        default:
            this._cancel();
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _begin(event) {
        this._cancel();
        if (!this._canTap()) return;

        this._target = global.stage.get_event_actor(event);
        [this._startX, this._startY] = event.get_coords();
        this._longPressId = this._timers.addTimeout(GLib.PRIORITY_DEFAULT, LONG_PRESS_MS, () => {
            this._longPressId = 0;
            this._finish(Clutter.BUTTON_SECONDARY);
            return GLib.SOURCE_REMOVE;
        });
    }

    _hasMoved(event) {
        const [x, y] = event.get_coords();
        return Math.hypot(x - this._startX, y - this._startY) > MOVE_CANCEL_PX;
    }

    _finish(button) {
        const target = this._target;
        this._cancel();
        if (target !== null) this._onTap(button, target);
    }

    _cancel() {
        this._timers.remove(this._longPressId);
        this._longPressId = 0;
        this._target = null;
    }

    destroy() {
        this._timers.destroy();
        this._actor.disconnectObject(this);
        this._target = null;
        this._actor = null;
        this._onTap = null;
    }
}

export function connectTouchDismiss(overlay, dismiss, owner) {
    overlay.connectObject('touch-event', (_actor, event) => {
        if (global.stage.get_event_actor(event) !== overlay) return Clutter.EVENT_PROPAGATE;
        if (event.type() === Clutter.EventType.TOUCH_END) dismiss();
        return Clutter.EVENT_STOP;
    }, owner);
}
