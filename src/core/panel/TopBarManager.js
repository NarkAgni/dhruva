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


import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { NativeActorState } from './NativeActorState.js';
import { queueLayoutRegionsUpdate } from '../Compat.js';


const OFFSCREEN_Y = -9999;

export default class TopBarManager {
    constructor() {
        this._state = null;
    }

    hide() {
        if (this._state) return;
        this._state = new NativeActorState();

        this._state.set(Main.panel, {
            opacity: 0,
            reactive: false,
            translation_y: OFFSCREEN_Y,
        });

        const panelBox = Main.layoutManager.panelBox;
        this._state.set(panelBox, {
            opacity: 0,
            reactive: false,
            translation_y: OFFSCREEN_Y,
        });
        this._state.setSize(panelBox, -1, 0);
        this._state.connect(panelBox, 'notify::allocation', () => this._keepHotCorners());
        this._state.connect(Main.layoutManager, 'hot-corners-changed', () => this._keepHotCorners());
        this._keepHotCorners();

        queueLayoutRegionsUpdate();
    }

    _keepHotCorners() {
        const [, height] = Main.panel.get_preferred_height(-1);
        for (const corner of Main.layoutManager.hotCorners) {
            if (corner) corner.setBarrierSize(height);
        }
    }

    restore() {
        if (this._state) {
            this._state.restore();
            this._state = null;
            queueLayoutRegionsUpdate();
        }
    }

    destroy() {
        this.restore();
    }
}