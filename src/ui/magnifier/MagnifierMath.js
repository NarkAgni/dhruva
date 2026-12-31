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


import { isActorAlive } from '../../core/ActorState.js';
import { Settings } from '../../core/SettingsManager.js';
import { isDynamicPanelLayout, isPanelOrFullWidth } from '../../core/LayoutMode.js';


const CORRIDOR_BOX_PAD = 15;
const CORRIDOR_CLUSTER_PAD = 4;
const STATIC_STYLE_CLASSES = ['dock-separator', 'clock-module', 'dock-drag-handle', 'dhruva-music-pill'];

export function easeOutCirc(t) {
    return Math.sqrt(1 - Math.pow(t - 1, 2));
}

export function getDockButtons(dockActor) {
    if (!isActorAlive(dockActor)) return [];

    const box = dockActor.boxActor || dockActor;
    if (!isActorAlive(box)) return [];

    const buttons = [];

    box.get_children().forEach(c => {
        if (!isActorAlive(c) || !c.visible) return;
        const sClass = c.get_style_class_name ? c.get_style_class_name() : (c.style_class || '');
        if (
            sClass.includes('dock-app-button') ||
            sClass.includes('dock-module') ||
            sClass.includes('trash-module') ||
            sClass.includes('clock-module') ||
            sClass.includes('dock-separator') ||
            sClass.includes('dhruva-music-pill') ||
            c._isFolder || c._isGridBtn || c._isMusicPill || c._delegate
        ) {
            buttons.push(c);
        }
    });

    if (Settings.hybridPanelMode) return buttons;

    if (dockActor.extractedClock && isActorAlive(dockActor.extractedClock) && dockActor.extractedClock.get_parent() === dockActor) {
        buttons.push(dockActor.extractedClock);
    }
    if (dockActor.extractedDesktop && isActorAlive(dockActor.extractedDesktop) && dockActor.extractedDesktop.get_parent() === dockActor) {
        buttons.push(dockActor.extractedDesktop);
    }

    return buttons;
}

export function isStaticItem(actor) {
    if (actor._isOverflowBtn) return false;
    if (actor._isStatic) return true;
    const sClass = actor.get_style_class_name ? (actor.get_style_class_name() || '') : (actor.style_class || '');
    return STATIC_STYLE_CLASSES.some(name => sClass.includes(name));
}

// Order index of the icon under the pointer, or -1. Between two icons, the one with the closest edge wins.
export function findHoveredSlot(cursor, orderedSlots, orderedBtns, isVertical, maxDistance) {
    let hovered = -1;
    let nearest = maxDistance;

    orderedBtns.forEach((btn, orderIndex) => {
        if (isStaticItem(btn)) return;
        const half = (isVertical ? btn.height : btn.width) / 2;
        const edgeDistance = Math.abs(cursor - orderedSlots[orderIndex]) - half;
        if (edgeDistance < nearest) {
            nearest = edgeDistance;
            hovered = orderIndex;
        }
    });
    return hovered;
}

export function axisSpan(actor, isVertical) {
    const [x, y] = actor.get_transformed_position();
    const [w, h] = actor.get_transformed_size();
    return isVertical ? [y, y + h] : [x, x + w];
}

function isVerticalDockPosition(dockUI) {
    return dockUI.dockPosition === 'LEFT' || dockUI.dockPosition === 'RIGHT';
}

export function getPanelSideActors(dockActor) {
    const dockUI = dockActor._dockUI;
    if (!Settings.hybridPanelMode || !dockUI || !dockUI.panelIntegrator) return { start: [], end: [] };

    const integrator = dockUI.panelIntegrator;
    const ghosts = [...(dockUI._exitGhosts || [])];
    const ghostsOn = side => ghosts.filter(ghost => ghost._panelSide === side);
    return {
        start: [integrator.leftContainer, ...ghostsOn('start')].filter(actor => isActorAlive(actor)),
        end: [integrator.container, dockUI.extractedDesktop, dockUI.panelSeparator, ...ghostsOn('end')].filter(actor => isActorAlive(actor)),
    };
}

export function isPointerOnPanelItems(dockActor, px, py) {
    const { start, end } = getPanelSideActors(dockActor);
    return [...start, ...end].some(actor => {
        if (!actor.visible || !actor.reactive) return false;
        const [x, y] = actor.get_transformed_position();
        const [w, h] = actor.get_transformed_size();
        return px >= x && px <= x + w && py >= y && py <= y + h;
    });
}

export function isPointerInIconCorridor(dockActor, px, py, isVertical) {
    if (isPointerOnPanelItems(dockActor, px, py)) return false;
    if (!isPanelOrFullWidth() || !isActorAlive(dockActor.boxActor)) return true;

    const [boxStart, boxEnd] = axisSpan(dockActor.boxActor, isVertical);
    let start = boxStart - CORRIDOR_BOX_PAD;
    let end = boxEnd + CORRIDOR_BOX_PAD;

    for (const child of dockActor.boxActor.get_children()) {
        if (!isActorAlive(child) || !child.visible) continue;
        const [childStart, childEnd] = axisSpan(child, isVertical);
        start = Math.min(start, childStart - CORRIDOR_CLUSTER_PAD);
        end = Math.max(end, childEnd + CORRIDOR_CLUSTER_PAD);
    }

    const pointer = isVertical ? py : px;
    return pointer >= start && pointer <= end;
}

