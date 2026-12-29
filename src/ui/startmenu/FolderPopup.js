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
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

import { isActorAlive } from '../../core/Utils.js';
import { Settings } from '../../core/SettingsManager.js';
import { TimeoutTracker } from '../../core/TimeoutTracker.js';
import { vbox, hbox, label, iconButton, button, appIcon, onSecondaryClick, isKeyboardEvent, animateIcon, revealOnFocus, EDGE_PADDING } from './StartMenuWidgets.js';
import {
    centerOf, createScroller, flyClone, gridIndexAt, growIn, isNearActor, isSameOrder, moveInOrder, moveToSlot, scrollAtEdge, setScrollFade, shrinkOut,
} from '../shared/GridMotion.js';


const COLUMNS = 4;
const CELL_WIDTH = 116;
const CELL_GAP = 4;
const ICON_SIZE = 48;
const HEADER_SIDE = 42;
const POPUP_MARGIN = 24;
const DROP_MARGIN = 12;
const SCROLL_INTERVAL_MS = 24;


export class FolderPopup {
    constructor(menu) {
        this._menu = menu;
        this._key = null;
        this._item = null;
        this._cells = new Map();
        this._order = [];
        this._flights = new Set();
        this._drag = null;
        this._outgoing = null;
        this._returnFocus = null;
        this._entry = null;
        this._width = 0;
        this._cellWidth = CELL_WIDTH * Settings.uiScale;
        this._cellHeight = 0;
        this._maxHeight = Infinity;
        this._scrollId = 0;
        this._timers = new TimeoutTracker();
        this._monitor = { dragMotion: event => this._onDragMotion(event), dragDrop: event => this._onDragDrop(event) };

        this._title = label('', 'dhruva-start-folder-title', { x_expand: true, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER });
        this._header = hbox('spacing: 8px;', { x_expand: true });
        this._header.add_child(new St.Widget({ width: HEADER_SIDE * Settings.uiScale }));
        this._header.add_child(this._title);
        this._header.add_child(iconButton('document-edit-symbolic', _('Rename'), () => this._startRename(), this));

        this._grid = new St.Widget({ layout_manager: new Clutter.FixedLayout() });
        const viewport = vbox('', { x_align: Clutter.ActorAlign.CENTER });
        viewport.add_child(this._grid);
        this._scroller = revealOnFocus(createScroller(viewport));

        this.box = vbox('spacing: 12px;', { style_class: 'dhruva-start-folder-popup', reactive: true, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER });
        this.box.add_child(this._header);
        this.box.add_child(this._scroller);

        this.layer = new St.Widget({
            style: `padding-right: ${EDGE_PADDING}px;`,
            layout_manager: new Clutter.BinLayout(),
            reactive: true,
            visible: false,
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.FILL,
            y_align: Clutter.ActorAlign.FILL,
        });
        this.layer.add_child(this.box);
    }

    get isOpen() {
        return this._key !== null;
    }

    show(key) {
        const item = this._menu.data.pinnedFolder(key);
        if (!item) return;

        this._clear();
        this._returnFocus = isKeyboardEvent() ? global.stage.key_focus : null;
        this._key = key;
        this.layer.set({ opacity: 0, visible: true });
        this._sync(item);
        this._menu.showPopup(this.layer, this.box, this._menu.pinnedCell(key));
        this._menu.dimContent(true);
        if (this._returnFocus) this._grid.navigate_focus(null, St.DirectionType.TAB_FORWARD, false);
    }

    refresh() {
        if (this._drag) return;
        if (this.isOpen) {
            const item = this._menu.data.pinnedFolder(this._key);
            if (item) this._sync(item);
            else this.hide();
        }
        this._landOutgoing();
    }

    hide() {
        if (!this.isOpen) return;
        this._key = null;
        this._stopDrag();
        this._menu.dimContent(false);
        this._menu.hidePopup(this.layer, this.box, () => this._clear());
        this._menu.restoreFocus(this._returnFocus);
        this._returnFocus = null;
    }

    _clear() {
        this._stopDrag();
        this._endRename();
        this._flights.forEach(clone => clone.remove_all_transitions());
        this._cells.forEach(cell => this._releaseCell(cell));
        this._cells.clear();
        this._grid.destroy_all_children();
        this._order = [];
        this._width = 0;
    }

