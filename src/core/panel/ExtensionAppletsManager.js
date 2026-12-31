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
import Meta from 'gi://Meta';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import TrayMenu from './TrayMenu.js';
import AppletReorder from './AppletReorder.js';
import { TRAY_KEYS } from './TrayManager.js';
import { TimeoutTracker } from '../TimeoutTracker.js';
import { HYBRID_PANEL_CONFIG } from '../PanelConfig.js';
import { Settings } from '../SettingsManager.js';
import { isActorAlive, mergeOrder, setBoxVertical } from '../Utils.js';
import { hookPopupGap, unhookPopupGap } from './PopupGap.js';
import { capturePanelScene } from '../../ui/dock/PanelTransitions.js';
import { CHILD_ADDED_SIGNAL, CHILD_REMOVED_SIGNAL, getPanelBoxes, getPanelLeftBox, isExtensionDeactivating } from '../Compat.js';
import { NativeActorState, panelItemMetrics, stylePanelItem } from './NativeActorState.js';


const CFG = HYBRID_PANEL_CONFIG;
const RESYNC_SETTLE_MS = 120;
const ORDER_KEY = 'panel-applet-order';

const TRAY_ARROW_ICONS = {
    BOTTOM: ['pan-up-symbolic', 'pan-down-symbolic'],
    TOP: ['pan-down-symbolic', 'pan-up-symbolic'],
    LEFT: ['pan-end-symbolic', 'pan-start-symbolic'],
    RIGHT: ['pan-start-symbolic', 'pan-end-symbolic'],
};

const ARROW_SIDES = {
    BOTTOM: St.Side.BOTTOM,
    TOP: St.Side.TOP,
    LEFT: St.Side.LEFT,
    RIGHT: St.Side.RIGHT,
};

export default class ExtensionAppletsManager {
    constructor(panelIntegrator, trayManager) {
        this.panelIntegrator = panelIntegrator;
        this.trayManager = trayManager;
        this.dockUI = panelIntegrator.dockUI;
        this.timers = new TimeoutTracker();

        this.box = null;
        this.leftBox = null;
        this._reorder = new AppletReorder(() => this._saveOrder(), this.dockUI);
        this._applets = [];
        this._trayMenu = null;
        this._isTrayOpen = false;
        this._resyncId = 0;
        this._syncLaterId = 0;
        this._sizeLaterId = 0;
        this._naturalSize = 0;
        this._scene = null;
        this._snapshot = [];
        this._watchedIndicators = new Set();

        Main.extensionManager.connectObject('extension-state-changed', (_manager, extension) => {
            if (isExtensionDeactivating(extension)) this._syncBeforeRedraw();
            else this._queueResync();
        }, this);

        const trayHandlers = TRAY_KEYS.flatMap(key => [`changed::${key}`, () => this._syncBeforeRedraw()]);
        this.dockUI.settings.connectObject(...trayHandlers,
            'changed::tray-icon-size', () => this._styleApplets(),
            'changed::tray-icon-spacing', () => this._styleApplets(), this);
    }

