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
import { SlotKind, isRunningAreaDrop } from '../src/core/DropZone.js';


const { PINNED: P, RUNNING: R, SEPARATOR: S } = SlotKind;

test('isRunningAreaDrop: between pinned icons pins the app', () => {
    assertEqual(isRunningAreaDrop([P, R, P], 1, false, false), false, 'between pins');
    assertEqual(isRunningAreaDrop([R, P, P], 0, false, false), false, 'before the first pin');
});

test('isRunningAreaDrop: after another running app is the running area', () => {
    assertEqual(isRunningAreaDrop([P, P, R, P], 3, true, false), true, 'pinned app moved past a running app');
    assertEqual(isRunningAreaDrop([P, P, R, R], 3, false, false), true, 'running app stays unpinned');
});

test('isRunningAreaDrop: at the boundary the app keeps its state', () => {
    assertEqual(isRunningAreaDrop([P, P, P], 2, true, false), false, 'pinned app reordered to the end');
    assertEqual(isRunningAreaDrop([P, P, P, R], 2, true, false), false, 'pinned app next to a running app');
    assertEqual(isRunningAreaDrop([P, P, R], 2, false, false), true, 'running app dropped in place');
});

test('isRunningAreaDrop: an app pinned by dragging can go back at the boundary', () => {
    assertEqual(isRunningAreaDrop([P, P, P], 2, true, true), true, 'end of the pins');
    assertEqual(isRunningAreaDrop([P, P, P], 1, true, true), false, 'still between pins');
});

test('isRunningAreaDrop: the separator decides when other apps are running', () => {
    assertEqual(isRunningAreaDrop([P, R, S, R], 1, false, false), false, 'before the separator');
    assertEqual(isRunningAreaDrop([P, S, P, R], 2, true, false), true, 'after the separator');
});

test('isRunningAreaDrop: a separator without other running apps is ignored', () => {
    assertEqual(isRunningAreaDrop([P, P, S, R], 3, false, false), true, 'dropped in place');
    assertEqual(isRunningAreaDrop([P, P, R, S], 2, false, false), true, 'dragged over the pins and back');
    assertEqual(isRunningAreaDrop([P, R, P, S], 1, false, false), false, 'between pins');
});
