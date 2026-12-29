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
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { Settings } from '../../core/SettingsManager.js';
import { isActorAlive, markActorDisposed } from '../../core/Utils.js';
import { setEdgePivot } from './DockButtonBase.js';
import { isPointerWithinDockBounds } from '../magnifier/MagnifierMath.js';
import { queueMagnifierMotion } from '../magnifier/MagnifierFrameEngine.js';


const MOVE_MS = 300;
const ENTER_MS = 340;
const ENTER_FADE_MS = 180;
const EXIT_MS = 220;
const BG_RESIZE_MS = 300;
const ATTENTION_MS = 460;
const INDICATOR_POP_MS = 320;

const ENTER_START_SCALE = 0.3;
const EXIT_END_SCALE = 0.35;
const EDGE_DRIFT_PX = 14;
const MIN_MOVE_PX = 1;

const GHOST_TYPES = ['app', 'folder', 'module', 'minimized'];
const ENTER_TYPES = ['app', 'folder', 'module', 'overflow', 'separator', 'music-pill', 'minimized'];


function towardDockEdge(dockPos) {
    switch (dockPos) {
        case 'TOP': return [0, -1];
        case 'LEFT': return [-1, 0];
        case 'RIGHT': return [1, 0];
        default: return [0, 1];
    }
}

function transformedRect(actor) {
    if (!actor.has_allocation()) return null;

    const [x, y] = actor.get_transformed_position();
    const [w, h] = actor.get_transformed_size();
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
    return { x, y, w, h };
}

function dockLocalRect(actor, dockActor) {
    if (!actor.has_allocation() || actor.width <= 0 || actor.height <= 0) return null;

    let x = 0;
    let y = 0;
    let node = actor;
    while (node !== dockActor) {
        if (!node) return null;
        x += node.x;
        y += node.y;
        node = node.get_parent();
    }
    return { x, y, w: actor.width, h: actor.height };
}

function visualSlot(actor, dockActor) {
    const slot = dockLocalRect(actor, dockActor);
    if (slot && !dockActor._isZoomActive) {
        slot.x += actor.translation_x;
        slot.y += actor.translation_y;
    }
    return slot;
}

export function visualPose(actor) {
    return { opacity: actor.opacity, scale_x: actor.scale_x, scale_y: actor.scale_y };
}

function baseBackgroundRect(bg) {
    if (bg._baseW === undefined) return null;
    return { x: bg._baseX, y: bg._baseY, w: bg._baseW, h: bg._baseH };
}

function visualBackgroundRect(dockUI) {
    const bg = dockUI.bgActor;
    if (dockUI.actor._isZoomActive) return baseBackgroundRect(bg);
    return { x: bg.x, y: bg.y, w: bg.width, h: bg.height };
}

function resumeMagnifier(dockUI) {
    if (!isActorAlive(dockUI.actor) || !dockUI.actor._isMagSetup) return;
    const [px, py] = global.get_pointer();
    const isVertical = dockUI.dockPosition === 'LEFT' || dockUI.dockPosition === 'RIGHT';
    queueMagnifierMotion(dockUI.actor, px, py, isVertical, dockUI.settings);
}

function ghostSet(dockUI) {
    if (!dockUI._exitGhosts) dockUI._exitGhosts = new Set();
    return dockUI._exitGhosts;
}


export function captureDockTransition(dockUI) {
    if (!dockUI._initialLayoutDone || !dockUI.actor.is_mapped()) return null;

    const keys = new Set(dockUI._actorRegistry.keys());
    const rects = new Map();
    const slots = new Map();
    const actors = new Map();
    for (const [key, entry] of dockUI._actorRegistry) {
        if (!isActorAlive(entry.actor) || !entry.actor.is_mapped()) continue;
        const rect = transformedRect(entry.actor);
        if (!rect) continue;
        rects.set(key, rect);
        actors.set(key, { actor: entry.actor, type: entry.type, isRunning: entry.isRunning, pose: visualPose(entry.actor) });

        const slot = visualSlot(entry.actor, dockUI.actor);
        if (slot) slots.set(key, slot);
    }

    return {
        keys,
        rects,
        slots,
        actors,
        origin: dockUI.actor.get_transformed_position(),
        bgRect: visualBackgroundRect(dockUI),
    };
}

export function releaseRemovedItems(dockUI, transition, keptKeys) {
    const draggedOutKey = dockUI._draggedOutKey;

    for (const [key, { actor, type }] of transition.actors) {
        if (keptKeys.has(key) || key === draggedOutKey || !GHOST_TYPES.includes(type)) continue;
        if (actor === dockUI.musicPill || actor._isOverflowBtn) continue;
        spawnExitGhost(dockUI, actor, transition.rects.get(key));
    }
}

