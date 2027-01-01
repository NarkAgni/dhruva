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


import { hexToRgba } from '../../core/Color.js';


export const HOVER_BG_SCALE = 1.12;

// Measure from the button edge, not the dock edge. Leave the same gap
// beside the tile regardless of the user's dock thickness setting.
export function dotLayout(buttonSize, dotSize, padding) {
    const overhang = buttonSize * (HOVER_BG_SCALE - 1) / 2;
    const gap = 2;
    const offset = Math.round(overhang) + gap + dotSize;
    // Borrow space from the opposite side before increasing the dock size.
    const outer = Math.max(offset + 2, padding + Math.round((gap + dotSize) / 2));
    const inner = Math.max(Math.ceil(overhang) + 1, 2 * padding - outer);
    return { overhang, offset, inner, outer };
}

export function dockDotLayout(settings, padding) {
    const scale = settings.uiScale;
    const layout = dotLayout(settings.iconSize / scale, settings.indicatorSize / scale, padding);
    return { ...layout, offset: layout.offset * scale, overhang: layout.overhang * scale };
}

export function dotPadding(position, side, { inner, outer }) {
    switch (position) {
        case 'TOP': return `${outer}px ${side}px ${inner}px`;
        case 'LEFT': return `${side}px ${inner}px ${side}px ${outer}px`;
        case 'RIGHT': return `${side}px ${outer}px ${side}px ${inner}px`;
        default: return `${inner}px ${side}px ${outer}px`;
    }
}

export const FOCUS_KEYS = [
    'highlight-running-apps', 'focus-preview-enabled', 'focus-color', 'focus-opacity',
    'focus-outline-color', 'focus-outline-width', 'inactive-app-opacity', 'focused-dot-stretch',
];

// Preview cards have more room for a stronger outline. Zero disables both.
export function focusStyle(settings, radius, preview = false) {
    const fill = hexToRgba(settings.focusColor, settings.focusOpacity / 100);
    const outline = hexToRgba(settings.focusOutlineColor, 0.92);
    const width = settings.focusOutlineWidth;
    const border = preview && width > 0 ? width + 1 : width;
    return `background-color: ${fill}; border: ${border}px solid ${outline}; border-radius: ${radius}px;`;
}
