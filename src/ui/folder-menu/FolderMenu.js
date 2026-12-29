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
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { FolderMenuBuilder } from './FolderMenuBuilder.js';
import { StageFrameWatcher } from '../../core/FrameTicker.js';
import { connectTouchDismiss } from '../shared/Touch.js';
import { TimeoutTracker } from '../../core/TimeoutTracker.js';
import { connectEscape, isActorAlive, setBoxVertical } from '../../core/Utils.js';
import { setMagnifierPauseState } from '../magnifier/MagnifierState.js';
import { dropButton, applyThemeStyle } from './FolderMenuStyle.js';
import { Settings } from '../../core/SettingsManager.js';


const POSITION_GAP = 20;
const SCREEN_MARGIN = 10;
const PANEL_PADDING = 16;
const RESIZE_MS = 220;
const OPEN_MS = 240;
const OPEN_FADE_MS = 130;
const CLOSE_MS = 140;
const CONCEAL_MS = 110;
const CLOSED_SCALE = 0.86;
const ARROW_WIDTH = 24;
const ARROW_HEIGHT = 12;

function closePicker(menu) {
    const picker = menu._emojiPicker;
    menu._emojiPicker = null;
    if (picker) picker.close();
}

export default class FolderMenu {
    constructor(dockUI, folderData, buttonActor) {
        this.dockUI = dockUI;
        this.folderData = folderData;
        this.buttonActor = buttonActor;
        this._emojiPicker = null;
        this.timers = new TimeoutTracker();

        if (this.buttonActor && isActorAlive(this.buttonActor)) {
            this.buttonActor.connectObject('destroy', () => { this.buttonActor = null; }, this);
        }

        this.actor = new St.Widget({
            style_class: 'context-menu-overlay',
            reactive: true,
            x_expand: true,
            y_expand: true
        });

        this.actor.connectObject('button-release-event', (_actor, event) => {
            if (event.get_button() === Clutter.BUTTON_PRIMARY) this.hide();
            return Clutter.EVENT_STOP;
        }, this);
        connectTouchDismiss(this.actor, () => this.hide(), this);
        connectEscape(this.actor, () => this.hide(), this);

        Main.sessionMode.connectObject('updated', () => {
            this.hide();
        }, this);

        this.actor.connectObject('destroy', () => {
            Main.sessionMode.disconnectObject(this);
            if (this._emojiPicker) {
                this._emojiPicker.destroy();
                this._emojiPicker = null;
            }
            if (this._posTracker) {
                this._posTracker.destroy();
                this._posTracker = null;
            }
            this._morph.disconnectObject(this);
            this._releaseContent();
            this.timers.destroy();
            if (this._blurPanel) {
                this._blurPanel.destroy();
                this._blurPanel = null;
            }
            if (this.buttonActor) this.buttonActor.disconnectObject(this);
            if (this.bgDrawingArea) this.bgDrawingArea.disconnectObject(this);
            if (this.menuContainer) this.menuContainer.disconnectObject(this);
            if (this.panel) this.panel.disconnectObject(this);
        }, this);

        this.menuContainer = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            reactive: true,
            style: 'background-color: transparent;'
        });
        this.menuContainer.connectObject('button-release-event', () => Clutter.EVENT_STOP, this);

        this.bgDrawingArea = new St.DrawingArea({
            x_expand: true,
            y_expand: true,
            style: 'background-color: transparent;'
        });
        this.menuContainer.add_child(this.bgDrawingArea);

        this.panel = new St.BoxLayout({
            reactive: true,
            style_class: 'context-menu-panel',
            style: 'background-color: transparent; border: none; box-shadow: none;'
        });
        setBoxVertical(this.panel, true);
        this.panel.connectObject('button-release-event', () => Clutter.EVENT_STOP, this);

        this.panel._delegate = {
            handleDragOver: source => {
                const { grid } = this.builder;
                if (grid.ownsItem(source)) return DND.DragMotionResult.MOVE_DROP;
                return grid.acceptsApp(source) ? DND.DragMotionResult.COPY_DROP : DND.DragMotionResult.CONTINUE;
            },
            acceptDrop: source => this.builder.grid.ownsItem(source) || this.acceptApp(source)
        };

        this.menuContainer.add_child(this.panel);
        applyThemeStyle(this, this.panel);

        this.builder = new FolderMenuBuilder(this);
        this.builder.buildMenu();

        this.actor.add_child(this.menuContainer);

        this._size = null;
        this._morph = new St.Adjustment({ actor: this.actor, lower: 0, upper: 1, value: 1 });
        this._morph.connectObject('notify::value', () => this._place(), this);

        this._folderManager = this.dockUI.folderManager;
        this._folderChangeHandler = () => {
            const updatedFolder = this._folderManager.getFolders().find(f => f.id === this.folderData.id);
            if (updatedFolder) {
                this.folderData = updatedFolder;
                this.builder.refresh();
            } else {
                this.hide();
            }
        };
        this._folderManager.addStateListener(this._folderChangeHandler);
        this._appSystem = this.dockUI.appManager.appSystem;
        this._appSystem.connectObject('installed-changed', () => this.builder.refresh(), this);
    }

    _releaseContent() {
        if (!this.builder) return;

        this._folderManager.removeStateListener(this._folderChangeHandler);
        this._appSystem.disconnectObject(this);
        this.panel._delegate = null;
        this.builder.savePending();
        this.builder.destroy();
        this.builder = null;
    }

    acceptApp(source) {
        const { grid } = this.builder;
        if (!grid.acceptsApp(source)) return false;

        const sourceBtn = dropButton(source);
        if (sourceBtn) sourceBtn._wasMerged = true;
        grid.addDropped(source);
        return true;
    }

    saveFolderState() {
        this._folderManager.saveFolders();
        this.dockUI.queueRender('incremental');
    }

    setConcealed(isConcealed) {
        const container = this.menuContainer;
        if (!isActorAlive(container)) return;

        container.remove_all_transitions();
        container.show();
        container.ease({
            opacity: isConcealed ? 0 : 255,
            duration: CONCEAL_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                container.visible = !isConcealed;
            }
        });
    }

    _findButton() {
        if (isActorAlive(this.buttonActor) && this.buttonActor.get_parent()) return true;

        const { boxActor } = this.dockUI;
        const button = isActorAlive(boxActor) &&
            boxActor.get_children().find(child => child._isFolder && child._folderData.id === this.folderData.id);
        if (!button) return false;

        if (this.buttonActor) this.buttonActor.disconnectObject(this);
        this.buttonActor = button;
        button.connectObject('destroy', () => { this.buttonActor = null; }, this);
        return true;
    }

    _readAnchor() {
        const [x, y] = this.buttonActor.get_transformed_position();
        const [width, height] = this.buttonActor.get_transformed_size();
        if ([x, y].some(Number.isNaN) || width <= 0 || height <= 0) return;
        this._anchor = { x, y, width, height };
    }

    _limitGridHeight() {
        const { grid } = this.builder;
        if (!grid.actor.visible) return;

        const { index, monitor } = this.dockUI.monitorManager.getCurrentMonitor();
        const workArea = Main.layoutManager.getWorkAreaForMonitor(index);
        const margin = SCREEN_MARGIN * Settings.uiScale;
        const gap = POSITION_GAP * Settings.uiScale;
        const [, panelHeight] = this.panel.get_preferred_height(-1);
        const [, gridHeight] = grid.actor.get_preferred_height(-1);

        let top = workArea.y + margin;
        let bottom = Math.min(workArea.y + workArea.height, monitor.y + monitor.height) - margin;
        if (this._dockPos === 'BOTTOM') bottom = this._anchor.y - gap;
        else if (this._dockPos === 'TOP') top = this._anchor.y + this._anchor.height + gap;
        grid.setMaxHeight(Math.floor(bottom - top - (panelHeight - gridHeight)));
    }

    _syncGeometry() {
        if (!this._findButton()) {
            this.hide();
            return;
        }
        this._readAnchor();
        if (!this._anchor) return;
        this._limitGridHeight();

        const [, width] = this.panel.get_preferred_width(-1);
        const [, height] = this.panel.get_preferred_height(width);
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
        const { monitor } = this.dockUI.monitorManager.getCurrentMonitor();
        const margin = SCREEN_MARGIN * Settings.uiScale;
        const gap = POSITION_GAP * Settings.uiScale;
        const side = this._dockPos;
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

        const container = this.menuContainer;
        container.clip_to_allocation = this._morph.value < 1;
        container.set_position(x, y);
        container.set_size(width, height);
        if (isHorizontalDock) container.set_pivot_point(arrowCenter / width, side === 'BOTTOM' ? 1 : 0);
        else container.set_pivot_point(side === 'LEFT' ? 0 : 1, arrowCenter / height);

        this.bgDrawingArea._arrowCenter = arrowCenter;
        this.bgDrawingArea.queue_repaint();
        if (this._blurPanel) {
            this._blurPanel.setArrow({ side, center: arrowCenter, width: ARROW_WIDTH, height: ARROW_HEIGHT });
        }
    }

    show(dockPosition) {
        this._dockPos = dockPosition;
        const dockActor = this.dockUI.actor;
        setMagnifierPauseState(dockActor, 'folder-menu', true);

        Main.layoutManager.addChrome(this.actor, { affectsStruts: false });
        global.stage.set_key_focus(this.actor);
        const parent = this.actor.get_parent();
        if (parent === dockActor.get_parent()) parent.set_child_below_sibling(this.actor, dockActor);

        dockActor.connectObject('button-release-event', (_actor, event) => {
            if (event.get_button() === Clutter.BUTTON_PRIMARY && !dockActor._isDragging) this.hide();
            return Clutter.EVENT_PROPAGATE;
        }, this);
        this.actor.set_position(0, 0);
        this.actor.set_size(global.stage.width, global.stage.height);

        const padding = side => PANEL_PADDING + (dockPosition === side ? ARROW_HEIGHT : 0);
        this.panel.set_style('background-color: transparent; border: none; box-shadow: none; ' +
            `padding: ${padding('TOP')}px ${padding('RIGHT')}px ${padding('BOTTOM')}px ${padding('LEFT')}px;`);

        const container = this.menuContainer;
        container.opacity = 0;
        this._syncGeometry();
        container.set_scale(CLOSED_SCALE, CLOSED_SCALE);
        container.ease({ opacity: 255, duration: OPEN_FADE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
        container.ease({ scale_x: 1, scale_y: 1, duration: OPEN_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC });

        this._posTracker = new StageFrameWatcher(() => {
            this._syncGeometry();
            return Boolean(this.actor);
        });
        this._posTracker.start();
    }

    hide() {
        if (this.actor) {
            if (this._posTracker) {
                this._posTracker.destroy();
                this._posTracker = null;
            }
            this._morph.remove_transition('value');
            this._releaseContent();

            if (this.dockUI && isActorAlive(this.dockUI.actor)) {
                this.dockUI.actor.disconnectObject(this);
                setMagnifierPauseState(this.dockUI.actor, 'folder-menu', false);
            }

            if (this.dockUI && this.dockUI.activeFolderMenu === this) {
                this.dockUI.activeFolderMenu = null;
            }

            const actor = this.actor;
            const menuContainer = this.menuContainer;
            this.actor = null;
            this.menuContainer = null;
            actor.reactive = false;
            closePicker(this);

            const dispose = () => {
                if (isActorAlive(actor)) {
                    if (actor.get_parent()) Main.layoutManager.removeChrome(actor);
                    actor.destroy();
                }
            };

            if (isActorAlive(menuContainer) && actor.get_stage()) {
                menuContainer.remove_all_transitions();
                menuContainer.ease({
                    opacity: 0,
                    scale_x: CLOSED_SCALE,
                    scale_y: CLOSED_SCALE,
                    duration: CLOSE_MS,
                    mode: Clutter.AnimationMode.EASE_IN_QUAD,
                    onStopped: dispose
                });
            } else {
                dispose();
            }
        }
    }
}