function spawnExitGhost(dockUI, actor, rect) {
    const [width, height] = actor.get_size();
    if (width <= 0 || height <= 0) return;

    const scale = rect.w / width;

    actor.remove_all_transitions();
    actor.get_parent().remove_child(actor);
    markActorDisposed(actor);
    actor.reactive = false;

    actor.set_pivot_point(0.5, 0.5);
    actor.set_size(width, height);
    actor.set_scale(scale, scale);
    actor.translation_x = 0;
    actor.translation_y = 0;
    actor.set_position(rect.x + (rect.w - width) / 2, rect.y + (rect.h - height) / 2);
    Main.layoutManager.uiGroup.add_child(actor);

    playGhostExit(dockUI, actor, scale);
}

export function playGhostExit(dockUI, actor, scale, fadeMs = EXIT_MS) {
    const [edgeX, edgeY] = towardDockEdge(dockUI.dockPosition);
    const ghosts = ghostSet(dockUI);
    ghosts.add(actor);

    actor.ease({ opacity: 0, duration: fadeMs, mode: Clutter.AnimationMode.EASE_IN_QUAD });
    actor.ease({
        scale_x: scale * EXIT_END_SCALE,
        scale_y: scale * EXIT_END_SCALE,
        translation_x: edgeX * EDGE_DRIFT_PX,
        translation_y: edgeY * EDGE_DRIFT_PX,
        duration: EXIT_MS,
        mode: Clutter.AnimationMode.EASE_IN_QUAD,
        onStopped: () => {
            ghosts.delete(actor);
            actor.destroy();
        },
    });
}

export function playDockTransition(dockUI, transition) {
    if (!isActorAlive(dockUI.actor)) return;

    dockUI.actor.get_allocation_box();
    dockUI.boxActor.get_allocation_box();

    const dockScale = dockUI.actor.scale_x;
    if (!(dockScale > 0)) return;
    const isVertical = dockUI.dockPosition === 'LEFT' || dockUI.dockPosition === 'RIGHT';
    const [px, py] = global.get_pointer();
    const canSlide = !(Settings.hoverZoom && isPointerWithinDockBounds(dockUI.actor, px, py, isVertical, dockUI.settings));

    const [originX, originY] = dockUI.actor.get_transformed_position();
    const shiftX = (transition.origin[0] - originX) / dockScale;
    const shiftY = (transition.origin[1] - originY) / dockScale;

    let isAnimating = false;
    for (const [key, entry] of dockUI._actorRegistry) {
        if (transition.rects.has(key)) {
            const oldSlot = transition.slots.get(key);
            if (canSlide && oldSlot && playSlide(entry.actor, dockUI.actor, oldSlot, shiftX, shiftY)) isAnimating = true;
            if (canSlide && !dockUI.actor._isZoomActive) resumePose(entry.actor, transition.actors.get(key).pose, dockUI.dockPosition);
            if (entry.isRunning && !transition.actors.get(key).isRunning) playIndicatorPop(entry.actor, dockUI);
        } else if (!transition.keys.has(key) && ENTER_TYPES.includes(entry.type)) {
            playEnter(entry.actor, dockUI.dockPosition);
            isAnimating = true;
        }
    }

    const canResizeBackground = canSlide && !dockUI.actor._isZoomActive;
    if (canResizeBackground && playBackgroundResize(dockUI, transition.bgRect, shiftX, shiftY)) isAnimating = true;
    if (playPendingAttention(dockUI)) isAnimating = true;
    if (['translation-x', 'translation-y'].some(name => dockUI.boxActor.get_transition(name))) isAnimating = true;

    holdMagnifier(dockUI, isAnimating);
    resumeMagnifier(dockUI);
}

function playSlide(actor, dockActor, oldSlot, shiftX, shiftY) {
    const newSlot = dockLocalRect(actor, dockActor);
    if (!newSlot) return false;

    const dx = oldSlot.x - newSlot.x + shiftX;
    const dy = oldSlot.y - newSlot.y + shiftY;
    if (Math.abs(dx) < MIN_MOVE_PX && Math.abs(dy) < MIN_MOVE_PX) return false;

    slideBack(actor, dx, dy);
    return true;
}

export function slideBack(actor, dx, dy) {
    actor.remove_transition('translation-x');
    actor.remove_transition('translation-y');
    actor.translation_x = dx;
    actor.translation_y = dy;
    actor.ease({
        translation_x: 0,
        translation_y: 0,
        duration: MOVE_MS,
        mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
    });
}

export function resumePose(actor, pose, dockPos) {
    if (pose.opacity === 255 && pose.scale_x === 1 && pose.scale_y === 1) return;

    setEdgePivot(actor, dockPos);
    actor.opacity = pose.opacity;
    actor.set_scale(pose.scale_x, pose.scale_y);
    actor.ease({
        opacity: 255,
        scale_x: 1.0,
        scale_y: 1.0,
        duration: ENTER_FADE_MS,
        mode: Clutter.AnimationMode.EASE_OUT_QUAD,
    });
}

