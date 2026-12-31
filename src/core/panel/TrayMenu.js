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


import cairo from 'gi://cairo';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

import { TrayGrid } from './TrayGrid.js';
import { Settings } from '../SettingsManager.js';
import { centerOf, isNearActor } from '../../ui/shared/GridMotion.js';
import { TraySlots } from './TraySlots.js';
import { BlurPanel } from '../../ui/blur/BlurPanel.js';
import { HYBRID_PANEL_CONFIG } from '../PanelConfig.js';
import { StageFrameWatcher } from '../FrameTicker.js';
import { MenuBubble } from '../../ui/shared/MenuBubble.js';
import { paintMenuBubble } from '../../ui/shared/MenuShape.js';
import { connectTouchDismiss } from '../../ui/shared/Touch.js';
import { connectEscape, isActorAlive, setBoxVertical } from '../Utils.js';
import { resolvePopupBubbleColors } from '../../ui/dock/DockThemeResolver.js';
import { TrayManageView, createIconButton, createTextButton } from './TrayManageView.js';


const BUBBLE_RADIUS = 16;
const BUBBLE_ARROW_HEIGHT = 12;
const BUBBLE_ARROW_WIDTH = 22;
const BLUR_BASE_PAD = 2;
const PANEL_PAD_X = 12;
const PANEL_PAD_Y = 10;
const VIEW_FADE_MS = 180;


export default class TrayMenu {
    constructor({ dockUI, trayManager, sourceBtn, onPanelPress, onHide, onGone }) {
        this.dockUI = dockUI;
        this.trayManager = trayManager;
        this.sourceBtn = sourceBtn;
        this._onPanelPress = onPanelPress;
        this.onHide = onHide;
        this.onGone = onGone;

        this._isOpen = false;
        this._isManaging = false;
        this._view = null;
        this._trayBlur = null;
    }

    show(dockPosition) {
        this._isOpen = true;
        this._dockPos = dockPosition;
        this.dockUI.activeTrayMenu = this;
        if (this.dockUI.autoHideManager) this.dockUI.autoHideManager.show();

        this._buildOverlay();
        this._slots = new TraySlots(this.dockUI, this.menuContainer);
        this._bubble = new MenuBubble({
            dockUI: this.dockUI,
            container: this.menuContainer,
            panel: this.panel,
            background: this.bgDrawingArea,
            gap: HYBRID_PANEL_CONFIG.POPUP_DOCK_GAP,
            onArrowMoved: (side, center) => {
                if (this._trayBlur) this._trayBlur.setArrow({ side, center, width: BUBBLE_ARROW_WIDTH, height: BUBBLE_ARROW_HEIGHT });
            },
        });

        Main.layoutManager.addChrome(this.overlay, { affectsStruts: false });
        this.overlay.set_position(0, 0);
        this.overlay.set_size(global.stage.width, global.stage.height);
        global.stage.set_key_focus(this.overlay);

        this._addBlur();
        this._showView();
        this._syncGeometry();
        this._bubble.open();

        this._frameWatcher = new StageFrameWatcher(() => {
            this._syncGeometry();
            return this._isOpen;
        });
        this._frameWatcher.start();
    }

    releaseMissing() {
        this._slots.releaseMissing(this.trayManager.getTrayIndicators());
    }

    refresh() {
        if (!this._isOpen || this._view.isDragging()) return;
        const tray = this.trayManager.getTrayIndicators();
        this._slots.releaseMissing(tray);
        this._slots.adopt(tray);
        this._view.refresh({ tray, panel: this.trayManager.getPanelIndicators() });
        this._syncGeometry();
    }