    createBox(isVertical) {
        if (isActorAlive(this.box)) return this.box;

        this.box = new St.BoxLayout({ name: 'DhruvaStolenExtensionsBox', reactive: true });
        this.box._isAppletZone = true;
        setBoxVertical(this.box, isVertical);
        this._anchorBox(isVertical);

        this.leftBox = new St.BoxLayout({
            reactive: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.leftBox._isAppletZone = true;
        setBoxVertical(this.leftBox, isVertical);

        let lastSize = -1;
        this.box.connectObject('notify::allocation', () => {
            const size = Math.round(this.panelIntegrator._isVertical() ? this.box.height : this.box.width);
            if (size >= 0 && Math.abs(size - lastSize) >= 2) {
                lastSize = size;
                this.dockUI.syncPanelSpace();
            }
        }, this);

        for (const zone of [this.box, this.leftBox])
            zone.connectObject('queue-relayout', () => this._queueSizeCheck(), this);

        this._arrowIcon = new St.Icon({
            icon_size: CFG.TRAY_ARROW_SIZE,
            style: 'color: white;',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            translation_y: -1,
        });

        this._arrowButton = new St.Button({
            child: this._arrowIcon,
            style_class: 'panel-button',
            can_focus: false,
            track_hover: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._arrowButton.connectObject('clicked', () => this._toggleTray(), this);
        this._styleArrowButton();
        this._setTrayOpen(false);

        this._reorder.watch(this.box, child => child !== this._arrowButton);
        this._reorder.watch(this.leftBox, () => true);

        for (const panelBox of getPanelBoxes()) {
            panelBox.connectObject(
                CHILD_ADDED_SIGNAL, () => this._queueResync(),
                CHILD_REMOVED_SIGNAL, () => this._queueResync(),
                this);
        }

        this._populate();
        return this.box;
    }

    _watchIndicators() {
        for (const indicator of Object.values(Main.panel.statusArea)) {
            if (!isActorAlive(indicator) || this._watchedIndicators.has(indicator)) continue;
            this._watchedIndicators.add(indicator);
            indicator.connectObject(
                'notify::visible', () => this._syncBeforeRedraw(),
                'destroy', () => this._watchedIndicators.delete(indicator),
                this);
            indicator.container.connectObject(
                'notify::width', () => this._queueResync(),
                'notify::height', () => this._queueResync(),
                'destroy', () => this._syncBeforeRedraw(),
                this);
        }
    }

    _unwatchIndicators() {
        for (const indicator of this._watchedIndicators) {
            if (!isActorAlive(indicator)) continue;
            indicator.disconnectObject(this);
            if (isActorAlive(indicator.container)) indicator.container.disconnectObject(this);
        }
        this._watchedIndicators.clear();
    }

    _isSnapshotCurrent() {
        const current = this.trayManager.snapshot();
        return current.length === this._snapshot.length &&
            current.every((actor, index) => actor === this._snapshot[index]);
    }

    _anchorBox(isVertical) {
        this.box.x_expand = !isVertical;
        this.box.y_expand = isVertical;
        this.box.x_align = isVertical ? Clutter.ActorAlign.CENTER : Clutter.ActorAlign.END;
        this.box.y_align = isVertical ? Clutter.ActorAlign.END : Clutter.ActorAlign.CENTER;
    }

    syncOrientation(isVertical) {
        if (!isActorAlive(this.box)) return;
        setBoxVertical(this.box, isVertical);
        setBoxVertical(this.leftBox, isVertical);
        this._anchorBox(isVertical);
        this._syncArrowIcon();
    }

    _styleArrowButton() {
        const { height, radius } = panelItemMetrics();
        this._arrowButton.set_style(`min-width: ${height}px; min-height: ${height}px; padding: 0; border-radius: ${radius}px;`);
    }

    _syncArrowIcon() {
        const [closedIcon, openIcon] = TRAY_ARROW_ICONS[this.dockUI.dockPosition];
        this._arrowIcon.icon_name = this._isTrayOpen ? openIcon : closedIcon;
    }

    _setTrayOpen(isOpen) {
        this._isTrayOpen = isOpen;
        this._arrowButton.checked = isOpen;
        this._syncArrowIcon();
    }

    _toggleTray() {
        if (this._isTrayOpen) {
            this._trayMenu.hide();
            return;
        }
        this._finishTray();
        this._trayMenu = new TrayMenu({
            dockUI: this.dockUI,
            trayManager: this.trayManager,
            sourceBtn: this._arrowButton,
            onHide: () => this._setTrayOpen(false),
            onGone: () => {
                this._trayMenu = null;
            },
        });
        this._trayMenu.show(this.dockUI.dockPosition);
        this._setTrayOpen(true);
    }

    _finishTray() {
        if (this._trayMenu) this._trayMenu.finish();
    }

    _collectApplets() {
        const order = this.dockUI.settings.get_strv(ORDER_KEY);
        const rank = name => {
            const index = order.indexOf(name);
            return index === -1 ? order.length : index;
        };
        return this.trayManager.getPanelApplets()
            .filter(item => isActorAlive(item.actor))
            .sort((a, b) => rank(a.name) - rank(b.name));
    }

    _saveOrder() {
        const names = new Map(this._applets.map(item => [item.actor, item.name]));
        const order = [...this.leftBox.get_children(), ...this.box.get_children()]
            .map(actor => names.get(actor))
            .filter(Boolean);
        const { settings } = this.dockUI;
        settings.set_strv(ORDER_KEY, mergeOrder(settings.get_strv(ORDER_KEY), order));
    }

    panelItems() {
        const items = this._applets.map(({ name, actor, indicator, zone }) => ({
            key: name,
            actor,
            content: indicator,
            side: zone === this.leftBox ? 'start' : 'end',
        }));
        const arrow = this.arrowItem();
        return arrow ? [...items, arrow] : items;
    }

    arrowItem() {
        if (!isActorAlive(this._arrowButton) || !this._arrowButton.get_parent()) return null;
        return { key: '@tray', actor: this._arrowButton, content: this._arrowButton, side: 'end' };
    }

    _adopt(item) {
        const { actor, indicator } = item;
        const state = new NativeActorState();
        const parent = actor.get_parent();
        const zone = parent === getPanelLeftBox() ? this.leftBox : this.box;
        if (parent) {
            state.rememberPlace(actor);
            parent.remove_child(actor);
        }

        state.set(actor, {
            visible: true,
            opacity: 255,
            reactive: true,
            track_hover: true,
            can_focus: false,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        // AppIndicator resets its icon size after mapping. Enforce the inline size only while adopted.
        if (item.isIconLike && indicator.icon instanceof St.Icon) {
            state.connect(indicator.icon, 'notify::icon-size', icon => {
                if (!this.trayManager.isInline()) return;
                const size = this.dockUI.settings.get_int('tray-icon-size');
                if (icon.icon_size !== size) icon.icon_size = size;
            });
            // AppIndicator writes a pixmap's width and then height independently of icon-size.
            state.connect(indicator.icon, 'notify::natural-height', icon => {
                if (!icon.content || !this.trayManager.isInline()) return;
                const size = this.dockUI.settings.get_int('tray-icon-size');
                if (icon.natural_height !== size * Settings.uiScale) state.setSize(icon, size, size);
            });
        }

        if (indicator.menu) {
            state.connect(indicator.menu, 'open-state-changed', (_menu, isOpen) => {
                if (!this.dockUI || !this.dockUI.autoHideManager) return;
                if (isOpen) this.dockUI.autoHideManager.show();
                else this.dockUI.autoHideManager.scheduleCheck(100);
            });
            if (indicator.menu._boxPointer) {
                state.setArrowSide(indicator.menu._boxPointer, ARROW_SIDES[this.dockUI.dockPosition]);
                hookPopupGap(this.dockUI, indicator.menu);
            }
        }
        zone.add_child(actor);
        return { ...item, zone, state };
    }

    _release({ indicator, state }) {
        if (indicator.menu) unhookPopupGap(indicator.menu);
        state.restore();
    }

    // Size icons and their live buttons together so resizing keeps the requested gap.
    _styleApplets() {
        if (!isActorAlive(this.box)) return;
        const isInline = this.trayManager.isInline();
        const iconSize = isInline ? this.dockUI.settings.get_int('tray-icon-size') : CFG.TRAY_ICON_SIZE;
        const gap = isInline ? this.dockUI.settings.get_int('tray-icon-spacing') : 4;
        // Include up to 1px on each side in the hit area without increasing the visible gap.
        const padding = isInline ? Math.min(2, gap) : 0;
        const inlineSpan = isInline ? iconSize + padding : null;
        const style = `spacing: ${gap - padding}px;`;
        this.box.set_style(style);
        this.leftBox.set_style(style);

        const isVertical = this.panelIntegrator._isVertical();
        for (const { state, actor, isIconLike } of this._applets) {
            this._compactTree(state, actor, isIconLike ? iconSize : null);
            stylePanelItem(state, actor, isIconLike, isVertical, inlineSpan);
        }
    }

    _populate() {
        const wanted = this._collectApplets();
        const isWanted = applet => wanted.some(item => item.actor === applet.actor && item.isIconLike === applet.isIconLike);
        for (const applet of this._applets.filter(item => !isWanted(item)).reverse()) this._release(applet);

        const kept = new Map(this._applets.filter(isWanted).map(applet => [applet.actor, applet]));
        this._applets = wanted.map(item => kept.get(item.actor) || this._adopt(item));
        this._styleApplets();
        for (const zone of [this.leftBox, this.box]) {
            this._applets.filter(applet => applet.zone === zone).forEach(({ actor }, index) => zone.set_child_at_index(actor, index));
        }

        const needsArrow = !this.trayManager.isInline() && this.trayManager.hasTrayContent();
        if (needsArrow && !this._arrowButton.get_parent()) this.box.add_child(this._arrowButton);
        else if (!needsArrow) this._detachArrow();
        this.box.visible = this.box.get_n_children() > 0;
        this.leftBox.visible = this.leftBox.get_n_children() > 0;
        this._snapshot = this.trayManager.snapshot();
        this._watchIndicators();
    }

    // AppIndicators can fix the actor height independently of the St.Icon theme size.
    _compactTree(state, actor, iconSize) {
        state.set(actor, { y_align: Clutter.ActorAlign.CENTER, y_expand: false });

        if ('icon_size' in actor) {
            const size = iconSize ?? CFG.TRAY_ICON_SIZE;
            state.set(actor, { icon_size: size });
            if (iconSize) state.setSize(actor, size, size);
            state.setStyle(actor, `icon-size: ${size}px; width: ${size}px; height: ${size}px; margin: 0; padding: 0;`);
            return;
        }
        if (iconSize && ('get_surface_size' in actor || 'source' in actor || actor.content)) {
            state.setSize(actor, iconSize, iconSize);
            return;
        }
        if ('clutter_text' in actor) {
            state.setStyle(actor, `font-size: ${CFG.TRAY_LABEL_FONT_SIZE}px; font-weight: 600; margin-left: 3px; padding-top: 1px; line-height: 1;`);
        }
        for (const child of actor.get_children()) this._compactTree(state, child, iconSize);
    }

    _detachArrow() {
        if (this._arrowButton.get_parent()) this._arrowButton.get_parent().remove_child(this._arrowButton);
    }

    _releaseApplets() {
        if (isActorAlive(this._arrowButton)) this._detachArrow();
        for (const applet of [...this._applets].reverse()) this._release(applet);
        this._applets = [];
    }

    refresh() {
        if (!isActorAlive(this.box)) return;
        this._reorder.cancel();
        if (this._isTrayOpen) this._trayMenu.releaseMissing();
        else this._finishTray();
        this._populate();
        if (!this._arrowButton.get_parent()) this._finishTray();
        else if (this._isTrayOpen) this._trayMenu.refresh();
        this.dockUI.syncPanelSpace();
    }

    _queueResync() {
        if (!isActorAlive(this.box)) return;
        if (this._resyncId) this.timers.remove(this._resyncId);
        this._resyncId = this.timers.addTimeout(GLib.PRIORITY_DEFAULT, RESYNC_SETTLE_MS, () => {
            this._resyncId = 0;
            this._syncIfChanged();
            return GLib.SOURCE_REMOVE;
        });
    }

    _syncBeforeRedraw() {
        if (!isActorAlive(this.box) || this._syncLaterId) return;
        this._scene = capturePanelScene(this.dockUI, true);
        this._syncLaterId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            const scene = this._scene;
            this._syncLaterId = 0;
            this._scene = null;
            this._syncIfChanged(scene);
            return GLib.SOURCE_REMOVE;
        });
    }

    _queueSizeCheck() {
        if (this._sizeLaterId) return;
        this._sizeLaterId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._sizeLaterId = 0;
            const isVertical = this.panelIntegrator._isVertical();
            const [start, end] = [this.leftBox, this.box]
                .map(zone => (isVertical ? zone.get_preferred_height(-1) : zone.get_preferred_width(-1))[1]);
            if (start + end !== this._naturalSize) {
                this._naturalSize = start + end;
                this.dockUI.slidePanelLayout();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    draggedActor() {
        return this._reorder.draggedActor();
    }

    pendingScene() {
        return this._scene;
    }

    _syncIfChanged(scene) {
        this._watchIndicators();
        if (!this._isSnapshotCurrent()) this.panelIntegrator.refreshApplets(scene);
    }

    restore() {
        if (this._resyncId) {
            this.timers.remove(this._resyncId);
            this._resyncId = 0;
        }
        for (const id of ['_syncLaterId', '_sizeLaterId']) {
            if (this[id]) global.compositor.get_laters().remove(this[id]);
            this[id] = 0;
        }
        this._scene = null;
        for (const panelBox of getPanelBoxes()) panelBox.disconnectObject(this);
        this._unwatchIndicators();
        this._finishTray();
        this._reorder.release();
        this._releaseApplets();

        if (isActorAlive(this.box)) {
            this.box.disconnectObject(this);
            this.box.destroy();
        }
        if (isActorAlive(this.leftBox)) {
            this.leftBox.disconnectObject(this);
            this.leftBox.destroy();
        }
        if (isActorAlive(this._arrowButton)) {
            this._arrowButton.disconnectObject(this);
            this._arrowButton.destroy();
        }
        this.box = null;
        this.leftBox = null;
        this._arrowButton = null;
        this._arrowIcon = null;
    }

    destroy() {
        this.restore();
        Main.extensionManager.disconnectObject(this);
        this.dockUI.settings.disconnectObject(this);
        if (this.timers) {
            this.timers.destroy();
            this.timers = null;
        }
    }
}