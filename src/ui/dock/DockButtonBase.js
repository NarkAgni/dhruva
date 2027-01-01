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

import { focusStyle, HOVER_BG_SCALE } from './FocusStyle.js';
import { focusedDotIndex } from './WindowOrder.js';
import { Settings } from '../../core/SettingsManager.js';
import { hexToRgba, setBoxVertical, isActorAlive } from '../../core/Utils.js';


const DEFAULT_HOVER_DURATION_MS = 200;
const INDICATOR_EASE_MS = 160;
const HOVER_BG_GROWTH = 4;
const INDICATOR_SIZE_RE = /width:\s*\d+px;\s*height:\s*\d+px;\s*/i;

export function hoverBgStyle(color, radius) {
    const duration = Settings.hoverAnimation ? 150 : 0;
    return 'background-color: ' + color + '; border-radius: ' + radius + 'px; transition-duration: ' + duration + 'ms;';
}

export function setHoverBgExpanded(hoverBg, isExpanded) {
    const growth = HOVER_BG_GROWTH * Settings.uiScale;
    const scale = isExpanded ? HOVER_BG_SCALE * (hoverBg.width + growth) / hoverBg.width : HOVER_BG_SCALE;
    const duration = Settings.hoverAnimation ? DEFAULT_HOVER_DURATION_MS : 0;
    // Grow along the dock only, leaving the space reserved for dots clear.
    const dots = Settings.showRunningIndicators && Settings.indicatorStyle === 'dot';
    const vertical = Settings.dockPosition === 'LEFT' || Settings.dockPosition === 'RIGHT';
    hoverBg.ease({
        scale_x: dots && vertical ? HOVER_BG_SCALE : scale,
        scale_y: dots && !vertical ? HOVER_BG_SCALE : scale,
        duration, mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
    });
}

export function scaleHoverBg(hoverBg) {
    hoverBg.set_scale(HOVER_BG_SCALE, HOVER_BG_SCALE);
    hoverBg._baseScaleX = HOVER_BG_SCALE;
    hoverBg._baseScaleY = HOVER_BG_SCALE;
}

export function getHoverBgRadius(iconSize) {
    return Math.max(6, Math.min(10, Math.round(iconSize / Settings.uiScale * 0.18)));
}

export function getPreviewBoxOpacity() {
    const rawOp = Settings.tooltipOpacity;
    return Number.isFinite(rawOp) ? Math.max(0, Math.min(100, rawOp)) / 100.0 : 0.25;
}

export function previewBoxColor(color, alpha) {
    return alpha > 0 ? hexToRgba(color || '#ffffff', Math.min(1.0, alpha)) : 'transparent';
}

function getPreviewBoxBaseAlpha() {
    return Math.min(0.80, getPreviewBoxOpacity());
}

function restingBoxColor(indProps, isIndicatorActive) {
    if (!isIndicatorActive || !Settings.highlightRunningApps) return 'transparent';
    if ((Settings.indicatorStyle || 'dot') === 'dot')
        return previewBoxColor('#ffffff', Settings.inactiveAppOpacity / 100);
    if (Settings.hoverZoom) return 'transparent';
    return previewBoxColor(indProps?.indColor, getPreviewBoxBaseAlpha());
}

// Both focus changes and pointer events can arrive while a preview is open.
// Keep focus visible until the active window changes, even during hover zoom.
function syncButtonBackground(btn, radius) {
    const bg = btn._hoverBg;
    if (btn._hasFocusTile) {
        bg.add_style_class_name('dhruva-app-focus');
        bg.set_style(focusStyle(Settings, radius));
        return;
    }

    bg.remove_style_class_name('dhruva-app-focus');
    let color = btn._baseBg;
    if (btn.hover && !Settings.hoverZoom) {
        const alpha = getPreviewBoxBaseAlpha();
        color = btn._hasRunningIndicator
            ? previewBoxColor(btn._indProps?.indColor, alpha * 1.8)
            : previewBoxColor('#ffffff', alpha * 0.72);
    }
    bg.set_style(hoverBgStyle(color, radius));
}

export function stripIndicatorSize(style) {
    return (style || '').replace(INDICATOR_SIZE_RE, '');
}

function getDynamicIndicatorLength(isFocused) {
    const iconSize = Settings.iconSize || 48;
    const activeLen = Math.min(iconSize - 4, Math.max(22, Math.floor(iconSize * 0.52)));
    const inactiveLen = Math.max(12, Math.floor(activeLen * 0.45));
    return isFocused ? activeLen : inactiveLen;
}

export function syncDynamicIndicator(dotBox, indProps, isVerticalDock, isFocused) {
    const length = getDynamicIndicatorLength(isFocused);
    const style = stripIndicatorSize(indProps.style);
    dotBox.get_children().forEach(dot => {
        dot.set_style(style);
        dot.remove_all_transitions();
        if (isVerticalDock) {
            dot.width = indProps.dw;
            dot.ease({ height: length, duration: INDICATOR_EASE_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC });
        } else {
            dot.height = indProps.dh;
            dot.ease({ width: length, duration: INDICATOR_EASE_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC });
        }
    });
}

