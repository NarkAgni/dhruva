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
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Layout from 'resource:///org/gnome/shell/ui/layout.js';

import { isActorAlive } from '../Utils.js';
import ScrollManager from '../ScrollManager.js';
import { createVirtualPointer, hasPointerBarriers, sendVirtualClick } from '../Compat.js';
import { isFullBarLayout } from '../LayoutMode.js';
import { clampSpan, getGapRect, getTriggerRect } from './AutoHideGeometry.js';
import { Settings } from '../SettingsManager.js';
import { TimeoutTracker } from '../TimeoutTracker.js';


const TRIGGER_DEPTH_PX = 4;
const SHARED_EDGE_TRIGGER_DEPTH_PX = 10;
const DEFAULT_BARRIER_DWELL_MS = 150;
const PRESSURE_BARRIER_TIMEOUT_MS = 1000;
const CLICK_FORWARD_DELAY_MS = 40;
const FORWARDED_BUTTONS = [Clutter.BUTTON_PRIMARY, Clutter.BUTTON_MIDDLE, Clutter.BUTTON_SECONDARY];

export class EdgeDetection {
    constructor(dockUI, onEdgeTrigger, onEdgeLeave, getDwellDelay, isDockRevealed, onEdgeTouch) {
        this.dockUI = dockUI;
        this.onEdgeTrigger = onEdgeTrigger;
        this.onEdgeLeave = onEdgeLeave;
        this.getDwellDelay = getDwellDelay;
        this.isDockRevealed = isDockRevealed;
        this.onEdgeTouch = onEdgeTouch;
        this._gapActor = null;
        this._forwardTimeoutId = 0;
        this._virtualPointer = null;
        this.timers = new TimeoutTracker();
        this._dwellTimeoutId = 0;
        this._geometryLaterId = 0;
        this.triggerActor = null;
        this._barrier = null;
        this._pressure = null;

        this._isPassThrough = false;
        this._isActive = true;
        this._lastBarrierKey = '';
        this._hasBarrierSupport = hasPointerBarriers();

        this._createTrigger();
        this._createGap();
        this._setupBarriers();

        if (this.dockUI && isActorAlive(this.dockUI.actor)) {
            this.dockUI.actor.connectObject(
                'notify::allocation', () => this._queueGeometryUpdate(),
                'notify::x', () => this._queueGeometryUpdate(),
                'notify::y', () => this._queueGeometryUpdate(),
                this
            );
        }
    }

    _createTrigger() {
        this.triggerActor = new Clutter.Actor({
            name: 'DhruvaEdgeTrigger',
            reactive: true,
            opacity: 0,
        });

        Main.layoutManager.addChrome(this.triggerActor, {
            affectsStruts: false,
            trackFullscreen: true,
        });

        const dockParent = this.dockUI.actor.get_parent();
        if (dockParent === this.triggerActor.get_parent())
            dockParent.set_child_below_sibling(this.triggerActor, this.dockUI.actor);

        ScrollManager.setupDockScroll(this.dockUI, this.triggerActor);
        this.triggerActor.connectObject(
            'touch-event', (_actor, event) => {
                if (event.type() === Clutter.EventType.TOUCH_BEGIN) this.onEdgeTouch();
                return Clutter.EVENT_STOP;
            },
            'enter-event', () => {
                this._startDwell();
                return Clutter.EVENT_PROPAGATE;
            },
            'leave-event', () => {
                this._cancelDwell();
                this.onEdgeLeave();
                return Clutter.EVENT_PROPAGATE;
            },
            this
        );
    }

    _createGap() {
        this._gapActor = new Clutter.Actor({
            name: 'DhruvaEdgeGap',
            reactive: true,
            visible: false,
            opacity: 0,
        });
        Main.layoutManager.addChrome(this._gapActor, { affectsStruts: false, trackFullscreen: true });

        const parent = this.triggerActor.get_parent();
        if (parent === this._gapActor.get_parent()) parent.set_child_below_sibling(this._gapActor, this.triggerActor);

        ScrollManager.setupDockScroll(this.dockUI, this._gapActor);
        this._gapActor.connectObject(
            'enter-event', () => {
                this.onEdgeTrigger();
                return Clutter.EVENT_PROPAGATE;
            },
            'leave-event', () => {
                this.onEdgeLeave();
                return Clutter.EVENT_PROPAGATE;
            },
            'button-release-event', (_actor, event) => {
                this._forwardClick(event.get_button());
                return Clutter.EVENT_STOP;
            },
            this
        );
    }

