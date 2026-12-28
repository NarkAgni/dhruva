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
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';

import { TimeoutTracker } from '../core/TimeoutTracker.js';
import { filterActiveWindows } from './dock/DockRenderer.js';


const FOCUS_DELAY_MS = 500;
const LEAVE_CHECK_MS = 150;

export class FileDragFocus {
    constructor(dockUI) {
        this._dockUI = dockUI;
        this._timers = new TimeoutTracker();
        this._focusId = 0;
        this._target = null;
        this._isOverDock = false;
        this._monitor = { dragMotion: event => this._onDragMotion(event) };

        DND.addDragMonitor(this._monitor);
        Main.xdndHandler.connectObject('drag-end', () => this._reset(), this);
    }

    _onDragMotion({ source, targetActor }) {
        if (source !== Main.xdndHandler) return DND.DragMotionResult.CONTINUE;

        this._setOverDock(this._dockUI.autoHideManager.ownsActor(targetActor));
        this._setTarget(this._findAppButton(targetActor));
        return DND.DragMotionResult.CONTINUE;
    }

    _findAppButton(actor) {
        const { boxActor } = this._dockUI;
        if (!boxActor.contains(actor)) return null;

        let button = actor;
        while (button !== boxActor && button.get_parent() !== boxActor) button = button.get_parent();
        return button._delegate && button._delegate.app ? button : null;
    }

    _setOverDock(isOverDock) {
        if (this._isOverDock === isOverDock) return;
        this._isOverDock = isOverDock;

        const { autoHideManager } = this._dockUI;
        autoHideManager.setHovered(isOverDock);
        if (isOverDock) autoHideManager.showWithDelay();
        else autoHideManager.scheduleCheck(LEAVE_CHECK_MS);
    }

    _setTarget(button) {
        if (this._target === button) return;
        this._timers.remove(this._focusId);
        this._focusId = 0;
        this._target = button;
        if (button === null) return;

        const { app } = button._delegate;
        this._focusId = this._timers.addTimeout(GLib.PRIORITY_DEFAULT, FOCUS_DELAY_MS, () => {
            this._focusId = 0;
            this._focusApp(app);
            return GLib.SOURCE_REMOVE;
        });
    }

    _focusApp(app) {
        const windows = filterActiveWindows(this._dockUI, app.get_windows());
        if (windows.length === 0 || windows.includes(global.display.get_focus_window())) return;
        Main.activateWindow(windows[0]);
    }

    _reset() {
        this._setTarget(null);
        this._setOverDock(false);
    }

    destroy() {
        this._timers.destroy();
        Main.xdndHandler.disconnectObject(this);
        DND.removeDragMonitor(this._monitor);
        this._target = null;
        this._dockUI = null;
    }
}
