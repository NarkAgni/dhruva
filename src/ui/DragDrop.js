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
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

import { isActorAlive } from '../core/Utils.js';
import { Settings } from '../core/SettingsManager.js';
import { SlotKind, isRunningAreaDrop } from '../core/DropZone.js';
import { playTrashEffect } from './effects/TrashEffect.js';
import { requestAttention } from './dock/DockTransitions.js';
import { resetMagnification } from './magnifier/MagnifierReset.js';
import { applyRealtimeFrame } from './magnifier/MagnifierFrameEngine.js';
import { getDockButtons, getFixedSlots } from './magnifier/MagnifierMath.js';
import { stopDragLoop, startDragLoop } from './magnifier/MagnifierDragLoop.js';
import { ensureExternalDrop, dockOrderKeys, dockSlots, isSlotButton, saveDockLayout, sourceActor, sourceDelegate } from './ExternalDrop.js';


const DRAG_SWAP_THROTTLE_MS = 60;
const REORDER_SLIDE_MS = 200;
const ABSORB_MS = 200;
const ABSORB_SCALE = 0.3;
let lastSwapTime = 0;

function _isVerticalDock(dockUI) {
    return dockUI.dockPosition === 'LEFT' || dockUI.dockPosition === 'RIGHT';
}

function _closestByVisual(buttons, isVertical) {
    const [px, py] = global.get_pointer();
    const cursor = isVertical ? py : px;
    let closest = -1;
    let minDiff = Infinity;

    buttons.forEach((b, i) => {
        const [bx, by] = b.get_transformed_position();
        const [bw, bh] = b.get_transformed_size();
        const diff = Math.abs((isVertical ? by + bh / 2 : bx + bw / 2) - cursor);
        if (diff < minDiff) {
            minDiff = diff;
            closest = i;
        }
    });
    return closest;
}

function _closestByLayout(buttons, box, isVertical) {
    const [px, py] = global.get_pointer();
    const [, lx, ly] = box.transform_stage_point(px, py);
    const cursor = isVertical ? ly : lx;
    let closest = -1;
    let minDiff = Infinity;

    buttons.forEach((b, i) => {
        const diff = Math.abs((isVertical ? b.y + b.height / 2 : b.x + b.width / 2) - cursor);
        if (diff < minDiff) {
            minDiff = diff;
            closest = i;
        }
    });
    return closest;
}

export function moveWithSlide(box, moved, index, isVertical) {
    const prop = isVertical ? 'translation_y' : 'translation_x';
    const transitionName = isVertical ? 'translation-y' : 'translation-x';
    box.get_allocation_box();
    const children = box.get_children();
    const before = children.map(c => (isVertical ? c.y : c.x));

    box.set_child_at_index(moved, index);
    box.get_allocation_box();

    children.forEach((c, i) => {
        if (c === moved) return;
        const delta = before[i] - (isVertical ? c.y : c.x);
        if (Math.abs(delta) < 1) return;

        c.remove_transition(transitionName);
        c[prop] += delta;
        c.ease({ [prop]: 0, duration: REORDER_SLIDE_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC });
    });
}

function _sourceButton(source) {
    const delegate = sourceDelegate(source);
    return delegate.button || (source && source.button) || sourceActor(source);
}

function _sourceId(source) {
    const delegate = sourceDelegate(source);
    const srcApp = delegate.app || (source && source.app) || null;
    if (delegate.appId) return delegate.appId;
    if (srcApp && srcApp.get_id) return srcApp.get_id();
    const srcBtn = _sourceButton(source);
    if (srcBtn && srcBtn._isFolder && srcBtn._folderData) return srcBtn._folderData.id;
    return null;
}

