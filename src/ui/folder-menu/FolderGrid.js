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
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { Settings } from '../../core/SettingsManager.js';
import { getIndicatorProps } from '../dock/DockRenderer.js';
import { dropAppId, dropDelegate } from './FolderMenuStyle.js';
import { createIndicatorBox } from '../dock/DockButtonBase.js';
import AppContextMenu from '../context-menu/AppContextMenu.js';
import { setBoxVertical, isActorAlive } from '../../core/Utils.js';


const COLUMNS = 5;
const CELL_PADDING = 12;
const CELL_GAP = 8;
const MOVE_MS = 220;
const ENTER_MS = 260;
const EXIT_MS = 160;
const FLIGHT_MS = 220;
const SMALL_SCALE = 0.3;
const MENU_MARGIN = 20;
const SCROLL_EDGE = 28;
const SCROLL_STEP = 14;
const SCROLL_FADE = 24;

const CELL_IDLE = 'border-radius: 10px; background-color: transparent; transition-duration: 120ms;';
const CELL_HOVER = 'border-radius: 10px; background-color: rgba(255,255,255,0.15); transition-duration: 120ms;';


function isSameOrder(a, b) {
    return a.length === b.length && a.every((id, i) => id === b[i]);
}

function moveInOrder(order, appId, index) {
    const next = order.filter(id => id !== appId);
    next.splice(index, 0, appId);
    return next;
}

function centerOf(actor) {
    const [x, y] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    return { x: x + width / 2, y: y + height / 2 };
}

export class FolderGrid {
    constructor(folderMenu) {
        this._menu = folderMenu;
        this._dockUI = folderMenu.dockUI;
        this._appSystem = this._dockUI.appManager.appSystem;
        this._iconSize = Settings.iconSize;
        this._cell = this._iconSize + CELL_PADDING * Settings.uiScale;
        this._pitch = this._cell + CELL_GAP * Settings.uiScale;
        this._maxHeight = Infinity;

        this._items = new Map();
        this._order = [];
        this._flights = new Set();
        this._drag = null;
        this._preview = null;
        this._incoming = null;
        this._width = 0;

        this._grid = new St.Widget({ layout_manager: new Clutter.FixedLayout() });
        const viewport = new St.BoxLayout({ x_align: Clutter.ActorAlign.CENTER });
        setBoxVertical(viewport, true);
        viewport.add_child(this._grid);

        this.actor = new St.ScrollView({
            x_align: Clutter.ActorAlign.CENTER,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.EXTERNAL
        });
        this.actor.add_child(viewport);

        this._monitor = {
            dragMotion: event => this._onDragMotion(event),
            dragDrop: event => this._onDragDrop(event)
        };
        DND.addDragMonitor(this._monitor);

        this._appSystem.connectObject('app-state-changed', () => this._syncIndicators(), this);
        this.refresh();
    }

    setMaxHeight(maxHeight) {
        if (this._maxHeight === maxHeight) return;
        this._maxHeight = maxHeight;
        this._resize(this._order.length);
    }

    refresh() {
        if (this._drag) return;

        const isFirstFill = this._items.size === 0;
        const order = this._visibleApps();
        for (const [appId, btn] of this._items) {
            if (!order.includes(appId)) this._removeItem(appId, btn);
        }
        order.forEach(appId => {
            if (!this._items.has(appId)) this._addItem(appId, !isFirstFill);
        });

        this._preview = null;
        this._order = order;
        this._arrange(order, order.length);
        this._syncIndicators();
        this._landIncoming();
    }

    acceptsApp(source) {
        const delegate = dropDelegate(source);
        const appId = dropAppId(source);
        return !delegate.isFolder && !delegate.isFolderItem && Boolean(appId) &&
            Boolean(this._appSystem.lookup_app(appId)) && !this._folder.apps.includes(appId);
    }

    ownsItem(source) {
        const delegate = dropDelegate(source);
        return Boolean(delegate.isFolderItem) && delegate.folderId === this._folder.id;
    }

