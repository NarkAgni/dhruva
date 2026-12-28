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


export const SlotKind = {
    PINNED: 'pinned',
    RUNNING: 'running',
    SEPARATOR: 'separator',
};

export function isRunningAreaDrop(kinds, movedIndex, isPinned, isPinnedByDrag) {
    const separatorIndex = kinds.indexOf(SlotKind.SEPARATOR);
    const hasOtherRunning = kinds.some((kind, i) => i !== movedIndex && kind === SlotKind.RUNNING);
    if (separatorIndex !== -1 && hasOtherRunning) return movedIndex > separatorIndex;

    const isIcon = kind => kind !== SlotKind.SEPARATOR;
    const previous = kinds.slice(0, movedIndex).filter(isIcon).pop();
    const next = kinds.slice(movedIndex + 1).find(isIcon);

    if (previous === SlotKind.RUNNING) return true;
    if (next === SlotKind.PINNED) return false;
    return !isPinned || isPinnedByDrag;
}
