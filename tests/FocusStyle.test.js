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


import { test, assertEqual, assertTrue } from './lib/assert.js';
import { dotLayout, dotPadding, focusStyle, FOCUS_KEYS } from '../src/ui/dock/FocusStyle.js';
import { readSchemaKeys } from './lib/fakes.js';


const style = {
    focusColor: '#33cc99', focusOpacity: 35,
    focusOutlineColor: '#ff6600', focusOutlineWidth: 2,
};

test('focus appearance: all reset and refresh keys are in the schema', () => {
    const schema = readSchemaKeys();
    for (const key of FOCUS_KEYS) assertTrue(schema.has(key), key);
});

test('focus appearance: icon and preview share fill and outline colours', () => {
    const icon = focusStyle(style, 6);
    const preview = focusStyle(style, 8, true);
    for (const css of [icon, preview]) {
        assertTrue(css.includes('rgba(51, 204, 153, 0.35)'));
        assertTrue(css.includes('rgba(255, 102, 0, 0.92)'));
    }
    assertTrue(icon.includes('border: 2px'));
    assertTrue(preview.includes('border: 3px'));
});

test('focus appearance: zero width and opacity disable both highlights', () => {
    const clear = { ...style, focusOutlineWidth: 0, focusOpacity: 0 };
    assertEqual(focusStyle(clear, 8), focusStyle(clear, 8, true));
    assertTrue(focusStyle(clear, 8).includes('border: 0px'));
    assertTrue(focusStyle(clear, 8).includes('rgba(51, 204, 153, 0)'));
});

test('dot row clears the tile and fits at compact and large sizes', () => {
    for (const icon of [16, 32, 36, 40, 64, 96]) {
        for (const size of [2, 4, 8, 12]) {
            for (const padding of [4, 6, 10, 18]) {
                const { offset, overhang, outer, inner } = dotLayout(icon, size, padding);
                assertTrue(offset - size - overhang >= 1.5);
                assertTrue(outer - offset >= 2);
                assertTrue(inner > overhang);
                assertTrue(inner + outer >= 2 * padding);
            }
        }
    }
});

test('dot padding follows the active edge without changing normal dock thickness', () => {
    const layout = dotLayout(36, 4, 10);
    assertEqual(layout.inner + layout.outer, 20);
    assertEqual(dotPadding('TOP', 5, layout), '13px 5px 7px');
    assertEqual(dotPadding('BOTTOM', 5, layout), '7px 5px 13px');
    assertEqual(dotPadding('LEFT', 5, layout), '5px 7px 5px 13px');
    assertEqual(dotPadding('RIGHT', 5, layout), '5px 13px 5px 7px');
});