export function syncPanelSidesToBackground(dockActor) {
    const { start, end } = getPanelSideActors(dockActor);
    if (start.length === 0 && end.length === 0) return;

    const bg = dockActor.bgActor;
    const isVertical = isVerticalDockPosition(dockActor._dockUI);
    const axis = isVertical ? 'translation_y' : 'translation_x';
    let startMove = 0;
    let endMove = 0;

    if (isDynamicPanelLayout() && isActorAlive(bg) && bg._baseW !== undefined) {
        const base = isVertical ? bg._baseY : bg._baseX;
        const baseSize = isVertical ? bg._baseH : bg._baseW;
        const pos = isVertical ? bg.y : bg.x;
        const size = isVertical ? bg.height : bg.width;
        startMove = base - pos;
        endMove = (pos + size) - (base + baseSize);
    }

    start.forEach(actor => {
        actor[axis] = -startMove;
    });
    const bodyMove = dockActor.boxActor[axis];
    const separator = dockActor._dockUI.panelSeparator;
    end.forEach(actor => {
        actor[axis] = actor === separator && bodyMove !== 0 ? bodyMove : endMove;
    });
}

export function getFixedSlots(dockActor, isVertical, btns) {
    const cached = dockActor ? dockActor._fixedSlots : null;
    const boxX = dockActor.boxActor ? dockActor.boxActor.x : 0;
    const boxY = dockActor.boxActor ? dockActor.boxActor.y : 0;

    if (cached && cached.count === btns.length) {
        let sameButtons = true;
        for (let i = 0; i < btns.length; i++) {
            if (cached.buttons[i] !== btns[i]) {
                sameButtons = false;
                break;
            }

            const b = btns[i];
            const livePos = isVertical ? (b.y + boxY) + b.height / 2 : (b.x + boxX) + b.width / 2;
            if (Math.abs(livePos - cached.centersByBtn[i]) > 2) {
                sameButtons = false;
                break;
            }
        }
        if (sameButtons) return cached;
    }

    const centersByBtn = btns.map(b => {
        const localX = b.x + boxX;
        const localY = b.y + boxY;
        return isVertical ? localY + b.height / 2 : localX + b.width / 2;
    });

    const ordered = centersByBtn
        .map((center, btnIndex) => ({ center, btnIndex }))
        .sort((a, b) => (a.center - b.center) || (a.btnIndex - b.btnIndex));

    const orderToBtn = ordered.map(item => item.btnIndex);
    const orderedSlots = ordered.map(item => item.center);
    const btnToOrder = new Array(btns.length);

    for (let orderIndex = 0; orderIndex < orderToBtn.length; orderIndex++) {
        btnToOrder[orderToBtn[orderIndex]] = orderIndex;
    }

    const model = {
        count: btns.length,
        buttons: btns.slice(),
        centersByBtn,
        orderedSlots,
        orderToBtn,
        btnToOrder,
    };

    if (dockActor) {
        dockActor._fixedSlots = model;
    }
    return model;
}

export function isPointerWithinDockBounds(dockActor, px, py, isVertical, settings) {
    const isPanelOrFull = isPanelOrFullWidth();

    let boundsLeft, boundsRight, boundsTop, boundsBottom;

    if (isPanelOrFull && dockActor.boxActor && isActorAlive(dockActor.boxActor)) {
        const [bx, by] = dockActor.boxActor.get_transformed_position();
        const [bw, bh] = dockActor.boxActor.get_transformed_size();
        const iconSize = Settings.iconSize || 48;
        const extraReach = iconSize * Math.max(1, Settings.hoverZoomRadius ?? 3.0);

        boundsLeft = isVertical ? bx : bx - extraReach;
        boundsRight = isVertical ? bx + bw : bx + bw + extraReach;
        boundsTop = isVertical ? by - extraReach : by;
        boundsBottom = isVertical ? by + bh + extraReach : by + bh;
    } else {
        const [dx, dy] = dockActor.get_transformed_position();
        const [dw, dh] = dockActor.get_transformed_size();

        boundsLeft = dx;
        boundsRight = dx + dw;
        boundsTop = dy;
        boundsBottom = dy + dh;

        if (dockActor.bgActor) {
            const [bx, by] = dockActor.bgActor.get_transformed_position();
            const [bw, bh] = dockActor.bgActor.get_transformed_size();
            boundsLeft = Math.min(boundsLeft, bx);
            boundsRight = Math.max(boundsRight, bx + bw);
            boundsTop = Math.min(boundsTop, by);
            boundsBottom = Math.max(boundsBottom, by + bh);
        }
    }

    const pos = settings ? (Settings.dockPosition || 'BOTTOM') : 'BOTTOM';

    const padLateral = 18;
    const padScreenEdge = 25;
    const padWindowEdge = 6;

    let padLeft = padLateral;
    let padRight = padLateral;
    let padTop = padLateral;
    let padBottom = padLateral;

    if (pos === 'BOTTOM') {
        padTop = padWindowEdge;
        padBottom = padScreenEdge;
    } else if (pos === 'TOP') {
        padTop = padScreenEdge;
        padBottom = padWindowEdge;
    } else if (pos === 'LEFT') {
        padLeft = padScreenEdge;
        padRight = padWindowEdge;
    } else if (pos === 'RIGHT') {
        padLeft = padWindowEdge;
        padRight = padScreenEdge;
    }

    return px >= (boundsLeft - padLeft) &&
           px <= (boundsRight + padRight) &&
           py >= (boundsTop - padTop) &&
           py <= (boundsBottom + padBottom);
}