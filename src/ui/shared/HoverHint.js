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
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';

import { TimeoutTracker } from '../../core/TimeoutTracker.js';


const FADE_MS = 120;
const GAP = 4;

export class HoverHint {
    constructor(layer, delay) {
        this._layer = layer;
        this._delay = delay;
        this._timers = new TimeoutTracker();
        this._timer = 0;
        this._label = null;
    }

    schedule(anchor, text) {
        this.hide();
        this._timer = this._timers.addTimeout(GLib.PRIORITY_DEFAULT, this._delay, () => this._show(anchor, text));
    }

    hide() {
        this._timers.remove(this._timer);
        if (!this._label) return;
        this._label.destroy();
        this._label = null;
    }

    _show(anchor, text) {
        this._label = new St.Label({ text, style_class: 'dhruva-hover-hint', opacity: 0 });
        this._layer.add_child(this._label);
        const [x, y] = anchor.get_transformed_position();
        const [width] = anchor.get_transformed_size();
        const [, labelWidth] = this._label.get_preferred_width(-1);
        const [, labelHeight] = this._label.get_preferred_height(-1);
        const left = Math.max(0, Math.min(x + (width - labelWidth) / 2, global.stage.width - labelWidth));
        this._label.set_position(Math.round(left), Math.round(y - labelHeight - GAP));
        this._label.ease({ opacity: 255, duration: FADE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
        return GLib.SOURCE_REMOVE;
    }

    destroy() {
        this._timers.destroy();
    }
}