    addDropped(source) {
        const appId = dropAppId(source);
        const beforeId = this._preview ? this._order[this._preview.index] : undefined;
        if (!this._incoming) {
            const [x, y] = global.get_pointer();
            this._incoming = { x, y };
        }
        this._incoming.appId = appId;
        this._dockUI.folderManager.addAppToFolder(this._folder.id, appId, beforeId);
        this._dockUI.queueRender('incremental');
    }

    get _folder() {
        return this._menu.folderData;
    }

    _visibleApps() {
        return [...new Set(this._folder.apps)].filter(appId => this._appSystem.lookup_app(appId));
    }

    _slot(index) {
        return { x: (index % COLUMNS) * this._pitch, y: Math.floor(index / COLUMNS) * this._pitch };
    }

    _resize(count) {
        const columns = Math.max(1, Math.min(count, COLUMNS));
        const rows = Math.max(1, Math.ceil(count / COLUMNS));
        const width = columns * this._pitch - (this._pitch - this._cell);
        const height = rows * this._pitch - (this._pitch - this._cell);
        const isScrollable = height > this._maxHeight;

        this._grid.set_size(width, height);
        this.actor.style = isScrollable ? `-st-vfade-offset: ${SCROLL_FADE}px;` : '';
        this.actor.set_height(Math.max(this._cell, Math.min(height, this._maxHeight)));

        const shift = this._width === 0 ? 0 : (width - this._width) / 2;
        this._width = width;
        return shift;
    }

    _arrange(order, count) {
        const shift = this._resize(count);
        order.forEach((appId, index) => {
            if (appId !== null) this._moveItem(this._items.get(appId), this._slot(index), shift);
        });
    }

    _moveItem(btn, slot, shift) {
        const from = btn._slot;
        btn._slot = slot;
        if (!from) {
            btn.set_position(slot.x, slot.y);
            return;
        }

        const dx = from.x - slot.x + shift;
        const dy = from.y - slot.y;
        if (dx === 0 && dy === 0) return;

        const startX = btn.translation_x + dx;
        const startY = btn.translation_y + dy;
        btn.remove_transition('translation-x');
        btn.remove_transition('translation-y');
        btn.set_position(slot.x, slot.y);
        btn.translation_x = startX;
        btn.translation_y = startY;
        btn.ease({ translation_x: 0, translation_y: 0, duration: MOVE_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC });
    }

    _addItem(appId, isAnimated) {
        const btn = this._buildItem(this._appSystem.lookup_app(appId));
        this._items.set(appId, btn);
        this._grid.add_child(btn);
        if (!isAnimated || (this._incoming && this._incoming.appId === appId)) return;

        btn.opacity = 0;
        btn.set_scale(SMALL_SCALE, SMALL_SCALE);
        btn.ease({ opacity: 255, scale_x: 1, scale_y: 1, duration: ENTER_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC });
    }

    _removeItem(appId, btn) {
        this._items.delete(appId);
        btn.disconnectObject(this);
        btn._draggable.disconnectObject(this);
        btn.reactive = false;
        if (btn.opacity === 0) {
            btn.destroy();
            return;
        }

        btn.ease({
            opacity: 0,
            scale_x: SMALL_SCALE,
            scale_y: SMALL_SCALE,
            duration: EXIT_MS,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onStopped: () => btn.destroy()
        });
    }

