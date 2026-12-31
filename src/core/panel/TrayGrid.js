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
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

import { Settings } from '../SettingsManager.js';
import { isActorAlive, setBoxVertical } from '../Utils.js';
import { centerOf, createScroller, flyClone, growIn, isSameOrder, moveInOrder, moveToSlot, setScrollFade } from '../../ui/shared/GridMotion.js';


const COLUMNS = 4;
const CELL_SIZE = 34;
const CELL_GAP = 4;


export class TrayGrid {
    constructor({ dockUI, slots, trayManager, showPin, hidePin, onDragFinished }) {
        this._dockUI = dockUI;
        this._slots = slots;
        this._trayManager = trayManager;
        this._onDragFinished = onDragFinished;
        this._showPin = showPin;
        this._hidePin = hidePin;
        this._cell = CELL_SIZE * Settings.uiScale;
        this._pitch = (CELL_SIZE + CELL_GAP) * Settings.uiScale;

        this._items = new Map();
        this._order = [];
        this._flights = new Set();
        this._drag = null;
        this._width = 0;
        this._height = 0;

        this._grid = new St.Widget({ layout_manager: new Clutter.FixedLayout(), x_align: Clutter.ActorAlign.CENTER });
        this._wideList = new St.BoxLayout({ style_class: 'dhruva-tray-wide-list', x_expand: true });
        setBoxVertical(this._wideList, true);
        this._emptyLabel = new St.Label({
            text: _('No icons in the tray'),
            style_class: 'dhruva-tray-empty',
            x_align: Clutter.ActorAlign.CENTER,
        });

        this._viewport = new St.BoxLayout({ style_class: 'dhruva-tray-content', x_expand: true });
        setBoxVertical(this._viewport, true);
        for (const child of [this._grid, this._wideList, this._emptyLabel]) this._viewport.add_child(child);
        this.actor = createScroller(this._viewport);

        this._monitor = {
            dragMotion: event => this._onDragMotion(event),
            dragDrop: event => this._onDragDrop(event),
        };
        DND.addDragMonitor(this._monitor);
    }

    isDragging() {
        return this._drag !== null;
    }

    setMaxHeight(maxHeight) {
        const [, natural] = this._viewport.get_preferred_height(-1);
        const height = Math.min(natural, maxHeight);
        if (this._height === height) return;
        this._height = height;
        setScrollFade(this.actor, natural > maxHeight);
        this.actor.set_height(height);
    }

    refresh({ tray }) {
        const isFirstFill = this._items.size === 0;
        for (const [name, item] of this._items) {
            if (!tray.some(entry => entry.name === name && this._slots.get(name) === item._slotActor)) this._removeItem(name, item);
        }

        const wide = tray.filter(entry => !entry.isIconLike);
        const icons = tray.filter(entry => entry.isIconLike);
        for (const entry of tray) {
            if (!this._items.has(entry.name)) this._addItem(entry, !isFirstFill);
        }
        wide.forEach(({ name }, index) => this._wideList.set_child_at_index(this._items.get(name), index));

        this._order = icons.map(({ name }) => name);
        this._arrange(this._order);
        this._grid.visible = icons.length > 0;
        this._wideList.visible = wide.length > 0;
        this._emptyLabel.visible = tray.length === 0;
    }

    _slotAt(index, count) {
        const row = Math.floor(index / COLUMNS);
        return { x: this._rowStart(row, count) + (index % COLUMNS) * this._pitch, y: row * this._pitch };
    }

    _rowStart(row, count) {
        const inRow = Math.min(COLUMNS, count - row * COLUMNS);
        return Math.round((Math.min(COLUMNS, count) - inRow) * this._pitch / 2);
    }

    _arrange(order) {
        const gap = this._pitch - this._cell;
        const width = Math.max(0, Math.min(order.length, COLUMNS) * this._pitch - gap);
        const height = Math.max(0, Math.ceil(order.length / COLUMNS) * this._pitch - gap);
        const shift = this._width === 0 ? 0 : (width - this._width) / 2;
        this._width = width;
        this._grid.set_size(width, height);
        order.forEach((name, index) => moveToSlot(this._items.get(name), this._slotAt(index, order.length), shift));
    }

    _addItem(entry, isAnimated) {
        const slot = this._slots.get(entry.name);
        slot.translation_x = 0;
        const item = new St.Button({
            child: slot,
            can_focus: false,
            track_hover: true,
            accessible_name: entry.displayName,
            button_mask: St.ButtonMask.ONE | St.ButtonMask.TWO | St.ButtonMask.THREE,
            style_class: entry.isIconLike ? 'dhruva-tray-pill' : 'dhruva-tray-wide-pill',
        });
        item._entryName = entry.name;
        item._slotActor = slot;
        item.set_pivot_point(0.5, 0.5);
        this._forwardClicks(item, entry.indicator);
        this._items.set(entry.name, item);

        if (entry.isIconLike) {
            item.set_size(this._cell, this._cell);
            this._makeMovable(item);
            this._grid.add_child(item);
        } else {
            item.x_expand = true;
            this._wideList.add_child(item);
        }
        if (isAnimated) growIn(item);
    }

    _removeItem(name, item) {
        this._items.delete(name);
        this._disconnectItem(item);
        item.destroy();
    }