    // Put the pin in the gap at the tip of the bubble without moving any grid slots.
    _showPin(x, y) {
        const arrow = this.sourceBtn;
        const { x: cx, y: cy } = centerOf(arrow);
        const scale = Settings.uiScale;
        const side = this._dockPos;
        const [left, top] = this.menuContainer.get_transformed_position();
        const [width, height] = this.menuContainer.get_transformed_size();
        const half = 16 * scale;
        // Anchor to the bubble tip, since the panel itself can slide during a drag.
        let px = cx, py = cy;
        if (side === 'BOTTOM') py = top + height;
        if (side === 'TOP') py = top;
        if (side === 'LEFT') px = left;
        if (side === 'RIGHT') px = left + width;
        this._pin.set_size(2 * half, 2 * half);
        this._pin.set_position(Math.round(px - half), Math.round(py - half));
        this._pin.show();
        const active = isNearActor(this._pin, x, y, 4 * scale) ||
            isNearActor(arrow.get_parent(), x, y, 4 * scale);
        if (active) this._pin.add_style_pseudo_class('active');
        else this._pin.remove_style_pseudo_class('active');
        return active;
    }

    // A clone lets the pointer cross the panel clip without reparenting the live indicator.
    previewReturn(icon, x, y) {
        if (!this._returnIcon) {
            const [width, height] = icon.get_transformed_size();
            this._returnIcon = new Clutter.Clone({ source: icon, width, height, reactive: false });
            this.overlay.add_child(this._returnIcon);
        }
        this._returnIcon.set_position(x - this._returnIcon.width / 2, y - this._returnIcon.height / 2);
        const over = isNearActor(this.sourceBtn, x, y, 0) || isNearActor(this.menuContainer, x, y, 0);
        if (over) this.panel.add_style_pseudo_class('drop');
        else this.panel.remove_style_pseudo_class('drop');
        return over;
    }

    // Clear the drag preview on drop, cancellation and menu dismissal.
    endReturn() {
        if (!this._returnIcon) return;
        this._returnIcon.destroy();
        this._returnIcon = null;
        this.panel.remove_style_pseudo_class('drop');
    }

    _buildOverlay() {
        this.overlay = new St.Widget({ style_class: 'context-menu-overlay', reactive: true, x_expand: true, y_expand: true });
        // The full-screen overlay also covers pinned icons while the grid is open.
        this.overlay.connectObject('button-press-event', (_actor, event) =>
            this._isManaging ? Clutter.EVENT_PROPAGATE : this._onPanelPress(event), this);
        this.overlay.connectObject('button-release-event', (_actor, event) => {
            if (event.get_button() === Clutter.BUTTON_PRIMARY) this.hide();
            return Clutter.EVENT_STOP;
        }, this);
        connectTouchDismiss(this.overlay, () => this.hide(), this);
        connectEscape(this.overlay, () => this.hide(), this);

        this.menuContainer = new St.Widget({ layout_manager: new Clutter.BinLayout(), reactive: true });
        this.bgDrawingArea = new St.DrawingArea({ x_expand: true, y_expand: true });
        this.bgDrawingArea.connectObject('repaint', area => {
            paintMenuBubble(area, cairo, this._dockPos, resolvePopupBubbleColors(this.dockUI), {
                radius: BUBBLE_RADIUS,
                arrowHeight: BUBBLE_ARROW_HEIGHT,
                arrowWidth: BUBBLE_ARROW_WIDTH,
                arrowCenter: area._arrowCenter,
            });
        }, this);
        this.menuContainer.add_child(this.bgDrawingArea);

        this.panel = new St.BoxLayout({ reactive: true, style_class: 'dhruva-tray-panel', style: `padding: ${this._panelPadding()};` });
        setBoxVertical(this.panel, true);
        this.panel.connectObject('button-release-event', () => Clutter.EVENT_STOP, this);
        this.panel._delegate = {
            handleDragOver: source => (source.isTrayItem ? DND.DragMotionResult.MOVE_DROP : DND.DragMotionResult.CONTINUE),
            acceptDrop: source => Boolean(source.isTrayItem),
        };
        this.menuContainer.add_child(this.panel);
        this.overlay.add_child(this.menuContainer);
        this._pin = new St.Icon({
            icon_name: 'view-pin-symbolic', icon_size: 18, visible: false,
            style_class: 'dhruva-tray-drop-pin', accessible_name: _('Show on panel'),
        });
        this.overlay.add_child(this._pin);
        // Only the active tray drag may claim a drop on the transparent overlay.
        this.overlay._delegate = {
            acceptDrop: source => Boolean(source?.isTrayItem && this._view.isPinDrop?.()),
        };
    }

