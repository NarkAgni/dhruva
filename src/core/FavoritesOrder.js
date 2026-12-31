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


export function followFavorites(order, before, after) {
    const isFolder = key => key.startsWith('folder:');
    const stays = id => before.includes(id) && after.includes(id);
    const oldRun = before.filter(stays);
    const newRun = after.filter(stays);
    const isReordered = oldRun.some((id, index) => id !== newRun[index]);

    let result = [...new Set([...order, ...before])].filter(key => isFolder(key) || stays(key));
    if (isReordered) result = result.map(key => isFolder(key) ? key : newRun.shift());

    after.forEach((id, index) => {
        if (before.includes(id)) return;
        const isTrailing = !after.slice(index + 1).some(stays);
        const position = isTrailing ? result.length : result.indexOf(after[index - 1]) + 1;
        result.splice(position, 0, id);
    });
    return result;
}
