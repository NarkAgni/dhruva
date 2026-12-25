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


const isFolderKey = key => key.startsWith('folder:');

// Keeps the saved order, drops what is gone and appends what is new.
// With followPinned, folders keep their place and the apps around them take the order of pinnedIds.
export function mergeDockOrder(savedOrder, pinnedIds, folderKeys, followPinned) {
    const known = new Set([...pinnedIds, ...folderKeys]);
    const order = [...new Set([...savedOrder.filter(key => known.has(key)), ...known])];
    if (!followPinned) return order;

    const nextPinned = [...new Set(pinnedIds)];
    return order.map(key => isFolderKey(key) ? key : nextPinned.shift());
}

// The favorites sorted by the dock order. The ones the dock does not list, like apps in folders, stay at the end.
export function sortFavorites(favorites, dockOrder) {
    const listed = dockOrder.filter(key => favorites.includes(key));
    return [...listed, ...favorites.filter(id => !listed.includes(id))];
}
