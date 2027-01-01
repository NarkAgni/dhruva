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
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { Settings } from '../../core/SettingsManager.js';
import { isWindowMaximized, toggleWindowMaximized } from '../../core/Compat.js';
import { createWindowControl } from './ContextMenuItems.js';
import { PagedStrip, addPreviewRow, createCardTitle } from '../shared/PagedStrip.js';
import { setBoxVertical, isActorAlive } from '../../core/Utils.js';
import { animateMinimize, animateRestore } from '../effects/WindowEffects.js';


const THUMB_SPACING = 12;
const CARD_BORDER = 1;
const DOT_COLOR = '#ffffff';

function addThumbnailCard(strip, menu, win, customSize, onWindowClosed) {
    const card = new St.Widget({ layout_manager: new Clutter.BinLayout(), reactive: true });
    const thumbBtn = new St.Button({
        reactive: true,
        x_expand: true,
        y_expand: true,
        style_class: 'context-menu-thumb-btn'
    });

    let thumbW = customSize;
    const compPrivate = win.get_compositor_private();
    if (compPrivate) {
        const clone = new Clutter.Clone({ source: compPrivate, reactive: false });
        const rect = win.get_frame_rect();
        const w = Math.max(1, rect.width || 1);
        const h = Math.max(1, rect.height || 1);
        let thumbH = (h / w) * thumbW;
        if (thumbH > customSize * 0.8) {
            thumbH = customSize * 0.8;
            thumbW = (w / h) * thumbH;
        }
        clone.set_size(thumbW * Settings.uiScale, thumbH * Settings.uiScale);
        thumbBtn.set_child(new St.Bin({ child: clone, style: 'border-radius: 6px; overflow: hidden;' }));
    }

    const titleLbl = createCardTitle(win);

    const controlsBox = new St.BoxLayout({
        opacity: 0,
        reactive: true,
        style_class: 'context-menu-controls-box',
        style: 'spacing: 4px; padding: 6px;'
    });
    setBoxVertical(controlsBox, false);

    if (!win.minimized) {
        controlsBox.add_child(createWindowControl('window-minimize-symbolic', '255, 189, 46', () => {
            menu.hide();
            animateMinimize(win, menu.buttonActor, menu.dockUI.dockPosition);
        }, menu));
    }

    const isMaximized = isWindowMaximized(win);
    const maxIcon = win.minimized ? 'view-fullscreen-symbolic' : (isMaximized ? 'window-restore-symbolic' : 'window-maximize-symbolic');
    
    controlsBox.add_child(createWindowControl(maxIcon, '40, 201, 64', () => {
        menu._previousFocus = null;
        menu.hide();
        win.activate(global.get_current_time());
        if (win.minimized) animateRestore(win, menu.buttonActor, menu.dockUI.dockPosition);
        else toggleWindowMaximized(win);
        Main.activateWindow(win);
    }, menu));

    let isLeaving = false;
    const removeCard = () => {
        if (isLeaving) return;
        isLeaving = true;
        const thumbBox = card.get_parent();
        const remaining = thumbBox ? thumbBox.get_children().length - 1 : 0;

        card.ease({
            scale_x: 0,
            scale_y: 0,
            opacity: 0,
            duration: 150,
            onComplete: () => {
                if (isActorAlive(card)) card.destroy();
                if (remaining === 0) menu.hide();
            }
        });
        if (menu.peekManager) menu.peekManager.stopPeek();
        if (onWindowClosed) onWindowClosed();
    };
    const handleClose = () => {
        win.delete(global.get_current_time());
        removeCard();
    };
    win.connectObject('unmanaged', removeCard, card);

    controlsBox.add_child(createWindowControl('window-close-symbolic', '255, 59, 48', handleClose, menu));
    const controlsBin = new St.Bin({
        child: controlsBox,
        x_align: Clutter.ActorAlign.END,
        y_align: Clutter.ActorAlign.START,
        x_expand: true,
        y_expand: true
    });

    card.add_child(thumbBtn);
    card.add_child(titleLbl);
    card.add_child(controlsBin);

    card.connectObject('enter-event', () => {
        controlsBox.ease({ opacity: 255, duration: 200, mode: Clutter.AnimationMode.EASE_OUT_BACK });
        titleLbl.ease({ opacity: 0, duration: 150 });
        thumbBtn.set_style('border-radius: 10px; background-color: rgba(255,255,255,0.15); border: 1px solid rgba(255,255,255,0.6); transition-duration: 150ms;');
        if (menu.peekManager) menu.peekManager.startPeek(win);
        return Clutter.EVENT_PROPAGATE;
    }, menu);

    card.connectObject('leave-event', () => {
        controlsBox.ease({ opacity: 0, duration: 150, mode: Clutter.AnimationMode.EASE_IN_QUAD });
        titleLbl.ease({ opacity: 255, duration: 150 });
        thumbBtn.set_style('border-radius: 10px; background-color: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08); transition-duration: 150ms;');
        if (menu.peekManager) menu.peekManager.stopPeek();
        return Clutter.EVENT_PROPAGATE;
    }, menu);

    thumbBtn.connectObject('clicked', () => {
        menu._previousFocus = null;
        if (win.minimized) animateRestore(win, menu.buttonActor, menu.dockUI.dockPosition);
        win.activate(global.get_current_time());
        Main.activateWindow(win);
        menu.hide();
    }, menu);

    thumbBtn.connectObject('button-press-event', (_a, event) => (event.get_button() === 2 ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE), menu);
    thumbBtn.connectObject('button-release-event', (_a, event) => {
        if (event.get_button() === 2) {
            handleClose();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }, menu);

    strip.addCard(card, thumbW + (CARD_BORDER * 2));
}

export function addThumbnailStrip(menu, app, windows, customSize) {
    const strip = new PagedStrip({ maxWidth: (customSize * 2) + THUMB_SPACING + (CARD_BORDER * 4), spacing: THUMB_SPACING, color: DOT_COLOR });

    let openWindows = [...windows];
    windows.forEach(win => addThumbnailCard(strip, menu, win, customSize, () => {
        openWindows = openWindows.filter(w => w !== win);
        if (openWindows.length === 0) {
            menu._addAppToIgnoreList(app);
            if (menu.dockUI.actor) menu.dockUI.actor._lastIconClickTime = 0;
            menu.dockUI.render();
            menu.hide();
        }
    }));

    addPreviewRow(menu.panel, strip, app, DOT_COLOR, () => menu.hide());
}
