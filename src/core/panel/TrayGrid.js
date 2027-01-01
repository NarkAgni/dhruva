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
import { PanelPreview, slotWidth } from './TraySlots.js';
import { HoverHint } from '../../ui/shared/HoverHint.js';
import { isActorAlive, setBoxVertical } from '../Utils.js';
import { TRAY_CELL, TRAY_COLUMNS, TRAY_GAP, insertionIndex, layoutShelf, wideSpan } from './TrayLayout.js';
import {
    NAME_DELAY_MS, centerOf, createScroller, flyClone, growIn, isNearActor, isSameOrder, moveToSlot, scrollAtEdge, setScrollFade
} from '../../ui/shared/GridMotion.js';


const LINE_GAP = 12;
const TITLE_GAP = 7;
const DOT_SIZE = 5;
const REORDER_DISTANCE = 8;


function isSameShelves(a, b) {
    return isSameOrder(a.tray, b.tray) && isSameOrder(a.panel, b.panel);
}

export class TrayGrid {
    constructor({ dockUI, slots, trayManager, layer, onDragCancelled, onRearranged, onPanelItemClicked }) {
        this._dockUI = dockUI;
        this._slots = slots;
        this._trayManager = trayManager;
        this._onDragCancelled = onDragCancelled;
        this._onRearranged = onRearranged;
        this._onPanelItemClicked = onPanelItemClicked;
        this._cell = TRAY_CELL * Settings.uiScale;
        this._gap = TRAY_GAP * Settings.uiScale;
        this._pitch = this._cell + this._gap;
        this._width = TRAY_COLUMNS * this._pitch - this._gap;

        this._items = new Map();
        this._dots = [];
        this._shelves = { tray: [], panel: [] };
        this._flights = new Set();
        this._drag = null;
        this._landing = null;
        this._panelTop = 0;
        this._height = 0;
        this._hint = new HoverHint(layer, NAME_DELAY_MS);

        this._canvas = new St.Widget({ layout_manager: new Clutter.FixedLayout() });
        this._emptyLabel = new St.Label({ text: _('No icons in the tray'), style_class: 'dhruva-tray-empty' });
        this._line = new St.Widget({ style_class: 'dhruva-tray-line', width: this._width });
        this._title = new St.Label({ text: _('On panel'), style_class: 'dhruva-overflow-title' });
        this._ghost = new St.Widget({ style_class: 'dhruva-tray-ghost', visible: false });
        for (const child of [this._emptyLabel, this._line, this._title, this._ghost]) this._canvas.add_child(child);

        this._viewport = new St.BoxLayout();
        setBoxVertical(this._viewport, true);
        this._viewport.add_child(this._canvas);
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
        const { height: natural } = this._canvas;
        const height = Math.min(natural, maxHeight);
        if (this._height === height) return;
        this._height = height;
        setScrollFade(this.actor, natural > maxHeight);
        this.actor.set_height(height);
    }

    refresh({ tray, panel }) {
        const isFirstFill = this._items.size === 0;
        const names = new Set([...tray, ...panel].map(({ name }) => name));
        for (const [name, item] of this._items) {
            if (!names.has(name)) this._removeItem(name, item);
        }

        for (const [entries, isOnPanel] of [[tray, false], [panel, true]]) {
            for (const entry of entries) this._syncItem(entry, isOnPanel, !isFirstFill);
        }

        this._shelves = { tray: tray.map(({ name }) => name), panel: panel.map(({ name }) => name) };
        this._measure();
        this._arrange(this._shelves);
        this._landItem();
    }

    sync() {
        if (this._measure()) this._arrange(this._drag ? this._drag.shelves : this._shelves);
    }

    _measure() {
        let isChanged = false;
        for (const item of this._items.values()) {
            if (item._preview) item._preview.sync();
            if (item._entry.isIconLike) continue;
            const width = item._preview ? item._preview.width : slotWidth(item._content);
            const span = wideSpan(width, this._pitch, this._gap, item._span);
            if (span === item._span) continue;
            item._span = span;
            isChanged = true;
        }
        return isChanged;
    }

    _layout(names, isStretched) {
        return layoutShelf(names.map(name => this._items.get(name)._span), { cell: this._cell, gap: this._gap, isStretched });
    }

