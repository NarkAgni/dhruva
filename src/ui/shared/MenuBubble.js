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


const SCREEN_MARGIN = 10;
const RESIZE_MS = 220;
const OPEN_MS = 240;
const OPEN_FADE_MS = 130;
const CLOSE_MS = 140;
const CLOSED_SCALE = 0.86;


export class MenuBubble {
    constructor({ dockUI, container, panel, background, gap, onArrowMoved }) {
        this._dockUI = dockUI;
        this._container = container;
        this._panel = panel;
        this._background = background;
        this._gap = gap;
        this._onArrowMoved = onArrowMoved;

        this._side = null;
        this._anchor = null;
        this._size = null;
        this._lastState = '';
        this._morph = new St.Adjustment({ actor: container, lower: 0, upper: 1, value: 1 });
        this._morph.connectObject('notify::value', () => this._place(), this);
    }

    sync(side, anchor, content) {
        this._side = side;
        this._anchor = anchor;
        if (content.actor.visible) this._fitHeight(content);

        const [, width] = this._panel.get_preferred_width(-1);
        const [, height] = this._panel.get_preferred_height(width);
        if (!this._size) {
            this._size = { from: { width, height }, to: { width, height } };
        } else if (width !== this._size.to.width || height !== this._size.to.height) {
            this._size = { from: this._currentSize(), to: { width, height } };
            this._morph.remove_transition('value');
            this._morph.value = 0;
            this._morph.ease(1, { duration: RESIZE_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC });
        }
        this._place();
    }

    open() {
        const container = this._container;
        container.opacity = 0;
        container.set_scale(CLOSED_SCALE, CLOSED_SCALE);
        container.ease({ opacity: 255, duration: OPEN_FADE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
        container.ease({ scale_x: 1, scale_y: 1, duration: OPEN_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC });
    }

    close(onClosed) {
        this._morph.remove_transition('value');
        this._container.remove_all_transitions();
        this._container.ease({
            opacity: 0,
            scale_x: CLOSED_SCALE,
            scale_y: CLOSED_SCALE,
            duration: CLOSE_MS,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onStopped: onClosed
        });
    }

    destroy() {
        this._morph.remove_transition('value');
        this._morph.disconnectObject(this);
    }

    _fitHeight(content) {
        const { index, monitor } = this._dockUI.monitorManager.getCurrentMonitor();
        const workArea = Main.layoutManager.getWorkAreaForMonitor(index);
        const margin = SCREEN_MARGIN * Settings.uiScale;
        const gap = this._gap * Settings.uiScale;
        const [, panelHeight] = this._panel.get_preferred_height(-1);
        const [, contentHeight] = content.actor.get_preferred_height(-1);

        let top = workArea.y + margin;
        let bottom = Math.min(workArea.y + workArea.height, monitor.y + monitor.height) - margin;
        if (this._side === 'BOTTOM') bottom = this._anchor.y - gap;
        else if (this._side === 'TOP') top = this._anchor.y + this._anchor.height + gap;
        content.setMaxHeight(Math.floor(bottom - top - (panelHeight - contentHeight)));
    }

    _currentSize() {
        const { from, to } = this._size;
        const progress = this._morph.value;
        return {
            width: Math.round(from.width + (to.width - from.width) * progress),
            height: Math.round(from.height + (to.height - from.height) * progress)
        };
    }

    _place() {
        const { width, height } = this._currentSize();
        const anchor = this._anchor;
        const side = this._side;
        const { monitor } = this._dockUI.monitorManager.getCurrentMonitor();
        const margin = SCREEN_MARGIN * Settings.uiScale;
        const gap = this._gap * Settings.uiScale;
        const isHorizontalDock = side === 'BOTTOM' || side === 'TOP';
        const centerX = anchor.x + anchor.width / 2;
        const centerY = anchor.y + anchor.height / 2;

        let x = centerX - width / 2;
        let y = centerY - height / 2;
        if (side === 'BOTTOM') y = anchor.y - height - gap;
        else if (side === 'TOP') y = anchor.y + anchor.height + gap;
        else if (side === 'LEFT') x = anchor.x + anchor.width + gap;
        else x = anchor.x - width - gap;

        x = Math.round(Math.max(monitor.x + margin, Math.min(x, monitor.x + monitor.width - width - margin)));
        y = Math.round(Math.max(monitor.y + margin, Math.min(y, monitor.y + monitor.height - height - margin)));
        const arrowCenter = isHorizontalDock ? centerX - x : centerY - y;

        const state = `${x},${y},${width},${height},${Math.round(arrowCenter)}`;
        if (this._lastState === state) return;
        this._lastState = state;

        const container = this._container;
        container.clip_to_allocation = this._morph.value < 1;
        container.set_position(x, y);
        container.set_size(width, height);
        if (isHorizontalDock) container.set_pivot_point(arrowCenter / width, side === 'BOTTOM' ? 1 : 0);
        else container.set_pivot_point(side === 'LEFT' ? 0 : 1, arrowCenter / height);

        this._background._arrowCenter = arrowCenter;
        this._background.queue_repaint();
        this._onArrowMoved(side, arrowCenter);
    }
}
