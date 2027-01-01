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


export const TRAY_COLUMNS = 5;
export const TRAY_CELL = 52;
export const TRAY_GAP = 6;

const MIN_WIDE_SPAN = 2;
const SHRINK_SLACK = 0.4;


function packRows(spans) {
    const rows = [];
    let used = TRAY_COLUMNS;
    spans.forEach((span, index) => {
        if (used + span > TRAY_COLUMNS) {
            rows.push([]);
            used = 0;
        }
        rows[rows.length - 1].push({ index, span, column: used });
        used += span;
    });
    return rows;
}

export function wideSpan(width, pitch, gap, current) {
    const cells = (width + gap) / pitch;
    const needed = Math.max(MIN_WIDE_SPAN, Math.min(TRAY_COLUMNS, Math.ceil(cells)));
    return needed < current && cells > current - 1 - SHRINK_SLACK ? current : needed;
}

export function layoutShelf(spans, { cell, gap, isStretched }) {
    const pitch = cell + gap;
    const rows = packRows(spans);
    const slots = [];
    const emptyCells = [];

    rows.forEach((row, rowIndex) => {
        const free = TRAY_COLUMNS - row.reduce((sum, { span }) => sum + span, 0);
        const wideCount = row.filter(({ span }) => span > 1).length;
        const extra = isStretched && wideCount > 0 ? free * pitch / wideCount : 0;
        let shift = 0;
        for (const { index, span, column } of row) {
            const grown = span > 1 ? extra : 0;
            slots[index] = {
                x: Math.round(column * pitch + shift),
                y: rowIndex * pitch,
                width: Math.round(span * pitch - gap + grown),
            };
            shift += grown;
        }
        for (let column = TRAY_COLUMNS - free; column < TRAY_COLUMNS; column++) emptyCells.push({ row: rowIndex, column });
    });
    if (rows.length === 0) {
        for (let column = 0; column < TRAY_COLUMNS; column++) emptyCells.push({ row: 0, column });
    }

    return { slots, emptyCells, height: Math.max(1, rows.length) * pitch - gap };
}

export function insertionIndex(slots, x, y, cell, gap) {
    const index = slots.findIndex(slot => y < slot.y || (y < slot.y + cell + gap / 2 && x < slot.x + slot.width / 2));
    return index === -1 ? slots.length : index;
}
