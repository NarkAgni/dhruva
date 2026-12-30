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


// Shell returns recently focused windows first. A window must keep the same
// position in the preview row and the indicator row when focus changes.
export function compareWindowOrder(a, b) {
    return a.get_stable_sequence() - b.get_stable_sequence();
}

export function focusedDotIndex(windows, focus, capacity) {
    // Some indicators represent a group of apps instead of individual windows.
    if (!windows.includes(focus)) return 0;

    // Count earlier windows without sorting the app's shared list. The last
    // visible dot represents any windows that don't fit in the row.
    let index = 0;
    for (const win of windows) {
        if (compareWindowOrder(win, focus) < 0) index++;
    }
    return Math.min(index, capacity - 1);
}