    _sync(item) {
        const isFirstFill = this._cells.size === 0;
        const apps = new Map(item.apps.map(app => [app.get_id(), app]));
        const order = [...apps.keys()];
        this._item = item;
        this._title.text = item.folder.name;

        for (const [appId, cell] of this._cells) {
            if (!apps.has(appId)) this._removeCell(appId, cell);
        }
        apps.forEach((app, appId) => {
            if (this._cells.has(appId)) return;
            const cell = this._buildCell(app);
            this._cells.set(appId, cell);
            this._grid.add_child(cell);
            if (isFirstFill) this._cellHeight = Math.max(this._cellHeight, cell.get_preferred_height(this._cellWidth)[1]);
            else growIn(cell);
        });
        this._cells.forEach(cell => cell.set_size(this._cellWidth, this._cellHeight));

        this._order = order;
        this._syncMaxHeight();
        this._arrange(order);
    }

    _arrange(order) {
        const columns = Math.max(1, Math.min(order.length, COLUMNS));
        const rows = Math.max(1, Math.ceil(order.length / COLUMNS));
        const gap = CELL_GAP * Settings.uiScale;
        const width = columns * (this._cellWidth + gap) - gap;
        const height = rows * (this._cellHeight + gap) - gap;
        const shift = this._width === 0 ? 0 : (width - this._width) / 2;
        this._width = width;
        this._grid.set_size(width, height);

        setScrollFade(this._scroller, height > this._maxHeight);
        this._scroller.set_height(Math.min(height, this._maxHeight));

        order.forEach((appId, index) => moveToSlot(this._cells.get(appId), {
            x: (index % COLUMNS) * (this._cellWidth + gap),
            y: Math.floor(index / COLUMNS) * (this._cellHeight + gap),
        }, shift));
    }

    _syncMaxHeight() {
        const chrome = this.box.get_preferred_height(-1)[1] - this._scroller.get_preferred_height(-1)[1];
        const available = this._menu.contentHeight - chrome - POPUP_MARGIN * 2 * Settings.uiScale;
        this._maxHeight = Math.max(this._cellHeight, available);
    }

    _buildCell(app) {
        const appId = app.get_id();
        const icon = appIcon(app, ICON_SIZE);
        const content = vbox('spacing: 8px;', { x_expand: true });
        content.add_child(icon);
        content.add_child(label(app.get_name(), 'dhruva-start-cell-label', { x_align: Clutter.ActorAlign.CENTER }));

        const cell = animateIcon(button('dhruva-start-item', content, () => this._menu.launchApp(app), this), icon, this);
        cell.set_pivot_point(0.5, 0.5);
        cell._icon = icon;
        cell._delegate = {
            getDragActor: () => this._cloneIcon(cell),
            getDragActorSource: () => icon,
        };
        onSecondaryClick(cell, (x, y) => this._menu.showContextMenu([
            ...this._menu.appMenuItems(app),
            { text: _('Remove from Folder'), icon: 'list-remove-symbolic', run: () => this._removeApp(appId, centerOf(icon)) },
        ], x, y), this);

        cell._draggable = DND.makeDraggable(cell);
        cell._draggable.connectObject(
            'drag-begin', () => this._beginDrag(appId, cell),
            'drag-cancelled', () => this._finishDrag(),
            'drag-end', () => this._finishDrag(),
            this
        );
        return cell;
    }

    _releaseCell(cell) {
        cell.disconnectObject(this);
        cell._draggable.disconnectObject(this);
    }

    _removeCell(appId, cell) {
        this._cells.delete(appId);
        this._releaseCell(cell);
        cell.reactive = false;
        if (cell.opacity === 0) cell.destroy();
        else shrinkOut(cell);
    }

    _cloneIcon(cell) {
        const [width, height] = cell._icon.get_size();
        return new Clutter.Clone({ source: cell._icon, reactive: false, width, height });
    }

    _beginDrag(appId, cell) {
        this._drag = { appId, cell, order: this._order, isInside: true, releasedAt: null };
        cell.remove_transition('opacity');
        cell.opacity = 0;
        DND.addDragMonitor(this._monitor);
    }

    _stopDrag() {
        if (this._drag) DND.removeDragMonitor(this._monitor);
        this._drag = null;
        this._stopScroll();
    }

    _stopScroll() {
        if (this._scrollId) this._timers.remove(this._scrollId);
        this._scrollId = 0;
    }