function _swapToPointer(draggedBtn, dockUI) {
    const mainActor = dockUI.actor;
    const buttons = getDockButtons(mainActor).filter(isSlotButton);
    const draggedIndex = buttons.indexOf(draggedBtn);
    if (draggedIndex === -1) return;

    const isVertical = _isVerticalDock(dockUI);
    const { hoverZoom } = Settings;
    const closestIndex = hoverZoom
        ? _closestByVisual(buttons, isVertical)
        : _closestByLayout(buttons, dockUI.boxActor, isVertical);
    if (closestIndex === -1 || closestIndex === draggedIndex) return;

    const targetIndex = dockUI.boxActor.get_children().indexOf(buttons[closestIndex]);
    if (targetIndex !== -1) {
        if (hoverZoom) dockUI.boxActor.set_child_at_index(draggedBtn, targetIndex);
        else moveWithSlide(dockUI.boxActor, draggedBtn, targetIndex, isVertical);
        mainActor._fixedSlots = null;
        mainActor._structureChanged = true;
    }
    lastSwapTime = Date.now();
}

function _cancelSwap(dockUI) {
    if (dockUI._swapId && dockUI.registry) dockUI.registry.remove(dockUI._swapId);
    dockUI._swapId = 0;
}

function _queueSwap(draggedBtn, dockUI, delay) {
    if (dockUI._swapId) return;
    dockUI._swapId = dockUI.registry.addTimeout(GLib.PRIORITY_DEFAULT, delay, () => {
        dockUI._swapId = 0;
        if (dockUI.actor._isDragging && !dockUI.actor._mergeDropActive && isActorAlive(draggedBtn)) _swapToPointer(draggedBtn, dockUI);
        return GLib.SOURCE_REMOVE;
    });
}

function _setMergeHint(btn, dockUI) {
    if (!isActorAlive(btn)) return;
    const mainActor = dockUI.actor;

    if (mainActor._mergeTargetButton && mainActor._mergeTargetButton !== btn) {
        _clearMergeHint(mainActor._mergeTargetButton, dockUI);
    }

    mainActor._mergeDropActive = true;
    mainActor._mergeTargetButton = btn;

    if (!btn._mergeHintApplied) {
        btn._mergeHintApplied = true;
        btn._mergeHintStyle = btn.get_style ? btn.get_style() : null;
        if (btn.set_style) {
            btn.set_style('background-color: rgba(255, 255, 255, 0.16); border-radius: 10px; box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.34); transition-duration: 200ms;');
        }
    }
}

function _clearMergeHint(btn, dockUI) {
    if (!isActorAlive(btn)) return;
    if (btn._mergeHintApplied) {
        btn._mergeHintApplied = false;
        if (btn.set_style) {
            btn.set_style(`${btn._mergeHintStyle || ''} transition-duration: 200ms;`);
        }
        btn._mergeHintStyle = null;
        btn._wantsToMerge = false;
        btn._reorderWaitTime = null;
    }

    const mainActor = dockUI && dockUI.actor;
    if (mainActor && (!btn || mainActor._mergeTargetButton === btn)) {
        mainActor._mergeDropActive = false;
        mainActor._mergeTargetButton = null;
    }
}

function _keepInRunningArea(app, btn, dockUI) {
    if (btn._isFolder || app.get_state() !== Shell.AppState.RUNNING) return false;

    const { appManager } = dockUI;
    const appId = app.get_id();
    const slots = dockSlots(dockUI);
    const movedIndex = slots.findIndex(slot => slot.key === appId);
    const kinds = slots.map(slot => slot.kind);
    if (!isRunningAreaDrop(kinds, movedIndex, appManager.hasApp(app), appManager.isPinnedByDrag(app))) return false;

    const runningOrder = slots
        .filter(slot => slot.key === appId || slot.kind === SlotKind.RUNNING)
        .map(slot => slot.key);
    appManager.moveToRunningArea(app, runningOrder);
    return true;
}