    _buildItem(app) {
        const size = this._iconSize;
        const icon = app.create_icon_texture(size);
        icon.set_size(size, size);

        const iconWrapper = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            width: size,
            height: size,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER
        });
        iconWrapper.add_child(icon);

        const btn = new St.Button({
            child: iconWrapper,
            width: this._cell,
            height: this._cell,
            style: CELL_IDLE,
            accessible_name: app.get_name()
        });
        btn.set_pivot_point(0.5, 0.5);
        btn._appId = app.get_id();
        btn._inFolder = true;
        btn._folderId = this._folder.id;
        btn._folderName = this._folder.name;
        btn._iconWrapper = iconWrapper;
        btn._delegate = {
            app,
            appId: btn._appId,
            isFolderItem: true,
            inFolder: true,
            folderId: this._folder.id,
            actor: btn,
            button: btn,
            getDragActor: () => this._cloneIcon(btn),
            getDragActorSource: () => iconWrapper
        };

        btn.connectObject(
            'notify::hover', () => btn.set_style(btn.hover && !this._drag ? CELL_HOVER : CELL_IDLE),
            'clicked', () => {
                app.activate();
                this._menu.hide();
            },
            'button-press-event', (_actor, event) => this._onItemPress(btn, app, event),
            this
        );

        btn._draggable = DND.makeDraggable(btn, { restoreOnSuccess: false, manualMode: Settings.lockIcons });
        btn._draggable.connectObject(
            'drag-begin', () => this._beginDrag(btn),
            'drag-cancelled', () => this._finishDrag(),
            'drag-end', () => this._finishDrag(),
            this
        );
        return btn;
    }

    _onItemPress(btn, app, event) {
        if (event.get_button() !== Clutter.BUTTON_SECONDARY) return Clutter.EVENT_PROPAGATE;

        const dockUI = this._dockUI;
        if (dockUI.activeContextMenu) dockUI.activeContextMenu.hide();
        dockUI.activeContextMenu = new AppContextMenu(dockUI, app, btn);
        dockUI.activeContextMenu.show(dockUI.dockPosition);
        return Clutter.EVENT_STOP;
    }

    _syncIndicators() {
        this._items.forEach((btn, appId) => {
            if (btn._indicator) btn._indicator.destroy();
            btn._indicator = this._buildIndicator(this._appSystem.lookup_app(appId));
            if (btn._indicator) btn._iconWrapper.add_child(btn._indicator);
        });
    }

    _buildIndicator(app) {
        if (!app || !Settings.showRunningIndicators || app.get_state() !== Shell.AppState.RUNNING) return null;

        const windows = app.get_windows();
        const style = Settings.indicatorStyle || 'dot';
        const count = (style === 'line' || style === 'windows') ? 1 : Math.max(1, windows.length);
        const indicator = createIndicatorBox(
            this._dockUI.dockPosition,
            false,
            getIndicatorProps(this._dockUI, app),
            count,
            this._iconSize,
            windows.includes(global.display.get_focus_window())
        );
        indicator.y_align = Clutter.ActorAlign.END;
        return indicator;
    }

    _cloneIcon(btn) {
        const clone = new Clutter.Clone({ source: btn._iconWrapper, reactive: false });
        clone.set_size(this._iconSize, this._iconSize);
        return clone;
    }

    _isInsideMenu(x, y) {
        const [left, top] = this._menu.menuContainer.get_transformed_position();
        const [width, height] = this._menu.menuContainer.get_transformed_size();
        const margin = MENU_MARGIN * Settings.uiScale;
        return x >= left - margin && x <= left + width + margin && y >= top - margin && y <= top + height + margin;
    }

    _indexAt(x, y, count) {
        const [, localX, localY] = this._grid.transform_stage_point(x, y);
        const column = Math.max(0, Math.min(COLUMNS - 1, Math.floor(localX / this._pitch)));
        const lastRow = Math.floor((count - 1) / COLUMNS);
        const row = Math.max(0, Math.min(lastRow, Math.floor(localY / this._pitch)));
        return Math.min(count - 1, row * COLUMNS + column);
    }

    _scrollAdjustment() {
        return this.actor.vadjustment || this.actor.get_vscroll_bar().get_adjustment();
    }

    _scrollNearEdge(y) {
        const [, top] = this.actor.get_transformed_position();
        const [, height] = this.actor.get_transformed_size();
        const edge = SCROLL_EDGE * Settings.uiScale;
        const adjustment = this._scrollAdjustment();
        if (y < top + edge) adjustment.value -= SCROLL_STEP;
        else if (y > top + height - edge) adjustment.value += SCROLL_STEP;
    }

    _beginDrag(btn) {
        this._drag = { btn, appId: btn._appId, order: this._order, isInside: true, isReleased: false };
        btn.remove_transition('opacity');
        btn.opacity = 0;
        btn.set_scale(1, 1);
        this._items.forEach(item => item.set_style(CELL_IDLE));
    }

    _onDragMotion({ source, x, y }) {
        if (this.actor.is_mapped()) {
            if (this._drag) this._trackItem(x, y);
            else if (this.acceptsApp(source)) this._trackIncoming(x, y);
        }
        return DND.DragMotionResult.CONTINUE;
    }

    _trackItem(x, y) {
        const drag = this._drag;
        const { length } = this._order;
        drag.isInside = this._isInsideMenu(x, y);
        if (drag.isInside) this._scrollNearEdge(y);

        const index = drag.isInside ? this._indexAt(x, y, length) : length - 1;
        const order = moveInOrder(this._order, drag.appId, index);
        if (isSameOrder(order, drag.order)) return;
        drag.order = order;
        this._arrange(order, length);
    }

    _trackIncoming(x, y) {
        const index = this._isInsideMenu(x, y) ? this._indexAt(x, y, this._order.length + 1) : -1;
        if (index !== -1) this._scrollNearEdge(y);
        if (index === (this._preview ? this._preview.index : -1)) return;

        this._preview = index === -1 ? null : { index };
        const order = [...this._order];
        if (this._preview) order.splice(index, 0, null);
        this._arrange(order, order.length);
    }

    _onDragDrop({ dropActor }) {
        const center = centerOf(dropActor);
        if (this._drag) {
            this._drag.isReleased = true;
            this._drag.releasedAt = center;
        } else if (this._preview) {
            this._incoming = center;
        }
        return DND.DragDropResult.CONTINUE;
    }

    _finishDrag() {
        const drag = this._drag;
        if (!drag) return;
        this._drag = null;

        const dragActor = drag.btn._draggable._dragActor;
        const isDragActorAlive = isActorAlive(dragActor);
        const landsFrom = drag.releasedAt || (isDragActorAlive ? centerOf(dragActor) : centerOf(drag.btn));
        if (isDragActorAlive) dragActor.opacity = 0;

        const isStillInFolder = this._folder.apps.includes(drag.appId);
        if (isStillInFolder && drag.isReleased && !drag.isInside) {
            this._dockUI.folderManager.removeAppFromFolder(this._folder.id, drag.appId);
            return;
        }
        if (isStillInFolder && drag.isReleased) this._saveOrder(drag.order);
        this.refresh();
        if (isStillInFolder) this._land(drag.btn, landsFrom);
    }

    _saveOrder(order) {
        if (isSameOrder(order, this._order)) return;

        const pending = [...order];
        this._folder.apps = [...new Set(this._folder.apps)].map(appId => (order.includes(appId) ? pending.shift() : appId));
        this._dockUI.folderManager.saveFolders();
        this._dockUI.queueRender('incremental');
    }

    _landIncoming() {
        const incoming = this._incoming;
        this._incoming = null;
        if (incoming && this._items.has(incoming.appId)) this._land(this._items.get(incoming.appId), incoming);
    }

    _land(btn, from) {
        const [gridX, gridY] = this._grid.get_transformed_position();
        const half = this._iconSize / 2;
        const clone = this._cloneIcon(btn);
        clone.set_position(from.x - half, from.y - half);
        Main.layoutManager.uiGroup.add_child(clone);
        this._flights.add(clone);

        btn.opacity = 0;
        clone.ease({
            x: gridX + btn._slot.x + this._cell / 2 - half,
            y: gridY + btn._slot.y + this._cell / 2 - half,
            duration: FLIGHT_MS,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            onStopped: () => {
                this._flights.delete(clone);
                clone.destroy();
                if (isActorAlive(btn)) btn.opacity = 255;
            }
        });
    }

    destroy() {
        DND.removeDragMonitor(this._monitor);
        this._appSystem.disconnectObject(this);
        this._flights.forEach(clone => clone.remove_all_transitions());
        this._items.forEach(btn => {
            btn.disconnectObject(this);
            btn._draggable.disconnectObject(this);
        });
        this._items.clear();
        this._drag = null;
    }
}