export function playEnter(actor, dockPos, startOpacity = 0, delay = 0) {
    const [edgeX, edgeY] = towardDockEdge(dockPos);

    actor.remove_all_transitions();
    setEdgePivot(actor, dockPos);
    actor.opacity = startOpacity;
    actor.set_scale(ENTER_START_SCALE, ENTER_START_SCALE);
    actor.translation_x = edgeX * EDGE_DRIFT_PX;
    actor.translation_y = edgeY * EDGE_DRIFT_PX;

    actor.ease({
        opacity: 255,
        delay,
        duration: ENTER_FADE_MS,
        mode: Clutter.AnimationMode.EASE_OUT_QUAD,
    });
    actor.ease({
        scale_x: 1.0,
        scale_y: 1.0,
        translation_x: 0,
        translation_y: 0,
        delay,
        duration: ENTER_MS,
        mode: Clutter.AnimationMode.EASE_OUT_BACK,
    });
}

function playIndicatorPop(actor, dockUI) {
    const indicator = actor._indicatorActor;
    if (!indicator) return;

    const isZoomed = dockUI.actor._isZoomActive;
    const targetX = isZoomed ? 1.0 / Math.max(0.01, actor.scale_x) : 1.0;
    const targetY = isZoomed ? 1.0 / Math.max(0.01, actor.scale_y) : 1.0;

    setEdgePivot(indicator, dockUI.dockPosition);
    indicator.opacity = 0;
    indicator.set_scale(0.2 * targetX, 0.2 * targetY);
    indicator.ease({ opacity: 255, duration: INDICATOR_POP_MS / 2, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
    indicator.ease({
        scale_x: targetX,
        scale_y: targetY,
        duration: INDICATOR_POP_MS,
        mode: Clutter.AnimationMode.EASE_OUT_BACK,
    });
}

export function playBackgroundResize(dockUI, oldRect, shiftX, shiftY) {
    const bg = dockUI.bgActor;
    const newRect = baseBackgroundRect(bg);
    if (!oldRect || !newRect || bg._isMagResetting) return false;

    const from = { x: oldRect.x + shiftX, y: oldRect.y + shiftY, width: oldRect.w, height: oldRect.h };
    const to = { x: newRect.x, y: newRect.y, width: newRect.w, height: newRect.h };

    const hasChanged = Object.keys(to).some(prop => Math.abs(to[prop] - from[prop]) >= MIN_MOVE_PX);
    if (!hasChanged) return false;

    const isAlreadyResizing = Object.keys(from).every(prop => Math.abs(bg[prop] - from[prop]) < MIN_MOVE_PX);
    if (isAlreadyResizing) return true;

    bg.remove_all_transitions();
    bg.set_position(from.x, from.y);
    bg.set_size(from.width, from.height);
    bg.ease({ ...to, duration: BG_RESIZE_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC });
    return true;
}

export function requestAttention(dockUI, matcher) {
    dockUI._pendingAttention = matcher;
}

function playPendingAttention(dockUI) {
    const matcher = dockUI._pendingAttention;
    dockUI._pendingAttention = null;
    if (!matcher) return false;

    for (const entry of dockUI._actorRegistry.values()) {
        if (matcher(entry.actor)) {
            setEdgePivot(entry.actor, dockUI.dockPosition);
            playSquashStretch(entry.actor);
            return true;
        }
    }
    return false;
}

export function playSquashStretch(actor) {
    const step = ATTENTION_MS / 4;
    actor.ease({
        scale_x: 1.14,
        scale_y: 0.84,
        duration: step,
        mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        onComplete: () => actor.ease({
            scale_x: 0.92,
            scale_y: 1.12,
            duration: step,
            mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
            onComplete: () => actor.ease({
                scale_x: 1.0,
                scale_y: 1.0,
                duration: step * 2,
                mode: Clutter.AnimationMode.EASE_OUT_BACK,
            }),
        }),
    });
}

export function holdMagnifier(dockUI, isAnimating) {
    if (dockUI._transitionHoldId) {
        dockUI.registry.remove(dockUI._transitionHoldId);
        dockUI._transitionHoldId = null;
    }

    dockUI.actor._flipAnimating = isAnimating;
    if (!isAnimating) return;

    dockUI._transitionHoldId = dockUI.registry.addTimeout(GLib.PRIORITY_DEFAULT, Math.max(ENTER_MS, ATTENTION_MS), () => {
        dockUI._transitionHoldId = null;
        dockUI.actor._flipAnimating = false;
        resumeMagnifier(dockUI);
        return GLib.SOURCE_REMOVE;
    });
}

export function cancelDockTransitions(dockUI) {
    if (dockUI._transitionHoldId && dockUI.registry) {
        dockUI.registry.remove(dockUI._transitionHoldId);
        dockUI._transitionHoldId = null;
    }
    for (const ghost of [...ghostSet(dockUI)]) ghost.remove_all_transitions();
}