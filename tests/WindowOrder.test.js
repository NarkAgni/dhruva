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
import { compareWindowOrder, focusedDotIndex } from '../src/ui/dock/WindowOrder.js';


const windowWithSequence = id => ({ get_stable_sequence: () => id });

test('focused dot follows its preview across changes in Shell recency order', () => {
    const [first, second, third] = [9, 23, 51].map(windowWithSequence);
    for (const windows of [[second, third, first], [first, second, third], [third, first, second]]) {
        const previews = [...windows].sort(compareWindowOrder);
        assertDeepEqual(previews.map(win => win.get_stable_sequence()), [9, 23, 51]);
        const focus = windows[0];
        assertEqual(focusedDotIndex(windows, focus, 3), previews.indexOf(focus));
        assertEqual(windows[0], focus);
    }
});

test('filtered windows leave no gap before the focused dot', () => {
    const [first, last] = [2, 80].map(windowWithSequence);
    assertEqual(focusedDotIndex([last, first], last, 2), 1);
    assertEqual(focusedDotIndex([last], last, 1), 0);
});

test('overflow and single indicators keep focus in the visible row', () => {
    const windows = [50, 30, 10, 20, 40].map(windowWithSequence);
    assertEqual(focusedDotIndex(windows, windows[0], 3), 2);
    assertEqual(focusedDotIndex(windows, windows[0], 1), 0);
    assertEqual(focusedDotIndex([], null, 1), 0);
});
