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
import { focusStyle, FOCUS_KEYS } from '../src/ui/dock/FocusStyle.js';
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
