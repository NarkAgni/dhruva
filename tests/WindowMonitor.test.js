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


import { test, assertEqual, assertDeepEqual } from './lib/assert.js';
import { getWindowMonitorIndex, moveWindowToMonitor } from '../src/core/WindowMonitor.js';


function fakeWindow(workspace, mutterMonitor) {
    const calls = [];
    return {
        calls,
        get_workspace: () => workspace,
        get_monitor: () => mutterMonitor,
        change_workspace: ws => calls.push(['change_workspace', ws]),
        move_to_monitor: index => calls.push(['move_to_monitor', index]),
    };
}

function fakeSpaces(entries) {
    const byWorkspace = new Map();
    const monitors = new Map();
    for (const { workspace, monitorIndex, shown } of entries) {
        const monitor = { index: monitorIndex };
        const space = { workspace, monitor };
        byWorkspace.set(workspace, space);
        if (shown) monitors.set(monitor, space);
    }
    return { monitors, spaceOfWindow: win => byWorkspace.get(win.get_workspace()) };
}

const wsLeft = { name: 'left' };
const wsRight = { name: 'right' };
const spaces = fakeSpaces([
    { workspace: wsLeft, monitorIndex: 0, shown: true },
    { workspace: wsRight, monitorIndex: 1, shown: true },
]);

test('getWindowMonitorIndex: without a tiling manager, trusts mutter', () => {
    assertEqual(getWindowMonitorIndex(fakeWindow(wsLeft, 1), null), 1);
});

test('getWindowMonitorIndex: window parked off-screen uses its space monitor, not mutter', () => {
    assertEqual(getWindowMonitorIndex(fakeWindow(wsLeft, 1), spaces), 0);
    assertEqual(getWindowMonitorIndex(fakeWindow(wsRight, 0), spaces), 1);
});

test('getWindowMonitorIndex: window outside any space falls back to mutter', () => {
    assertEqual(getWindowMonitorIndex(fakeWindow(null, 1), spaces), 1);
});

test('moveWindowToMonitor: with a tiling manager, moves into the space shown on the target monitor', () => {
    const win = fakeWindow(wsLeft, 0);
    moveWindowToMonitor(win, 1, spaces);
    assertDeepEqual(win.calls, [['change_workspace', wsRight]]);
});

test('moveWindowToMonitor: no space shown on the target monitor falls back to mutter', () => {
    const win = fakeWindow(wsLeft, 0);
    moveWindowToMonitor(win, 2, spaces);
    assertDeepEqual(win.calls, [['move_to_monitor', 2]]);
});

test('moveWindowToMonitor: without a tiling manager, uses mutter', () => {
    const win = fakeWindow(wsLeft, 0);
    moveWindowToMonitor(win, 1, null);
    assertDeepEqual(win.calls, [['move_to_monitor', 1]]);
});