function playAbsorb(dockUI, app, folderBtn) {
    const size = Settings.iconSize;
    const icon = app.create_icon_texture(size);
    icon.set_size(size, size);
    icon.set_pivot_point(0.5, 0.5);

    const [px, py] = global.get_pointer();
    const [x, y] = folderBtn.get_transformed_position();
    const [width, height] = folderBtn.get_transformed_size();
    icon.set_position(px - size / 2, py - size / 2);
    Main.layoutManager.uiGroup.add_child(icon);
    icon.ease({
        x: x + (width - size) / 2,
        y: y + (height - size) / 2,
        scale_x: ABSORB_SCALE,
        scale_y: ABSORB_SCALE,
        opacity: 0,
        duration: ABSORB_MS,
        mode: Clutter.AnimationMode.EASE_IN_QUAD,
        onStopped: () => icon.destroy()
    });

    const folderId = folderBtn._folderData.id;
    requestAttention(dockUI, actor => Boolean(actor._isFolder) && actor._folderData.id === folderId);
}

export function applyIconFilter(actor) {
    if (!actor || !isActorAlive(actor)) return;

    if (actor.set_content_scaling_filters) {
        actor.set_content_scaling_filters(
            Clutter.ScalingFilter.TRILINEAR,
            Clutter.ScalingFilter.LINEAR
        );
    }

    if (actor.get_children) {
        actor.get_children().forEach(child => applyIconFilter(child));
    }
}

