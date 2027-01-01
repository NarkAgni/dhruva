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
import { isTemporaryRole, trayKey } from '../src/core/panel/TrayKey.js';


test('trayKey: the same app keeps its key after a restart', () => {
    const source = { id: 'copyq', title: 'CopyQ' };
    assertEqual(trayKey('appindicator-:1.65@/StatusNotifierItem', source), trayKey('appindicator-:1.99@/StatusNotifierItem', source), 'bus name ignored');
    assertEqual(trayKey('appindicator-legacy:Pidgin:120', null), trayKey('appindicator-legacy:Pidgin:999', null), 'process id ignored');
});

test('trayKey: apps with generated ids stay apart', () => {
    const slack = trayKey('appindicator-:1.5@/a', { id: 'chrome_status_icon_1', title: 'Slack' });
    const discord = trayKey('appindicator-:1.6@/a', { id: 'chrome_status_icon_1', title: 'Discord' });
    assertEqual(slack === discord, false, 'different apps');
    assertEqual(slack, trayKey('appindicator-:1.7@/a', { id: 'chrome_status_icon_2', title: 'Slack' }), 'counter ignored');
});

test('trayKey: other indicators keep their name', () => {
    assertEqual(trayKey('keyboard', null), 'keyboard', 'shell indicator');
    assertEqual(isTemporaryRole('appindicator-:1.65@/StatusNotifierItem'), true, 'role');
    assertEqual(isTemporaryRole('tray:copyq'), false, 'key');
});
