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


import { test, assertEqual } from './lib/assert.js';
import { followFavorites } from '../src/core/FavoritesOrder.js';


const follow = (order, before, after) => followFavorites(order, before, after).join();

test('followFavorites: an app pinned elsewhere goes to the end', () => {
    assertEqual(follow(['c', 'folder:1', 'a', 'b'], ['a', 'b', 'c'], ['a', 'b', 'c', 'd']), 'c,folder:1,a,b,d', 'keeps the dock order');
});

test('followFavorites: a removed app leaves the rest alone', () => {
    assertEqual(follow(['c', 'a', 'folder:1', 'b'], ['a', 'b', 'c'], ['a', 'c']), 'c,a,folder:1', 'keeps the dock order');
});

test('followFavorites: a new order moves the apps and keeps the folders in place', () => {
    assertEqual(follow(['a', 'folder:1', 'b', 'c'], ['a', 'b', 'c'], ['c', 'b', 'a']), 'c,folder:1,b,a', 'reordered');
});

test('followFavorites: another set of favorites keeps its own order', () => {
    assertEqual(follow(['files', 'x', 'y'], ['files', 'x', 'y'], ['p', 'files', 'q']), 'p,files,q', 'shared app is not first');
    assertEqual(follow([], ['a', 'b'], ['b', 'c']), 'b,c', 'nothing saved yet');
});
