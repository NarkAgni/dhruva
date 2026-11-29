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


// Scrolling tilers (PaperWM) park off-screen windows across the monitor edge, so
// mutter's geometry-based get_monitor() can report the neighbouring screen.
// When tiling spaces are available, a window belongs to its space's monitor.

export function getWindowMonitorIndex(win, tilingSpaces) {
    const monitor = tilingSpaces?.spaceOfWindow(win)?.monitor;
    return monitor ? monitor.index : win.get_monitor();
}

export function moveWindowToMonitor(win, monitorIndex, tilingSpaces) {
    if (tilingSpaces) {
        for (const [monitor, space] of tilingSpaces.monitors) {
            if (monitor.index === monitorIndex) {
                win.change_workspace(space.workspace);
                return;
            }
        }
    }
    win.move_to_monitor(monitorIndex);
}