    _forwardClicks(item, indicator) {
        let press = null;
        item.connectObject(
            'button-press-event', (_actor, event) => {
                press = event;
                return Clutter.EVENT_PROPAGATE;
            },
            'clicked', () => {
                const { menu } = indicator;
                const wasOpen = Boolean(menu) && menu.isOpen;
                const release = Clutter.get_current_event();
                for (const event of [press, release].filter(Boolean)) indicator.event(event, false);
                press = null;
                if (menu && menu.isOpen === wasOpen) menu.toggle();
            },
            this
        );
    }

    _makeMovable(item) {
        item._delegate = {
            isTrayItem: true,
            actor: item,
            getDragActor: () => this._cloneIcon(item),
            getDragActorSource: () => item._slotActor,
        };
        item._draggable = DND.makeDraggable(item, { restoreOnSuccess: false });
        item._draggable.connectObject(
            'drag-begin', () => this._beginDrag(item),
            'drag-cancelled', () => this._finishDrag(),
            'drag-end', (_source, _time, accepted) => this._finishDrag(accepted),
            this
        );
    }

    _disconnectItem(item) {
        item.disconnectObject(this);
        if (item._draggable) item._draggable.disconnectObject(this);
    }

    _cloneIcon(item) {
        const [width, height] = item._slotActor.get_size();
        return new Clutter.Clone({ source: item._slotActor, reactive: false, width, height });
    }

    _setDockHeld(isHeld) {
        const { autoHideManager } = this._dockUI;
        if (!autoHideManager) return;
        autoHideManager.setTrayDragging(isHeld);
        if (isHeld) autoHideManager.show();
    }

    _beginDrag(item) {
        this._drag = { item, name: item._entryName, order: this._order, pin: false, releasedAt: null };
        item.remove_transition('opacity');
        item.opacity = 0;
        this._setDockHeld(true);
        this._showPin(...global.get_pointer());
    }

    _indexAt(x, y) {
        const count = this._order.length;
        const [, localX, localY] = this._grid.transform_stage_point(x, y);
        const lastRow = Math.floor((count - 1) / COLUMNS);
        const row = Math.max(0, Math.min(lastRow, Math.floor(localY / this._pitch)));
        const column = Math.max(0, Math.min(COLUMNS - 1, Math.floor((localX - this._rowStart(row, count)) / this._pitch)));
        return Math.min(count - 1, row * COLUMNS + column);
    }

    _isOverGrid(x, y) {
        const [left, top] = this.actor.get_transformed_position();
        const [width, height] = this.actor.get_transformed_size();
        return x >= left - this._cell && x <= left + width + this._cell && y >= top - this._cell && y <= top + height + this._cell;
    }

    _onDragMotion({ x, y }) {
        if (this._drag) {
            const { name, order } = this._drag;
            const pin = this._showPin(x, y);
            const next = !pin && this._isOverGrid(x, y) ? moveInOrder(this._order, name, this._indexAt(x, y)) : this._order;
            if (!isSameOrder(next, order)) {
                this._drag.order = next;
                this._arrange(next);
            }
            if (pin) return DND.DragMotionResult.MOVE_DROP;
        }
        return DND.DragMotionResult.CONTINUE;
    }

    // The monitor runs before acceptDrop. Let GNOME finish its grab before moving the actor.
    isPinDrop() {
        return Boolean(this._drag?.pin);
    }

    _onDragDrop({ dropActor, clutterEvent }) {
        if (this._drag) {
            this._drag.pin = this._showPin(...clutterEvent.get_coords());
            this._drag.releasedAt = centerOf(dropActor);
        }
        return DND.DragDropResult.CONTINUE;
    }

    _finishDrag(accepted = false) {
        const drag = this._drag;
        if (!drag) return;
        this._drag = null;
        this._setDockHeld(false);
        this._hidePin();

        const { item, order, releasedAt } = drag;
        if (accepted && drag.pin) {
            item.opacity = 255;
            this._trayManager.moveToPanel(drag.name);
            return;
        }
        const dragActor = item._draggable._dragActor;
        const isDragActorAlive = isActorAlive(dragActor);
        const landsFrom = releasedAt || centerOf(isDragActorAlive ? dragActor : item);
        if (isDragActorAlive) dragActor.opacity = 0;

        if (accepted && !isSameOrder(order, this._order)) this._trayManager.saveTrayOrder(order);
        this._onDragFinished();
        if (this._items.get(drag.name) === item) this._land(item, landsFrom);
    }

    _land(item, from) {
        const [gridX, gridY] = this._grid.get_transformed_position();
        const clone = this._cloneIcon(item);
        const target = { x: gridX + item._slot.x + this._cell / 2, y: gridY + item._slot.y + this._cell / 2 };
        this._flights.add(clone);
        flyClone(clone, from, target, () => {
            this._flights.delete(clone);
            if (isActorAlive(item)) item.opacity = 255;
        });
    }

    destroy() {
        DND.removeDragMonitor(this._monitor);
        if (this._drag) {
            this._hidePin();
            this._setDockHeld(false);
        }
        this._drag = null;
        this._flights.forEach(clone => clone.remove_all_transitions());
        this._items.forEach(item => {
            this._disconnectItem(item);
            item.set_child(null);
        });
        this._items.clear();
        this.actor.destroy();
    }
}