    _addBlur() {
        const { settings } = this.dockUI;
        if (!settings.get_boolean('blur-enabled')) return;
        const insets = { top: BLUR_BASE_PAD, bottom: BLUR_BASE_PAD, left: BLUR_BASE_PAD, right: BLUR_BASE_PAD };
        this._trayBlur = new BlurPanel(this.menuContainer, settings, BUBBLE_RADIUS - BLUR_BASE_PAD, this.menuContainer, insets, true);
        this._trayBlur.contentActor = this.panel;
    }

    _panelPadding() {
        const side = (name, pad) => `${pad + (this._dockPos === name ? BUBBLE_ARROW_HEIGHT : 0)}px`;
        return [side('TOP', PANEL_PAD_Y), side('RIGHT', PANEL_PAD_X), side('BOTTOM', PANEL_PAD_Y), side('LEFT', PANEL_PAD_X)].join(' ');
    }

    _showView() {
        if (this._view) this._view.destroy();
        this.panel.destroy_all_children();

        const context = {
            dockUI: this.dockUI,
            slots: this._slots,
            trayManager: this.trayManager,
            showPin: (x, y) => this._showPin(x, y),
            hidePin: () => this._pin.hide(),
            onDragFinished: () => this.refresh(),
        };
        this._view = this._isManaging ? new TrayManageView(context) : new TrayGrid(context);
        this.panel.add_child(this._buildHeader());
        this.panel.add_child(this._view.actor);
        this.refresh();
    }

    _buildHeader() {
        const header = new St.BoxLayout({ style_class: 'dhruva-tray-header', x_expand: true });
        header.add_child(new St.Label({
            text: this._isManaging ? _('Manage tray') : _('Tray'),
            style_class: 'dhruva-tray-title',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        }));

        const toggle = this._isManaging ? createTextButton(_('Done'), 'primary') : createIconButton('document-edit-symbolic', _('Manage tray'));
        toggle.connectObject('clicked', () => this._toggleManaging(), this);
        header.add_child(toggle);
        return header;
    }

    _toggleManaging() {
        if (this._view.isDragging()) return;
        this._isManaging = !this._isManaging;
        this._showView();
        this._view.actor.opacity = 0;
        this._view.actor.ease({ opacity: 255, duration: VIEW_FADE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
    }

    _syncGeometry() {
        if (!isActorAlive(this.sourceBtn) || !this.sourceBtn.get_stage()) return;
        const [btnX, btnY] = this.sourceBtn.get_transformed_position();
        const [btnW, btnH] = this.sourceBtn.get_transformed_size();
        const [dockX, dockY] = this.dockUI.bgActor.get_transformed_position();
        const [dockW, dockH] = this.dockUI.bgActor.get_transformed_size();
        if ([btnX, btnY, dockX, dockY].some(Number.isNaN)) return;

        const isVertical = this._dockPos === 'LEFT' || this._dockPos === 'RIGHT';
        const anchor = isVertical
            ? { x: dockX, y: btnY, width: dockW, height: btnH }
            : { x: btnX, y: dockY, width: btnW, height: dockH };
        if (this._isManaging) this._view.sync();
        this._bubble.sync(this._dockPos, anchor, this._view);
    }

    hide() {
        if (!this._isOpen) return;
        this._isOpen = false;
        this._frameWatcher.destroy();
        this.endReturn();
        this.overlay._delegate = null;
        this.overlay.reactive = false;
        this.panel._delegate = null;

        if (this.dockUI.activeTrayMenu === this) this.dockUI.activeTrayMenu = null;
        if (this.dockUI.autoHideManager) this.dockUI.autoHideManager.scheduleCheck(100);
        this.onHide();
        this._bubble.close(() => this._dispose());
    }

    finish() {
        this.hide();
        if (this.overlay) this.menuContainer.remove_all_transitions();
    }

    _dispose() {
        if (!this.overlay) return;
        const { overlay } = this;
        this.overlay = null;
        this._bubble.destroy();
        this._view.destroy();
        this._slots.destroy();
        if (this._trayBlur) {
            this._trayBlur.destroy();
            this._trayBlur = null;
        }
        Main.layoutManager.removeChrome(overlay);
        overlay.destroy();
        this.onGone();
    }
}