    _onDragMotion({ x, y }) {
        this._stopScroll();
        if (this._trackDrag(x, y)) {
            this._scrollId = this._timers.addTimeout(GLib.PRIORITY_DEFAULT, SCROLL_INTERVAL_MS, () => {
                if (this._trackDrag(x, y)) return GLib.SOURCE_CONTINUE;
                this._scrollId = 0;
                return GLib.SOURCE_REMOVE;
            });
        }
        return DND.DragMotionResult.CONTINUE;
    }

    _trackDrag(x, y) {
        const drag = this._drag;
        const { length } = this._order;
        drag.isInside = isNearActor(this.box, x, y, DROP_MARGIN * Settings.uiScale);
        const isScrolling = drag.isInside && scrollAtEdge(this._scroller, y);

        const gap = CELL_GAP * Settings.uiScale;
        const index = drag.isInside ? gridIndexAt(this._grid, x, y, this._cellWidth + gap, this._cellHeight + gap, COLUMNS, length) : length - 1;
        const order = moveInOrder(this._order, drag.appId, index);
        if (!isSameOrder(order, drag.order)) {
            drag.order = order;
            this._arrange(order);
        }
        return isScrolling;
    }

    _onDragDrop({ dropActor }) {
        this._drag.releasedAt = centerOf(dropActor);
        return DND.DragDropResult.CONTINUE;
    }

    _finishDrag() {
        const drag = this._drag;
        if (!drag) return;
        this._stopDrag();

        const { appId, cell, order, isInside, releasedAt } = drag;
        const dragActor = cell._draggable._dragActor;
        const isDragActorAlive = isActorAlive(dragActor);
        const landsFrom = releasedAt || centerOf(isDragActorAlive ? dragActor : cell);
        if (isDragActorAlive) dragActor.opacity = 0;

        if (releasedAt && !isInside) {
            this._removeApp(appId, landsFrom);
            return;
        }
        if (releasedAt && !isSameOrder(order, this._order)) this._menu.data.setFolderApps(this._key, order);
        this.refresh();
        if (this._cells.get(appId) === cell) this._land(cell, landsFrom);
    }

    _removeApp(appId, from) {
        this._outgoing = { appId, from };
        this._menu.data.removeFromFolder(this._key, appId);
    }

    _landOutgoing() {
        const outgoing = this._outgoing;
        this._outgoing = null;
        if (outgoing) this._menu.landPinned(outgoing.appId, outgoing.from);
    }

    _land(cell, from) {
        const [gridX, gridY] = this._grid.get_transformed_position();
        const [, cellY] = cell.get_transformed_position();
        const target = { x: gridX + cell._slot.x + this._cellWidth / 2, y: gridY + cell._slot.y + centerOf(cell._icon).y - cellY };
        const clone = this._cloneIcon(cell);
        this._flights.add(clone);
        cell.opacity = 0;
        flyClone(clone, from, target, () => {
            this._flights.delete(clone);
            if (isActorAlive(cell)) cell.opacity = 255;
        });
    }

    _startRename() {
        if (this._entry) return;
        const entry = new St.Entry({ style_class: 'dhruva-start-rename', text: this._item.folder.name, can_focus: true, x_expand: true });
        entry.clutter_text.connectObject(
            'activate', () => {
                this._finishRename(true);
                this._menu.focusSearch();
            },
            'key-focus-out', () => this._finishRename(true),
            'key-press-event', (_actor, event) => {
                if (event.get_key_symbol() !== Clutter.KEY_Escape) return Clutter.EVENT_PROPAGATE;
                this._finishRename(false);
                this._menu.focusSearch();
                return Clutter.EVENT_STOP;
            },
            this
        );
        this._entry = entry;
        this._title.hide();
        this._header.insert_child_above(entry, this._title);
        entry.grab_key_focus();
        entry.clutter_text.set_selection(0, -1);
    }

    _finishRename(isSaved) {
        const name = this._entry.text;
        this._endRename();
        if (isSaved && this.isOpen) this._menu.data.renameFolder(this._key, name);
    }

    _endRename() {
        const entry = this._entry;
        this._entry = null;
        if (entry) {
            entry.clutter_text.disconnectObject(this);
            entry.destroy();
        }
        this._title.show();
    }

    destroy() {
        this._clear();
        this._timers.destroy();
        this._timers = null;
        this._header.get_last_child().disconnectObject(this);
        this._item = null;
        this._menu = null;
    }
}
