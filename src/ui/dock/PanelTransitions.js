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
import Gio from 'gi://Gio';
import Pango from 'gi://Pango';

import { Settings } from '../../core/SettingsManager.js';
import { visualLeaves } from '../../core/panel/TrayManager.js';
import {
    holdMagnifier, playBackgroundResize, playEnter, playGhostExit, playSquashStretch, resumePose, slideBack, visualPose,
} from './DockTransitions.js';


const MIN_MOVE_PX = 1;
const VISIBLE_START_OPACITY = 1;
const ENTER_DELAY_MS = 90;
const GHOST_FADE_MS = 120;

function isVerticalDock(dockUI) {
    return dockUI.dockPosition === 'LEFT' || dockUI.dockPosition === 'RIGHT';
}

function isFiniteRect(rect) {
    return Object.values(rect).every(Number.isFinite);
}

function rectWithin(actor, root) {
    const { x1, y1, x2, y2 } = actor.allocation;
    const rect = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    for (let node = actor.get_parent(); node && node !== root; node = node.get_parent()) {
        rect.x += node.allocation.x1;
        rect.y += node.allocation.y1;
    }
    return rect;
}

function panelRect(dockUI, actor, side) {
    const bg = dockUI.bgActor;
    const isEnd = side === 'end';
    const isVertical = isVerticalDock(dockUI);
    const rect = rectWithin(actor, dockUI.actor);
    rect.x -= bg._baseX + (isEnd && !isVertical ? bg._baseW : 0);
    rect.y -= bg._baseY + (isEnd && isVertical ? bg._baseH : 0);
    return rect;
}

function describeLeaf(leaf, root) {
    const node = leaf.peek_theme_node ? leaf.peek_theme_node() : null;
    if (!node) return null;

    const color = `color: ${node.get_foreground_color().to_string()};`;
    const rect = rectWithin(leaf, root);
    if (!isFiniteRect(rect)) return null;
    if ('icon_size' in leaf) {
        const icon = leaf.gicon ? leaf.gicon.to_string() : null;
        return icon ? { ...rect, icon, size: leaf.icon_size, style: color } : null;
    }
    if (!('clutter_text' in leaf)) return null;

    const font = node.get_font();
    const fontSize = font.get_size() / Pango.SCALE / Settings.uiScale;
    return {
        ...rect,
        text: leaf.text,
        style: `${color} font-family: "${font.get_family()}"; font-size: ${fontSize}px; font-weight: ${Number(font.get_weight())};`,
    };
}

function describeParts({ actor, content }) {
    return content.get_children()
        .flatMap(child => visualLeaves(child))
        .map(leaf => describeLeaf(leaf, actor))
        .filter(Boolean);
}

function canAnimatePanel(dockUI) {
    return Settings.hybridPanelMode && dockUI._initialLayoutDone && dockUI.panelIntegrator.isIntegrated() &&
        dockUI.actor.is_mapped() && !dockUI.isOverviewActive && !dockUI.actor._isDragging;
}

export function capturePanelScene(dockUI, withParts = false) {
    if (!canAnimatePanel(dockUI)) return null;

    const items = new Map();
    for (const item of dockUI.panelIntegrator.panelItems()) {
        const { key, actor, side } = item;
        const rect = panelRect(dockUI, actor, side);
        if (!isFiniteRect(rect)) return null;
        rect.x += actor.translation_x;
        rect.y += actor.translation_y;
        const parts = withParts && item.content ? describeParts(item) : [];
        items.set(key, { ...rect, side, parts, pose: visualPose(actor) });
    }

    const { bgActor: bg, boxActor: box } = dockUI;
    const [originX, originY] = dockUI.actor.get_transformed_position();
    return {
        items,
        bg: { x: originX + bg.x, y: originY + bg.y, w: bg.width, h: bg.height },
        box: { x: originX + box.x + box.translation_x, y: originY + box.y + box.translation_y },
        trayNames: dockUI.panelIntegrator.trayNames(),
    };
}

