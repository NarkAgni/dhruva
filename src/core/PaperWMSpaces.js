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


import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { ExtensionState } from 'resource:///org/gnome/shell/misc/extensionUtils.js';


const PAPERWM_UUID = 'paperwm@paperwm.github.com';
const ACTIVE = ExtensionState.ACTIVE ?? ExtensionState.ENABLED;

export function getPaperWMSpaces() {
    const extension = Main.extensionManager.lookup(PAPERWM_UUID);
    if (extension?.state !== ACTIVE) return null;
    const tiling = extension.stateObj?.modules?.find(m => typeof m.spaces?.spaceOfWindow === 'function');
    return tiling?.spaces ?? null;
}