    syncGap() {
        const isUsable = Settings.scrollActionDock && Settings.dockMargin > 0 && this._isActive && !this._isPassThrough;
        this._gapActor.visible = isUsable && this.isDockRevealed();
        if (!this._gapActor.visible) return;

        const rect = getGapRect(this.dockUI.dockPosition, this.dockUI.actor, Settings.dockMargin);
        this._gapActor.set_position(rect.x, rect.y);
        this._gapActor.set_size(rect.width, rect.height);
    }

    _forwardClick(button) {
        if (this._forwardTimeoutId || !FORWARDED_BUTTONS.includes(button)) return;
        if (!this._virtualPointer) this._virtualPointer = createVirtualPointer();

        this._gapActor.reactive = false;
        this._forwardTimeoutId = this.timers.addTimeout(GLib.PRIORITY_DEFAULT, CLICK_FORWARD_DELAY_MS, () => {
            sendVirtualClick(this._virtualPointer, button);
            this._forwardTimeoutId = this.timers.addTimeout(GLib.PRIORITY_DEFAULT, CLICK_FORWARD_DELAY_MS, () => {
                this._forwardTimeoutId = 0;
                this._gapActor.reactive = true;
                return GLib.SOURCE_REMOVE;
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    _startDwell() {
        this._cancelDwell();

        const dwellDelay = this.getDwellDelay();
        if (dwellDelay <= 0 || this.isDockRevealed()) {
            this.onEdgeTrigger();
            return;
        }

        this._dwellTimeoutId = this.timers.addTimeout(GLib.PRIORITY_DEFAULT, dwellDelay, () => {
            this._dwellTimeoutId = 0;
            this.onEdgeTrigger();
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelDwell() {
        this.timers.remove(this._dwellTimeoutId);
        this._dwellTimeoutId = 0;
    }

    _getMonitor() {
        const monitorResult = this.dockUI.monitorManager.getCurrentMonitor();
        return monitorResult ? monitorResult.monitor : null;
    }

    _getBarrierProps(monitor) {
        const actor = this.dockUI.actor;
        const isFullBar = isFullBarLayout();

        const [xStart, xEnd] = isFullBar
            ? [monitor.x, monitor.x + monitor.width]
            : clampSpan(monitor.x, monitor.width, actor.x, actor.width * (actor.scale_x || 1.0));
        const [yStart, yEnd] = isFullBar
            ? [monitor.y, monitor.y + monitor.height]
            : clampSpan(monitor.y, monitor.height, actor.y, actor.height * (actor.scale_y || 1.0));

        if (xEnd <= xStart || yEnd <= yStart) return null;

        const right = monitor.x + monitor.width;
        const bottom = monitor.y + monitor.height;

        switch (this.dockUI.dockPosition) {
        case 'BOTTOM':
            return { x1: xStart, x2: xEnd, y1: bottom, y2: bottom, directions: Meta.BarrierDirection.NEGATIVE_Y };
        case 'TOP':
            return { x1: xStart, x2: xEnd, y1: monitor.y, y2: monitor.y, directions: Meta.BarrierDirection.POSITIVE_Y };
        case 'LEFT':
            return { x1: monitor.x, x2: monitor.x, y1: yStart, y2: yEnd, directions: Meta.BarrierDirection.POSITIVE_X };
        case 'RIGHT':
            return { x1: right, x2: right, y1: yStart, y2: yEnd, directions: Meta.BarrierDirection.NEGATIVE_X };
        default:
            return null;
        }
    }

    _queueGeometryUpdate() {
        if (this._geometryLaterId) return;
        this._geometryLaterId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._geometryLaterId = 0;
            this.updateGeometry();
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelGeometryUpdate() {
        if (!this._geometryLaterId) return;
        global.compositor.get_laters().remove(this._geometryLaterId);
        this._geometryLaterId = 0;
    }

    updateGeometry() {
        if (!this.dockUI || !isActorAlive(this.dockUI.actor) || !isActorAlive(this.triggerActor)) return;

        const monitor = this._getMonitor();
        if (!monitor) return;

        const source = isFullBarLayout() ? monitor : this.dockUI.actor;
        const depth = this.dockUI.isOnSharedMonitorEdge() ? SHARED_EDGE_TRIGGER_DEPTH_PX : TRIGGER_DEPTH_PX;
        const rect = getTriggerRect(this.dockUI.dockPosition, monitor, source, depth);
        this.triggerActor.set_position(rect.x, rect.y);
        this.triggerActor.set_size(rect.width, rect.height);
        this.syncGap();

        this._setupBarriers();
    }

    _teardownBarriers() {
        this._lastBarrierKey = '';
        if (this._pressure) {
            this._pressure.disconnectObject(this);
            this._pressure.destroy();
            this._pressure = null;
        }
        if (this._barrier) {
            this._barrier.destroy();
            this._barrier = null;
        }
    }

    _setupBarriers() {
        if (this._isPassThrough || !this._isActive || !this._hasBarrierSupport) return;
        if (!this.dockUI || !isActorAlive(this.dockUI.actor)) return;

        const monitor = this._getMonitor();
        if (!monitor) return;

        if (this.dockUI.isOnSharedMonitorEdge()) {
            this._teardownBarriers();
            return;
        }

        const props = this._getBarrierProps(monitor);
        if (!props) return;

        const dwellDelay = this.getDwellDelay() || DEFAULT_BARRIER_DWELL_MS;
        const barrierKey = `${this.dockUI.dockPosition}:${props.x1},${props.y1}-${props.x2},${props.y2}:${dwellDelay}`;
        if (this._barrier && this._lastBarrierKey === barrierKey) return;

        this._teardownBarriers();
        this._lastBarrierKey = barrierKey;

        this._barrier = new Meta.Barrier({
            backend: global.backend,
            ...props,
        });

        this._pressure = new Layout.PressureBarrier(
            dwellDelay,
            PRESSURE_BARRIER_TIMEOUT_MS,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW
        );

        this._pressure.addBarrier(this._barrier);
        this._pressure.connectObject('trigger', () => this.onEdgeTrigger(), this);
    }

    _setTriggerEnabled(enabled) {
        this.syncGap();
        if (!isActorAlive(this.triggerActor)) return;
        this.triggerActor.reactive = enabled;
        if (enabled) this.triggerActor.show();
        else this.triggerActor.hide();
    }

    setPassThrough(passThrough) {
        this._isPassThrough = Boolean(passThrough);

        if (this._isPassThrough) {
            this._cancelDwell();
            this._teardownBarriers();
            this._setTriggerEnabled(false);
            return;
        }

        this._setupBarriers();
        if ((Settings.hideMode || 'none') !== 'none') this._setTriggerEnabled(true);
    }

    show() {
        this._isActive = true;
        if (this._isPassThrough) return;
        this._setupBarriers();
        this._setTriggerEnabled(true);
    }

    hide() {
        this._isActive = false;
        this._cancelDwell();
        this._teardownBarriers();
        this._setTriggerEnabled(false);
    }

    destroy() {
        if (this.dockUI && isActorAlive(this.dockUI.actor)) {
            this.dockUI.actor.disconnectObject(this);
        }
        this._cancelGeometryUpdate();
        this._teardownBarriers();
        this._cancelDwell();
        this.timers.destroy();

        this._gapActor.disconnectObject(this);
        Main.layoutManager.removeChrome(this._gapActor);
        this._gapActor.destroy();
        this._gapActor = null;

        if (this.triggerActor) {
            this.triggerActor.disconnectObject(this);
            Main.layoutManager.removeChrome(this.triggerActor);
            this.triggerActor.destroy();
            this.triggerActor = null;
        }
        this.dockUI = null;
        this.onEdgeTrigger = null;
        this.onEdgeLeave = null;
        this.getDwellDelay = null;
        this.isDockRevealed = null;
        this.onEdgeTouch = null;
        this._virtualPointer = null;
    }
}