export function settlePanelItems(dockUI) {
    for (const { actor } of dockUI.panelIntegrator.panelItems()) {
        actor.remove_all_transitions();
        actor.set({ opacity: 255, scale_x: 1, scale_y: 1, translation_x: 0, translation_y: 0 });
        actor.set_pivot_point(0, 0);
    }
}

function slideFrom(actor, isVertical, distance) {
    const current = isVertical ? actor.translation_y : actor.translation_x;
    if (Math.abs(distance - current) < MIN_MOVE_PX) return false;

    slideBack(actor, isVertical ? 0 : distance, isVertical ? distance : 0);
    return true;
}

function isSamePose(a, b) {
    return Object.keys(a).every(prop => a[prop] === b[prop]);
}

function spawnPanelGhost(dockUI, { x, y, w, h, side, parts }) {
    const bg = dockUI.bgActor;
    const isEnd = side === 'end';
    const isVertical = isVerticalDock(dockUI);
    const ghost = new St.Widget({ name: 'DhruvaPanelGhost', reactive: false });
    ghost._panelSide = side;
    ghost.set_position(
        x + bg._baseX + (isEnd && !isVertical ? bg._baseW : 0),
        y + bg._baseY + (isEnd && isVertical ? bg._baseH : 0)
    );
    ghost.set_size(w, h);
    ghost.set_pivot_point(0.5, 0.5);

    for (const part of parts) {
        const actor = part.icon
            ? new St.Icon({ gicon: Gio.Icon.new_for_string(part.icon), icon_size: part.size, style: part.style })
            : new St.Label({ text: part.text, style: part.style });
        actor.set_position(part.x, part.y);
        ghost.add_child(actor);
    }
    dockUI.actor.add_child(ghost);
    playGhostExit(dockUI, ghost, 1, GHOST_FADE_MS);
}

function hasTrayChanged(before, after) {
    return before.length !== after.length || before.some(name => !after.includes(name));
}

export function playPanelScene(dockUI, scene) {
    dockUI.actor.get_allocation_box();

    const { panelIntegrator, dockPosition, boxActor: box } = dockUI;
    const isVertical = isVerticalDock(dockUI);
    const mainAxis = isVertical ? 'y' : 'x';
    const removed = new Map(scene.items);
    const dragged = panelIntegrator.draggedItem();
    let isAnimating = false;

    for (const { key, actor, side } of panelIntegrator.panelItems()) {
        const old = scene.items.get(key);
        removed.delete(key);
        if (!old) {
            playEnter(actor, dockPosition, VISIBLE_START_OPACITY, ENTER_DELAY_MS);
            isAnimating = true;
            continue;
        }
        const distance = old[mainAxis] - panelRect(dockUI, actor, side)[mainAxis];
        if (actor === dragged) {
            actor[isVertical ? 'translation_y' : 'translation_x'] = distance;
            continue;
        }
        if (slideFrom(actor, isVertical, distance)) isAnimating = true;
        if (!isSamePose(old.pose, visualPose(actor))) resumePose(actor, old.pose, dockPosition);
    }

    for (const item of removed.values()) {
        if (item.parts.length === 0) continue;
        spawnPanelGhost(dockUI, item);
        isAnimating = true;
    }

    const arrow = panelIntegrator.trayArrow();
    if (arrow && scene.items.has(arrow.key) && hasTrayChanged(scene.trayNames, panelIntegrator.trayNames())) {
        arrow.actor.set_pivot_point(0.5, 0.5);
        playSquashStretch(arrow.actor);
    }

    if (!dockUI.actor._isZoomActive) {
        const origin = dockUI.actor.get_transformed_position();
        const boxStart = isVertical ? origin[1] + box.y : origin[0] + box.x;
        if (slideFrom(box, isVertical, scene.box[mainAxis] - boxStart)) isAnimating = true;
        if (playBackgroundResize(dockUI, scene.bg, -origin[0], -origin[1])) isAnimating = true;
    }
    if (isAnimating) holdMagnifier(dockUI, true);
}