export function createBaseButtonContainer(appBox) {
    const btn = new St.Bin({
        child: appBox,
        style_class: 'dock-app-button',
        reactive: true,
        track_hover: true,
        can_focus: false,
        clip_to_allocation: false,
        x_expand: true,
        y_expand: true,
        x_align: Clutter.ActorAlign.FILL,
        y_align: Clutter.ActorAlign.FILL
    });
    btn.set_pivot_point(0.5, 0.5);
    btn.set_style('background-color: transparent;');
    return btn;
}

const CRISP_OVERSAMPLE = 2;

export function attachCrispIcon(btn, icon, restSize, zoomSize) {
    btn._crispIcon = icon;
    btn._crispRestSize = restSize;
    btn._crispZoomSize = zoomSize * CRISP_OVERSAMPLE;
    btn._crispHiRes = false;
}

export function setCrispIconHiRes(btn, hiRes) {
    if (!btn._crispIcon || btn._crispHiRes === hiRes || !isActorAlive(btn._crispIcon)) return;
    btn._crispHiRes = hiRes;
    btn._crispIcon.set_icon_size(hiRes ? btn._crispZoomSize : btn._crispRestSize);
}

const EDGE_PIVOTS = {
    BOTTOM: [0.5, 1.0],
    TOP: [0.5, 0.0],
    LEFT: [0.0, 0.5],
    RIGHT: [1.0, 0.5],
};

export function setEdgePivot(actor, dockPosition) {
    const [px, py] = EDGE_PIVOTS[dockPosition] || EDGE_PIVOTS.BOTTOM;
    actor.set_pivot_point(px, py);
}

export function counterScaleIndicator(indicator, dockPosition, scaleX, scaleY) {
    const antiX = 1.0 / Math.max(0.01, scaleX);
    const antiY = 1.0 / Math.max(0.01, scaleY);
    const baseX = indicator._baseScaleX !== undefined ? indicator._baseScaleX : 1.0;
    const baseY = indicator._baseScaleY !== undefined ? indicator._baseScaleY : 1.0;

    setEdgePivot(indicator, dockPosition);
    indicator.scale_x = baseX * antiX;
    indicator.scale_y = baseY * antiY;
    // Only the tile overhang grows with zoom. Keep the dots and gap fixed.
    const tx = indicator._baseTx || 0;
    const ty = indicator._baseTy || 0;
    const overhang = indicator._tileOverhang || 0;
    indicator.translation_x = tx * antiX + Math.sign(tx) * overhang * (1 - antiX);
    indicator.translation_y = ty * antiY + Math.sign(ty) * overhang * (1 - antiY);
}

export function counterScaleButtonIndicators(btn, dockPosition) {
    const appBox = btn.get_child ? btn.get_child() : null;
    if (!appBox) return;

    for (const child of appBox.get_children()) {
        if (child._isIndicator) counterScaleIndicator(child, dockPosition, btn.scale_x, btn.scale_y);
    }
}

export function createIndicatorBox(dockPosition, isVerticalDock, indProps, count, iconSize, isFocused = false, windows = []) {
    let dotX = Clutter.ActorAlign.CENTER;
    let dotY = Clutter.ActorAlign.CENTER;
    if (dockPosition === 'BOTTOM') dotY = Clutter.ActorAlign.END;
    else if (dockPosition === 'TOP') dotY = Clutter.ActorAlign.START;
    else if (dockPosition === 'LEFT') dotX = Clutter.ActorAlign.START;
    else if (dockPosition === 'RIGHT') dotX = Clutter.ActorAlign.END;

    const indStyle = Settings.indicatorStyle || 'dot';
    let dw = indProps.dw;
    let dh = indProps.dh;

    if (indStyle === 'windows') {
        const len = getDynamicIndicatorLength(isFocused);
        if (isVerticalDock) {
            dh = len;
        } else {
            dw = len;
        }
    }

    const dotSize = isVerticalDock ? dh : dw;
    let spacing = 4;
    const maxDots = Math.max(1, Math.floor((iconSize + spacing) / (dotSize + spacing)));
    const numDots = Settings.indicatorSingle ? 1 : Math.max(1, Math.min(count, maxDots));

    let focusedIndex = -1;
    let pillLength = dotSize;
    if (indStyle === 'dot' && isFocused) {
        focusedIndex = focusedDotIndex(windows, global.display.get_focus_window(), numDots);

        const target = Math.round(dotSize * Settings.focusedDotStretch);
        const others = numDots - 1;
        if (target + others * (dotSize + spacing) > iconSize) spacing = 2;
        pillLength = Math.min(target, iconSize - others * (dotSize + spacing));
    }

    const dotBox = new St.BoxLayout({
        x_align: dotX,
        y_align: dotY,
        x_expand: true,
        y_expand: true,
        clip_to_allocation: false,
        reactive: false
    });
    setBoxVertical(dotBox, isVerticalDock);
    dotBox._isIndicator = true;
    setEdgePivot(dotBox, dockPosition);
    dotBox._baseTx = indProps.tx;
    dotBox._baseTy = indProps.ty;
    dotBox._tileOverhang = indProps.tileOverhang;
    dotBox.translation_x = indProps.tx;
    dotBox.translation_y = indProps.ty;
    dotBox.set_style(`spacing: ${spacing}px;`);

    const cleanStyle = stripIndicatorSize(indProps.style);
    for (let i = 0; i < numDots; i++) {
        const dot = new St.Widget({ reactive: false });
        const focused = i === focusedIndex;
        dot.set_size(focused && !isVerticalDock ? pillLength : dw,
            focused && isVerticalDock ? pillLength : dh);
        dot.set_style(cleanStyle);
        dotBox.add_child(dot);
    }
    return dotBox;
}