export function setupDragAndDrop(btn, app, dockUI) {
    if (Settings.lockIcons) return;
    if (app && app.is_module) return;

    const externalDrop = ensureExternalDrop(dockUI);

    btn.connectObject('button-press-event', () => {
        btn._wasDragged = false;
        return Clutter.EVENT_PROPAGATE;
    }, btn);

    btn._delegate = {
        app,
        isFolder: btn._isFolder || false,
        folderData: btn._folderData || null,
        button: btn,
        get_parent: () => btn.get_parent(),

        getDragActor: () => {
            const icon = btn.get_child();
            const clone = new Clutter.Clone({ source: icon });
            clone.reactive = false;
            return clone;
        },
        getDragActorSource: () => btn,

        _handleMergeOrDrop: function (source) {
            const sourceBtn = _sourceButton(source);
            if (btn._wantsToMerge && sourceBtn) {
                const isDraggedFolder = sourceBtn._isFolder || sourceDelegate(source).isFolder;
                const draggedId = (isDraggedFolder && sourceBtn._folderData) ? sourceBtn._folderData.id : _sourceId(source);

                if (!isDraggedFolder && draggedId && dockUI.folderManager) {
                    if (btn._isFolder) {
                        dockUI.folderManager.addAppToFolder(btn._folderData.id, draggedId);
                        playAbsorb(dockUI, sourceDelegate(source).app, btn);
                    } else {
                        const targetAppId = (app && app.get_id) ? app.get_id() : null;
                        if (targetAppId && targetAppId !== draggedId) {
                            const folderId = dockUI.folderManager.createFolder(_('New Folder'), 'folder', targetAppId);
                            dockUI.folderManager.addAppToFolder(folderId, targetAppId);
                            dockUI.folderManager.addAppToFolder(folderId, draggedId);
                        }
                    }
                }

                _clearMergeHint(btn, dockUI);
                sourceBtn._wasMerged = true;
                dockUI.queueRender('incremental');
                return true;
            }
            _clearMergeHint(btn, dockUI);
            return true;
        },

        acceptDrop: function (source) {
            if (externalDrop.isExternal(source)) return false;
            return this._handleMergeOrDrop(source);
        },

        handleDragOver: (source) => {
            if (externalDrop.isExternal(source)) return DND.DragMotionResult.CONTINUE;

            const mainActor = dockUI.actor;
            const sourceBtn = _sourceButton(source);
            if (!sourceBtn) return DND.DragMotionResult.MOVE_DROP;

            const draggedBtn = sourceBtn;
            const isDraggedFolder = draggedBtn._isFolder;
            const isTargetFolder = btn._isFolder;

            const draggedId = (isDraggedFolder && draggedBtn._folderData) ? draggedBtn._folderData.id : _sourceId(source);
            const targetId = isTargetFolder ? btn._folderData.id : (app && app.get_id ? app.get_id() : null);

            const [, , mods] = global.get_pointer();
            const isCtrlPressed = (mods & Clutter.ModifierType.CONTROL_MASK) !== 0;
            const canMerge = (!isDraggedFolder && targetId && draggedId && draggedId !== targetId);

            if (isCtrlPressed) {
                if (canMerge) {
                    if (!btn._wantsToMerge) {
                        if (dockUI.actor._mergeTargetButton && dockUI.actor._mergeTargetButton !== btn) {
                            _clearMergeHint(dockUI.actor._mergeTargetButton, dockUI);
                        }
                        btn._wantsToMerge = true;
                        _setMergeHint(btn, dockUI);
                    }
                    return DND.DragMotionResult.COPY_DROP;
                } else {
                    if (btn._wantsToMerge) _clearMergeHint(btn, dockUI);
                    return DND.DragMotionResult.CONTINUE;
                }
            }

            const wait = lastSwapTime + DRAG_SWAP_THROTTLE_MS - Date.now();
            if (wait <= 0) _swapToPointer(draggedBtn, dockUI);
            else _queueSwap(draggedBtn, dockUI, wait);

            return DND.DragMotionResult.MOVE_DROP;
        }
    };

    const draggable = DND.makeDraggable(btn, {
        restoreOnSuccess: false,
        manualMode: false
    });

    let dragFinished = true;
    let isReleased = false;
    let startIndex = -1;
    const releaseMonitor = {
        dragDrop: () => {
            isReleased = true;
            return DND.DragDropResult.CONTINUE;
        }
    };

    const onDragCancelled = () => {
        if (draggable._dragActor) draggable._dragActor.opacity = 0;
        finishDrag();
    };

    const onDragBegin = () => {
        dragFinished = false;
        isReleased = false;
        startIndex = dockUI.boxActor.get_children().indexOf(btn);
        DND.addDragMonitor(releaseMonitor);
        btn._wasDragged = true;
        btn.opacity = 0;
        const mainActor = dockUI.actor;
        mainActor._isDragging = true;
        mainActor._mergeDropActive = false;
        mainActor._mergeTargetButton = null;

        if (dockUI.autoHideManager) {
            dockUI.autoHideManager.show();
        }

        const isVertical = _isVerticalDock(dockUI);
        const allBtns = getDockButtons(mainActor);

        mainActor._fixedSlots = null;
        getFixedSlots(mainActor, isVertical, allBtns);

        allBtns.forEach(b => {
            b.remove_all_transitions();
            b._flipOffset = 0;
            b._flipStartTime = null;
        });
        if (Settings.hoverZoom) startDragLoop(mainActor, isVertical, dockUI.settings);
    };

    const onDragEnd = () => {
        if (draggable._dragActor && isActorAlive(draggable._dragActor)) {
            draggable._dragActor.opacity = 0;
            draggable._dragActor.destroy();
        }
        finishDrag();
        if (!isActorAlive(btn)) draggable.disconnectObject(dockUI);
    };

    draggable.connectObject(
        'drag-begin', onDragBegin,
        'drag-cancelled', onDragCancelled,
        'drag-end', onDragEnd,
        dockUI);
    btn.connectObject('destroy', () => {
        if (dragFinished) draggable.disconnectObject(dockUI);
    }, btn);

    function finishDrag() {
        if (dragFinished) return;
        dragFinished = true;
        DND.removeDragMonitor(releaseMonitor);
        _cancelSwap(dockUI);

        const mainActor = dockUI.actor;
        mainActor._isDragging = false;
        mainActor._lastIconClickTime = Date.now();

        if (mainActor._mergeTargetButton) {
            _clearMergeHint(mainActor._mergeTargetButton, dockUI);
        }

        stopDragLoop(mainActor);

        if (!isActorAlive(btn)) {
            mainActor._fixedSlots = null;
            resetMagnification(mainActor, 180, false);
            dockUI.queueRender('incremental');
            return;
        }

        const [px, py] = global.get_pointer();
        const [bx, by] = dockUI.boxActor.get_transformed_position();
        const [bw, bh] = dockUI.boxActor.get_transformed_size();
        const isOutside = px < bx - 50 || px > bx + bw + 50 || py < by - 50 || py > by + bh + 50;

        const entityId = btn._isFolder ? btn._folderData.id : (app && app.get_id ? app.get_id() : null);
        const entityKey = btn._isFolder ? `folder:${entityId}` : entityId;

        const [dx, dy] = mainActor.get_transformed_position();
        const [dw, dh] = mainActor.get_transformed_size();
        const isInsideMain = px >= dx - 20 && px <= dx + dw + 20 && py >= dy - 20 && py <= dy + dh + 20;

        if (dockUI.autoHideManager) {
            dockUI.autoHideManager.setHovered(isInsideMain);
            dockUI.autoHideManager.scheduleCheck(150);
        }

        const activeMenu = dockUI.activeFolderMenu;
        if (isReleased && !btn._wasMerged && !btn._isFolder && activeMenu && activeMenu.menuContainer && isActorAlive(activeMenu.menuContainer)) {
            const [mx, my] = activeMenu.menuContainer.get_transformed_position();
            const [mw, mh] = activeMenu.menuContainer.get_transformed_size();
            const isInsideFolderBox = px >= mx - 12 && px <= mx + mw + 12 && py >= my - 12 && py <= my + mh + 12;

            if (isInsideFolderBox) activeMenu.acceptApp(btn);
        }

        if (btn._wasMerged) {
            btn._wasMerged = false;
            dockUI._draggedOutKey = entityKey;
            resetMagnification(mainActor, 180, false);
            return;
        }

        if (isReleased && isOutside && !isInsideMain && entityId) {
            dockUI._draggedOutKey = entityKey;

            if (btn._isFolder) dockUI.folderManager.deleteFolder(entityId);
            else dockUI.appManager.removeApp(app);

            btn.opacity = 0;
            if (btn._isFolder || (app && app.get_state() !== Shell.AppState.RUNNING)) {
                playTrashEffect(app, px, py, Settings.iconSize);
            }

            mainActor._lastIconClickTime = 0;
            mainActor._structureChanged = true;
            mainActor._fixedSlots = null;

            resetMagnification(mainActor, 150, true);

            dockUI.queueRender('incremental');
            return;
        }

        btn.opacity = 255;
        btn.scale_x = 1.0;
        btn.scale_y = 1.0;
        btn.translation_x = 0;
        btn.translation_y = 0;
        btn.rotation_angle_z = 0;
        btn.rotation_angle_y = 0;
        btn.rotation_angle_x = 0;
        btn._wasDragged = false;

        if (!isReleased) moveWithSlide(dockUI.boxActor, btn, startIndex, _isVerticalDock(dockUI));
        else if (isInsideMain) _swapToPointer(btn, dockUI);
        if (isReleased && !_keepInRunningArea(app, btn, dockUI)) {
            if (isInsideMain && entityId && !btn._isFolder && !dockUI.appManager.hasApp(app)) {
                dockUI.appManager.pinByDrag(app);
            }
            saveDockLayout(dockUI, dockOrderKeys(dockUI.boxActor), entityKey);
        }

        mainActor._fixedSlots = null;
        mainActor._structureChanged = true;

        if (!isInsideMain) {
            resetMagnification(mainActor, 180, false);
        } else if (Settings.hoverZoom) {
            const isVert = _isVerticalDock(dockUI);
            applyRealtimeFrame(mainActor, px, py, isVert, dockUI.settings, Date.now());
        }

        dockUI.queueRender('incremental');
    }
}