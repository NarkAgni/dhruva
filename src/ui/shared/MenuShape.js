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

import { Settings } from '../../core/SettingsManager.js';


const POINTER_FLARE = 0.5;

function tracePointer(ctx, toPoint, halfWidth, flares, direction) {
    const point = (along, across) => toPoint(along * halfWidth * direction, across);
    const curve = (...points) => ctx.curveTo(...points.flatMap(([along, across]) => point(along, across)));
    const [startFlare, endFlare] = flares.map(room => Math.max(0, Math.min(POINTER_FLARE, room / halfWidth)));

    ctx.lineTo(...point(1 + startFlare, 0));
    curve([1, 0], [0.72, 0.08], [0.55, 0.38]);
    ctx.lineTo(...point(0.29, 0.78));
    curve([0.13, 1.02], [-0.13, 1.02], [-0.29, 0.78]);
    ctx.lineTo(...point(-0.55, 0.38));
    curve([-0.72, 0.08], [-1, 0], [-1 - endFlare, 0]);
}

export function traceMenuPath(ctx, width, height, bodyRadius, tipHeight, tipWidth, dockPos, arrowX, arrowY) {
    const [radius, arrowHeight, arrowWidth] = [bodyRadius, tipHeight, tipWidth].map(size => size * Settings.uiScale);
    const isVertical = dockPos === 'LEFT' || dockPos === 'RIGHT';
    const halfWidth = arrowWidth / 2;
    const length = isVertical ? height : width;
    const sideRadius = Math.min(radius, Math.max(0, length / 2 - halfWidth));
    const center = Math.max(sideRadius + halfWidth, Math.min(isVertical ? arrowY : arrowX, length - sideRadius - halfWidth));
    const roomBefore = center - sideRadius - halfWidth;
    const roomAfter = length - sideRadius - halfWidth - center;
    const cornerRadius = (...sides) => (sides.includes(dockPos) ? sideRadius : radius);

    const left = dockPos === 'LEFT' ? arrowHeight : 0;
    const right = dockPos === 'RIGHT' ? width - arrowHeight : width;
    const top = dockPos === 'TOP' ? arrowHeight : 0;
    const bottom = dockPos === 'BOTTOM' ? height - arrowHeight : height;

    const topLeft = cornerRadius('TOP', 'LEFT');
    const topRight = cornerRadius('TOP', 'RIGHT');
    const bottomRight = cornerRadius('BOTTOM', 'RIGHT');
    const bottomLeft = cornerRadius('BOTTOM', 'LEFT');

    ctx.newPath();
    ctx.arc(left + topLeft, top + topLeft, topLeft, Math.PI, 3 * Math.PI / 2);
    if (dockPos === 'TOP')
        tracePointer(ctx, (along, across) => [center + along, top - across * arrowHeight], halfWidth, [roomBefore, roomAfter], -1);
    ctx.arc(right - topRight, top + topRight, topRight, -Math.PI / 2, 0);
    if (dockPos === 'RIGHT')
        tracePointer(ctx, (along, across) => [right + across * arrowHeight, center + along], halfWidth, [roomBefore, roomAfter], -1);
    ctx.arc(right - bottomRight, bottom - bottomRight, bottomRight, 0, Math.PI / 2);
    if (dockPos === 'BOTTOM')
        tracePointer(ctx, (along, across) => [center + along, bottom + across * arrowHeight], halfWidth, [roomAfter, roomBefore], 1);
    ctx.arc(left + bottomLeft, bottom - bottomLeft, bottomLeft, Math.PI / 2, Math.PI);
    if (dockPos === 'LEFT')
        tracePointer(ctx, (along, across) => [left - across * arrowHeight, center + along], halfWidth, [roomAfter, roomBefore], 1);
    ctx.closePath();
}

const FALLBACK_RGBA = [24, 24, 31, 0.96];

function parseCssColor(color) {
    const value = String(color || '').trim();

    if (value.startsWith('#')) {
        let hex = value.slice(1);
        if (hex.length === 3) hex = hex.split('').map(ch => ch + ch).join('');
        if (!/^[0-9a-fA-F]{6}$/.test(hex)) return FALLBACK_RGBA;
        return [
            parseInt(hex.slice(0, 2), 16),
            parseInt(hex.slice(2, 4), 16),
            parseInt(hex.slice(4, 6), 16),
            1,
        ];
    }

    const parts = value.match(/[\d.]+/g);
    if (!parts || parts.length < 3) return FALLBACK_RGBA;
    return [Number(parts[0]), Number(parts[1]), Number(parts[2]), parts.length > 3 ? Number(parts[3]) : 1];
}

export function paintMenuBubble(area, cairo, dockPos, colors, shape) {
    const cr = area.get_context();
    const [fullW, fullH] = area.get_surface_size();
    const strokeWidth = colors.strokeWidth * Settings.uiScale;
    const half = strokeWidth / 2;
    const arrowCenter = shape.arrowCenter - half;

    cr.save();
    cr.setOperator(cairo.Operator.CLEAR);
    cr.paint();
    cr.restore();

    cr.translate(half, half);
    traceMenuPath(
        cr,
        fullW - strokeWidth,
        fullH - strokeWidth,
        shape.radius,
        shape.arrowHeight,
        shape.arrowWidth,
        dockPos,
        arrowCenter,
        arrowCenter
    );

    const [fr, fg, fb, fa] = parseCssColor(colors.fill);
    cr.setSourceRGBA(fr / 255, fg / 255, fb / 255, fa);
    cr.fillPreserve();

    const [sr, sg, sb, sa] = parseCssColor(colors.stroke);
    cr.setSourceRGBA(sr / 255, sg / 255, sb / 255, sa);
    cr.setLineWidth(strokeWidth);
    cr.setLineJoin(cairo.LineJoin.ROUND);
    cr.stroke();

    cr.$dispose();
}