export function attachHoverBackground(dockUI, btn, appBox, isIndicatorActive, indProps, dims) {
    const { iconSize } = dims;
    const radius = getHoverBgRadius(iconSize);

    const baseBg = restingBoxColor(indProps, isIndicatorActive);

    const hoverBg = new St.Widget({
        style_class: 'dock-hover-bg',
        reactive: false,
        clip_to_allocation: false
    });

    hoverBg._isHoverBg = true;
    hoverBg.set_pivot_point(0.5, 0.5);
    scaleHoverBg(hoverBg);
    hoverBg.set_size(iconSize, iconSize);
    hoverBg.set_x_align(Clutter.ActorAlign.CENTER);
    hoverBg.set_y_align(Clutter.ActorAlign.CENTER);
    hoverBg.set_style(hoverBgStyle(baseBg, radius));

    appBox.insert_child_at_index(hoverBg, 0);

    btn._baseBg = baseBg;
    btn._hoverBg = hoverBg;
    btn._indProps = indProps;

    btn.connectObject('notify::hover', () => {
        if (btn.hover) dockUI.hoveredAppButton = btn;
        else if (dockUI.hoveredAppButton === btn) dockUI.hoveredAppButton = null;

        if (Settings.hoverZoom) return;

        if (Settings.hoverAnimation) setHoverBgExpanded(hoverBg, btn.hover);

        syncButtonBackground(btn, getHoverBgRadius(iconSize));
    }, btn);
}

attachHoverBackground.updateState = function (btn, isRunning, windows = [], indProps, dockUI, isFocused = false) {
    if (!btn || !isActorAlive(btn)) return;

    const showIndicators = Settings.showRunningIndicators;
    const hoverZoom = Boolean(Settings.hoverZoom);
    const isIndicatorActive = isRunning && showIndicators;
    const isVerticalDock = dockUI.dockPosition === 'LEFT' || dockUI.dockPosition === 'RIGHT';
    const indStyle = Settings.indicatorStyle || 'dot';

    btn._hasRunningIndicator = isIndicatorActive;
    btn._hasFocusTile = isIndicatorActive && isFocused && indStyle === 'dot' && Settings.highlightRunningApps;
    btn._indProps = indProps;

    const appBox = btn._appBox || btn.get_child();
    if (!appBox || !isActorAlive(appBox)) return;

    const { iconSize } = btn._dims;

    if (isIndicatorActive && indStyle === 'windows' && btn._indicatorActor && isActorAlive(btn._indicatorActor)) {
        syncDynamicIndicator(btn._indicatorActor, indProps, isVerticalDock, isFocused);
    } else {
        if (btn._indicatorActor && isActorAlive(btn._indicatorActor)) {
            appBox.remove_child(btn._indicatorActor);
            btn._indicatorActor.destroy();
            btn._indicatorActor = null;
        }

        if (isIndicatorActive) {
            const count = (indStyle === 'line' || indStyle === 'windows') ? 1 : Math.max(1, windows.length);
            const dotBox = createIndicatorBox(dockUI.dockPosition, isVerticalDock, indProps, count, iconSize, isFocused, windows);
            appBox.add_child(dotBox);
            btn._indicatorActor = dotBox;
        }
    }

    const baseBg = restingBoxColor(indProps, isIndicatorActive);
    btn._baseBg = baseBg;

    if (btn._hoverBg && isActorAlive(btn._hoverBg)) {
        const curRadius = getHoverBgRadius(iconSize);

        syncButtonBackground(btn, curRadius);
        if (!hoverZoom) setHoverBgExpanded(btn._hoverBg, btn.hover && Settings.hoverAnimation);
    }
};