    _arrange({ tray, panel }) {
        const scale = Settings.uiScale;
        const trayLayout = this._layout(tray, true);
        const panelLayout = this._layout(panel, false);
        const [, titleHeight] = this._title.get_preferred_height(-1);
        const lineTop = trayLayout.height + LINE_GAP * scale;
        const titleTop = lineTop + LINE_GAP * scale;
        this._panelTop = Math.round(titleTop + titleHeight + TITLE_GAP * scale);

        moveToSlot(this._line, { x: 0, y: lineTop });
        moveToSlot(this._title, { x: 0, y: titleTop });
        this._placeItems(tray, trayLayout.slots, 0);
        this._placeItems(panel, panelLayout.slots, this._panelTop);
        this._placeDots(panelLayout.emptyCells);
        this._syncEmptyLabel(tray.length === 0);
        this._syncGhost();
        this._canvas.set_size(this._width, this._panelTop + panelLayout.height);
    }

    _placeItems(names, slots, top) {
        names.forEach((name, index) => {
            const { x, y, width } = slots[index];
            const item = this._items.get(name);
            item.set_size(width, this._cell);
            moveToSlot(item, { x, y: y + top, width });
        });
    }

    _placeDots(cells) {
        const size = DOT_SIZE * Settings.uiScale;
        while (this._dots.length < cells.length) {
            const dot = new St.Widget({ style_class: 'dhruva-tray-dot', width: size, height: size });
            this._dots.push(dot);
            this._canvas.insert_child_at_index(dot, 0);
        }
        const inset = Math.round((this._cell - size) / 2);
        this._dots.forEach((dot, index) => {
            dot.visible = index < cells.length;
            if (!dot.visible) return;
            const { row, column } = cells[index];
            dot.set_position(column * this._pitch + inset, this._panelTop + row * this._pitch + inset);
        });
    }

    _syncEmptyLabel(isEmpty) {
        this._emptyLabel.visible = isEmpty;
        const [, width] = this._emptyLabel.get_preferred_width(-1);
        const [, height] = this._emptyLabel.get_preferred_height(-1);
        this._emptyLabel.set_position(Math.round((this._width - width) / 2), Math.round((this._cell - height) / 2));
    }

    _syncGhost() {
        this._ghost.visible = this.isDragging();
        if (!this._ghost.visible) return;
        const { x, y, width } = this._drag.item._slot;
        this._ghost.set_position(x, y);
        this._ghost.set_size(width, this._cell);
    }

    _syncItem(entry, isOnPanel, isAnimated) {
        const known = this._items.get(entry.name);
        const item = known || this._createItem(entry.name);
        const source = isOnPanel ? entry.actor : this._slots.get(entry.name);
        const isCurrent = item._source === source && item._entry.isIconLike === entry.isIconLike;
        item._entry = entry;
        if (!isCurrent) this._setContent(item, source, isOnPanel);
        if (!known && isAnimated) growIn(item);
    }

    _setContent(item, source, isOnPanel) {
        if (item._preview) item._preview.actor.destroy();
        const { isIconLike, displayName } = item._entry;
        item._source = source;
        item._preview = isOnPanel ? new PanelPreview(item._entry) : null;
        item._content = isOnPanel ? item._preview.actor : source;
        item._span = 1;
        item.set_child(item._content);
        item.accessible_name = displayName;
        item.style_class = ['dhruva-tray-cell', isIconLike ? '' : 'wide', isOnPanel ? 'on-panel' : ''].filter(Boolean).join(' ');
    }

    _createItem(name) {
        const item = new St.Button({
            can_focus: false,
            track_hover: true,
            button_mask: St.ButtonMask.ONE | St.ButtonMask.TWO | St.ButtonMask.THREE,
        });
        item._name = name;
        item._source = null;
        item._preview = null;
        item.set_pivot_point(0.5, 0.5);
        this._forwardClicks(item);
        this._makeMovable(item);
        this._items.set(name, item);
        this._canvas.add_child(item);
        return item;
    }

    _removeItem(name, item) {
        this._items.delete(name);
        this._disconnectItem(item);
        item.destroy();
    }

    _forwardClicks(item) {
        let press = null;
        item.connectObject(
            'notify::hover', () => {
                if (item.hover && !this._drag) this._hint.schedule(item, item._entry.displayName);
                else this._hint.hide();
            },
            'button-press-event', (_actor, event) => {
                press = event;
                return Clutter.EVENT_PROPAGATE;
            },
            'clicked', () => {
                const { indicator } = item._entry;
                const { menu } = indicator;
                const wasOpen = Boolean(menu) && menu.isOpen;
                const events = [press, Clutter.get_current_event()].filter(Boolean);
                press = null;
                this._hint.hide();
                if (item._preview) this._onPanelItemClicked();
                for (const event of events) indicator.event(event, false);
                if (menu && menu.isOpen === wasOpen) menu.toggle();
            },
            this
        );
    }

