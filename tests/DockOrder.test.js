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


import { test, assertDeepEqual } from './lib/assert.js';
import { mergeDockOrder, sortFavorites } from '../src/core/DockOrder.js';


test('mergeDockOrder: keeps the saved order, drops missing keys and appends new ones', () => {
    assertDeepEqual(mergeDockOrder(['c', 'gone', 'a'], ['a', 'b', 'c'], [], false), ['c', 'a', 'b']);
    assertDeepEqual(mergeDockOrder(['a', 'a'], ['a'], ['folder:x'], false), ['a', 'folder:x']);
});

test('mergeDockOrder: following the favorites, an app shared by two sets does not move to the front', () => {
    const home = ['chrome', 'files'];
    const work = ['code', 'filezilla', 'slack', 'files'];
    let order = mergeDockOrder([], home, [], true);
    for (const pinned of [work, home, work, home]) {
        order = mergeDockOrder(order, pinned, [], true);
        assertDeepEqual(order, pinned);
    }
});

test('mergeDockOrder: following the favorites, folders keep their place', () => {
    assertDeepEqual(mergeDockOrder(['a', 'folder:x', 'b', 'c'], ['c', 'a', 'b'], ['folder:x'], true), ['c', 'folder:x', 'a', 'b']);
    assertDeepEqual(mergeDockOrder(['folder:x', 'a'], ['b', 'a'], ['folder:x', 'folder:y'], true), ['folder:x', 'b', 'a', 'folder:y']);
});

test('sortFavorites: follows the dock and keeps apps the dock does not list', () => {
    assertDeepEqual(sortFavorites(['a', 'in-folder', 'b', 'c'], ['c', 'folder:x', 'a', 'b']), ['c', 'a', 'b', 'in-folder']);
    assertDeepEqual(sortFavorites(['a', 'b'], ['b', 'not-pinned', 'a']), ['b', 'a']);
});
