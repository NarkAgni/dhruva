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


const APP_INDICATOR_PREFIX = 'appindicator-';
const LEGACY_ROLE_RE = /^appindicator-legacy:(.+):\d+$/;
const GENERATED_ID_RE = /[-_ ]?\d+$/;


export function isTemporaryRole(name) {
    return name.startsWith(APP_INDICATOR_PREFIX);
}

function ownerName(source) {
    return source._appInfo ? source._appInfo.get_id() : source.title;
}

export function trayKey(name, source) {
    if (!isTemporaryRole(name)) return name;

    const legacy = name.match(LEGACY_ROLE_RE);
    if (legacy) return `tray:${legacy[1]}`;
    if (!source || !source.id) return name;
    if (!GENERATED_ID_RE.test(source.id)) return `tray:${source.id}`;
    return `tray:${source.id.replace(GENERATED_ID_RE, '')}:${ownerName(source) || ''}`;
}