    _makeMovable(item) {
        item._delegate = {
            isTrayItem: true,
            actor: item,
            getDragActor: () => this._cloneContent(item),
            getDragActorSource: () => item._content,
        };
        item._draggable = DND.makeDraggable(item, { restoreOnSuccess: false });
        item._draggable.connectObject(
            'drag-begin', () => this._beginDrag(item),
            'drag-cancelled', () => this._finishDrag(),
            'drag-end', () => this._finishDrag(),
            this
        );
    }

    _disconnectItem(item) {
        item.disconnectObject(this);
        item._draggable.disconnectObject(this);
    }

    _cloneContent(item) {
        const [width, height] = item._content.get_size();
        return new Clutter.Clone({ source: item._content, reactive: false, width, height });
    }

    _setDockHeld(isHeld) {
        const { autoHideManager } = this._dockUI;
        if (!autoHideManager) return;
        autoHideManager.setTrayDragging(isHeld);
        if (isHeld) autoHideManager.show();
    }

    _beginDrag(item) {
        this._hint.hide();
        this._drag = { item, name: item._name, shelves: this._shelves, isReleased: false, releasedAt: null, turn: null };
        item.remove_transition('opacity');
        item.opacity = 0;
        this._syncGhost();
        this._setDockHeld(true);
    }

    _shelvesAt(x, y) {
        const { name } = this._drag;
        const others = {
            tray: this._shelves.tray.filter(other => other !== name),
            panel: this._shelves.panel.filter(other => other !== name),
        };
        if (isNearActor(this._dockUI.bgActor, x, y, 0)) {
            others.panel.push(name);
            return others;
        }
        if (!isNearActor(this.actor, x, y, this._cell)) return this._shelves;

        const [, localX, localY] = this._canvas.transform_stage_point(x, y);
        const shelf = localY > this._line._slot.y ? 'panel' : 'tray';
        const slots = others[shelf].map(other => this._items.get(other)._slot);
        others[shelf].splice(insertionIndex(slots, localX, localY, this._cell, this._gap), 0, name);
        return others;
    }

    _onDragMotion({ x, y }) {
        if (this._drag) {
            const { shelves, turn } = this._drag;
            scrollAtEdge(this.actor, y);
            if (!turn || Math.hypot(x - turn.x, y - turn.y) >= REORDER_DISTANCE * Settings.uiScale) {
                const next = this._shelvesAt(x, y);
                if (!isSameShelves(next, shelves)) {
                    this._drag.turn = { x, y };
                    this._drag.shelves = next;
                    this._arrange(next);
                }
            }
        }
        return DND.DragMotionResult.CONTINUE;
    }

    _onDragDrop({ dropActor }) {
        if (this._drag) {
            this._drag.isReleased = true;
            this._drag.releasedAt = centerOf(dropActor);
        }
        return DND.DragDropResult.CONTINUE;
    }

    _finishDrag() {
        const drag = this._drag;
        if (!drag) return;
        this._drag = null;
        this._setDockHeld(false);

        const { item, name, shelves, isReleased, releasedAt } = drag;
        const dragActor = item._draggable._dragActor;
        const isDragActorAlive = isActorAlive(dragActor);
        this._landing = { name, from: releasedAt || centerOf(isDragActorAlive ? dragActor : item) };
        if (isDragActorAlive) dragActor.opacity = 0;

        if (isReleased && !isSameShelves(shelves, this._shelves)) {
            this._trayManager.saveShelves(shelves, name);
            this._onRearranged();
        } else {
            this._onDragCancelled();
        }
    }

    _landItem() {
        const landing = this._landing;
        this._landing = null;
        if (!landing || !this._items.has(landing.name)) return;

        const item = this._items.get(landing.name);
        const [canvasX, canvasY] = this._canvas.get_transformed_position();
        const { x, y, width } = item._slot;
        const clone = this._cloneContent(item);
        this._flights.add(clone);
        flyClone(clone, landing.from, { x: canvasX + x + width / 2, y: canvasY + y + this._cell / 2 }, () => {
            this._flights.delete(clone);
            if (isActorAlive(item)) item.opacity = 255;
        });
    }

    destroy() {
        DND.removeDragMonitor(this._monitor);
        if (this._drag) this._setDockHeld(false);
        this._drag = null;
        this._hint.destroy();
        this._flights.forEach(clone => clone.remove_all_transitions());
        this._items.forEach(item => {
            this._disconnectItem(item);
            if (!item._preview) item.set_child(null);
        });
        this._items.clear();
        this._dots = [];
        this.actor.destroy();
    }
}
