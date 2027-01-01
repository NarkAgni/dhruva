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


import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';

import { Settings } from './SettingsManager.js';
import { followFavorites } from './FavoritesOrder.js';


const DEFAULT_PINNED_APPS = [
    'org.gnome.Nautilus.desktop',
    'org.gnome.Terminal.desktop',
    'org.gnome.Software.desktop',
    'org.gnome.Calculator.desktop',
    'org.gnome.TextEditor.desktop'
];

function isIOError(error, code) {
    return Boolean(error.matches) && error.matches(Gio.IOErrorEnum, code);
}

export default class AppManager {
    constructor(uuid, settings) {
        this.appSystem = Shell.AppSystem.get_default();
        this.settings = settings;
        this.uuid = uuid;

        this.pinnedApps = [];
        this.dockOrder = [];
        this.independentFolders = [];
        this.nonIndependentFolders = [];
        this._unpinnedOrder = [];
        this._dragPinnedIds = new Set();
        this._isLoaded = false;
        this._cancellable = null;
        this._writes = new Map();
        this._docks = new Set();
        this._stateListeners = new Set();

        this.extConfigDir = GLib.build_filenamev([GLib.get_user_config_dir(), this.uuid]);
        this.dbPath = GLib.build_filenamev([this.extConfigDir, 'dhruva-dock-items.json']);
        this.orderPath = GLib.build_filenamev([this.extConfigDir, 'dhruva-dock-order.json']);

        this.favManager = AppFavorites.getAppFavorites();
        this._knownFavorites = [];
        this.favManager.connectObject('changed', () => this._onFavoritesChanged(), this);

        this._loadState();
        this.settings.connectObject('changed::independent-dock', () => {
            this._loadState();
            this.notifyStateChanged();
        }, this);
    }

    _normalizeFolderIcons() {
        let iconFixed = false;
        this.getFolders().forEach(folder => {
            if (!folder.icon || folder.icon === 'folder-symbolic') {
                folder.icon = 'folder';
                iconFixed = true;
            }
        });
        if (iconFixed) this.saveFolders(this.getFolders());
    }

    _loadState() {
        if (this._cancellable) this._cancellable.cancel();
        this._cancellable = new Gio.Cancellable();
        this._isLoaded = false;
        this.dockOrder = [];
        this._unpinnedOrder = [];
        this._dragPinnedIds = new Set();
        this._knownFavorites = global.settings.get_strv('favorite-apps');

        if (this.isIndependent()) {
            this.loadDockState();
        } else {
            this.loadNonIndependentFolders();
            this._normalizeFolderIcons();
            this._syncFolderAppsToPinned();
            this._loadDockOrderFile();
        }
    }

    _onFavoritesChanged() {
        const previous = this._knownFavorites;
        this._knownFavorites = global.settings.get_strv('favorite-apps');
        if (this.isIndependent() || !this._isLoaded) return;

        const folderApps = this.getFolderAppIds();
        const isStandalone = id => !folderApps.has(id);
        this.dockOrder = followFavorites(this.dockOrder, previous.filter(isStandalone), this._knownFavorites.filter(isStandalone));
        this._saveOrder();
        this.notifyStateChanged();
    }

    attachDock(dockUI) {
        this._docks.add(dockUI);
    }

    detachDock(dockUI) {
        this._docks.delete(dockUI);
    }

    queueRender(mode, force = false) {
        this._docks.forEach(dock => dock.queueRender(mode, force));
    }

    addStateListener(callback) {
        this._stateListeners.add(callback);
    }

    removeStateListener(callback) {
        this._stateListeners.delete(callback);
    }

    notifyStateChanged() {
        this._stateListeners.forEach(callback => callback());
        this.queueRender('incremental');
    }

    isIndependent() {
        return this.settings.get_boolean('independent-dock');
    }

    getFolderAppIds() {
        const set = new Set();
        this.getFolders().forEach(folder => {
            if (!Array.isArray(folder.apps)) return;
            folder.apps.forEach(appId => {
                if (appId) set.add(appId);
            });
        });
        return set;
    }

    isAppInFolder(appId) {
        if (!appId) return false;
        const id = appId.get_id ? appId.get_id() : appId;
        return this.getFolderAppIds().has(id);
    }

    _syncFolderAppsToPinned() {
        const folderApps = [...this.getFolderAppIds()];

        if (this.isIndependent()) {
            const standalone = this.pinnedApps.filter(id => !folderApps.includes(id));
            this.pinnedApps = [...standalone, ...folderApps];
            return;
        }

        const shellSettings = new Gio.Settings({ schema_id: 'org.gnome.shell' });
        const currentFavs = shellSettings.get_strv('favorite-apps');
        const nextFavs = [...currentFavs.filter(id => !folderApps.includes(id)), ...folderApps];

        const isSame = currentFavs.length === nextFavs.length &&
            currentFavs.every((id, index) => id === nextFavs[index]);

        if (!isSame) shellSettings.set_strv('favorite-apps', nextFavs);
    }

    getPinnedIds() {
        return this.isIndependent() ? [...this.pinnedApps] : global.settings.get_strv('favorite-apps');
    }

    getCurrentPinnedList() {
        const ids = this.getPinnedIds();

        this.getFolderAppIds().forEach(id => {
            if (!ids.includes(id)) ids.push(id);
        });
        return ids;
    }

    loadNonIndependentFolders() {
        this.nonIndependentFolders = Settings.appFolders;
    }

    _loadDockOrderFile() {
        if (!this._cancellable) return;
        const file = Gio.File.new_for_path(this.orderPath);

        file.load_contents_async(this._cancellable, (obj, res) => {
            try {
                const [success, contents] = obj.load_contents_finish(res);
                if (success && contents) {
                    const parsed = JSON.parse(new TextDecoder('utf-8').decode(contents));
                    if (Array.isArray(parsed)) this.dockOrder = parsed;
                }
            } catch (e) {
                if (isIOError(e, Gio.IOErrorEnum.CANCELLED)) return;
                if (!isIOError(e, Gio.IOErrorEnum.NOT_FOUND)) {
                    console.error(`[Dhruva] Failed to read dock order JSON: ${e.message}`);
                }
            }
            this._isLoaded = true;
            this.notifyStateChanged();
        });
    }

    _writeJson(path, data) {
        if (!this._isLoaded) return;
        const text = JSON.stringify(data, null, 2);
        const isWriting = this._writes.has(path);
        this._writes.set(path, isWriting ? text : null);
        if (!isWriting) this._startWrite(path, text);
    }

    _startWrite(path, text) {
        GLib.mkdir_with_parents(this.extConfigDir, 0o755);

        Gio.File.new_for_path(path).replace_contents_bytes_async(
            new GLib.Bytes(new TextEncoder().encode(text)),
            null,
            false,
            Gio.FileCreateFlags.REPLACE_DESTINATION,
            null,
            (obj, res) => {
                try {
                    obj.replace_contents_finish(res);
                } catch (e) {
                    console.error(`[Dhruva] Failed to write ${path}: ${e.message}`);
                }

                const next = this._writes.get(path);
                if (next === null) {
                    this._writes.delete(path);
                } else {
                    this._writes.set(path, null);
                    this._startWrite(path, next);
                }
            }
        );
    }

    _saveOrder() {
        if (this.isIndependent()) this.saveDockState();
        else this._writeJson(this.orderPath, this.dockOrder);
    }

    loadDockState() {
        if (!this._cancellable) return;
        const file = Gio.File.new_for_path(this.dbPath);

        file.load_contents_async(this._cancellable, (obj, res) => {
            let loaded = false;
            try {
                const [success, contents] = obj.load_contents_finish(res);
                if (success && contents) {
                    const parsed = JSON.parse(new TextDecoder('utf-8').decode(contents));

                    if (Array.isArray(parsed)) {
                        this.pinnedApps = parsed.filter(id => !id.startsWith('folder:'));
                        this.dockOrder = [...parsed];
                        this.independentFolders = [];
                    } else if (parsed && (Array.isArray(parsed.apps) || Array.isArray(parsed.order))) {
                        this.pinnedApps = Array.isArray(parsed.apps) ? parsed.apps : [];
                        this.dockOrder = Array.isArray(parsed.order) ? parsed.order : [];
                        this.independentFolders = Array.isArray(parsed.folders) ? parsed.folders : [];
                    }

                    this._isLoaded = true;
                    this._normalizeFolderIcons();
                    this._syncFolderAppsToPinned();
                    loaded = true;
                }
            } catch (e) {
                if (isIOError(e, Gio.IOErrorEnum.CANCELLED)) return;
                if (!isIOError(e, Gio.IOErrorEnum.NOT_FOUND)) {
                    console.error(`[Dhruva] Failed to read dock state JSON: ${e.message}`);
                }
            }

            if (!loaded) {
                this._isLoaded = true;
                this.pinnedApps = [...DEFAULT_PINNED_APPS];
                this.dockOrder = [...this.pinnedApps];
                this.independentFolders = [];
                this.saveDockState();
            }

            this.notifyStateChanged();
        });
    }

    saveDockState() {
        if (!this.isIndependent()) return;

        this._writeJson(this.dbPath, {
            apps: this.pinnedApps,
            order: this.dockOrder,
            folders: this.independentFolders
        });
    }

    savePinnedApps(newArray = null) {
        if (!Array.isArray(newArray)) return;

        const merged = [...newArray];
        this.getFolderAppIds().forEach(id => {
            if (!merged.includes(id)) merged.push(id);
        });
        this.pinnedApps = merged;
        this.saveDockState();
    }

    getDockOrder() {
        const folderApps = this.getFolderAppIds();
        const currentPinned = this.getCurrentPinnedList().filter(id => !folderApps.has(id));
        const currentFolderKeys = this.getFolders().map(f => `folder:${f.id}`);
        const finalOrder = [];
        this.dockOrder.forEach(key => {
            if (finalOrder.includes(key)) return;
            if (key.startsWith('folder:') ? currentFolderKeys.includes(key) : currentPinned.includes(key)) {
                finalOrder.push(key);
            }
        });

        [...currentPinned, ...currentFolderKeys].forEach(key => {
            if (!finalOrder.includes(key)) finalOrder.push(key);
        });

        return finalOrder;
    }

    saveDockOrder(newOrderArray = null) {
        if (!Array.isArray(newOrderArray)) return;

        const folderApps = this.getFolderAppIds();
        const currentFolderKeys = new Set(this.getFolders().map(f => `folder:${f.id}`));
        const prevOrder = [...this.dockOrder];

        const incomingHasFolders = newOrderArray.some(k => k.startsWith('folder:'));
        const nextOrder = newOrderArray.filter(k => k.startsWith('folder:') || !folderApps.has(k));

        if (!incomingHasFolders && currentFolderKeys.size > 0) {
            prevOrder.forEach((key, idx) => {
                if (key.startsWith('folder:') && currentFolderKeys.has(key) && !nextOrder.includes(key)) {
                    nextOrder.splice(Math.min(idx, nextOrder.length), 0, key);
                }
            });
        }

        this.dockOrder = nextOrder;
        this._saveOrder();
    }

    getFolders() {
        return this.isIndependent() ? this.independentFolders : this.nonIndependentFolders;
    }

    saveFolders(foldersList) {
        if (!Array.isArray(foldersList)) return;

        foldersList.forEach(f => {
            const key = `folder:${f.id}`;
            if (!this.dockOrder.includes(key)) this.dockOrder.push(key);
        });

        if (this.isIndependent()) {
            this.independentFolders = foldersList;
            this._syncFolderAppsToPinned();
            this.saveDockState();
            return;
        }

        this.nonIndependentFolders = foldersList;
        this.settings.set_string('app-folders', JSON.stringify(foldersList));
        this._syncFolderAppsToPinned();
        this._writeJson(this.orderPath, this.dockOrder);
    }

    hasApp(app) {
        if (!app) return false;
        const id = app.get_id ? app.get_id() : app;
        if (this.isAppInFolder(id)) return true;
        if (this.isIndependent()) return this.pinnedApps.includes(id);
        return this.favManager.isFavorite(id);
    }

    addApp(app) {
        if (!app) return false;
        const id = app.get_id ? app.get_id() : app;
        const inFolder = this.isAppInFolder(id);

        if (this.isIndependent()) {
            if (!this.pinnedApps.includes(id)) this.pinnedApps.push(id);
            if (!inFolder && !this.dockOrder.includes(id)) this.dockOrder.push(id);
            this._syncFolderAppsToPinned();
            this.saveDockState();
        } else {
            if (!this.favManager.isFavorite(id)) this.favManager.addFavorite(id);
            this._syncFolderAppsToPinned();
            if (!inFolder && !this.dockOrder.includes(id)) {
                this.dockOrder.push(id);
                this._writeJson(this.orderPath, this.dockOrder);
            }
        }

        this.queueRender('incremental');
        return true;
    }

    removeApp(app) {
        if (!app) return false;
        const id = app.get_id ? app.get_id() : app;

        this.dockOrder = this.dockOrder.filter(itemId => itemId !== id);
        this._dragPinnedIds.delete(id);

        if (this.isIndependent()) {
            if (!this.pinnedApps.includes(id)) return false;
            this.pinnedApps = this.pinnedApps.filter(pinnedId => pinnedId !== id);
            this.saveDockState();
            this.queueRender('incremental');
            return true;
        }

        if (this.favManager.isFavorite(id)) this.favManager.removeFavorite(id);

        const shellSettings = new Gio.Settings({ schema_id: 'org.gnome.shell' });
        const currentFavs = shellSettings.get_strv('favorite-apps');
        if (currentFavs.includes(id)) {
            shellSettings.set_strv('favorite-apps', currentFavs.filter(favId => favId !== id));
        }

        this._writeJson(this.orderPath, this.dockOrder);
        this.queueRender('incremental');
        return true;
    }

    pinByDrag(app) {
        this._dragPinnedIds.add(app.get_id());
        this.addApp(app);
    }

    isPinnedByDrag(app) {
        return this._dragPinnedIds.has(app.get_id());
    }

    moveToRunningArea(app, runningOrder) {
        if (this.hasApp(app)) this.removeApp(app);
        this._unpinnedOrder = runningOrder;
    }

    _collectUnpinned(activeRunningAppMap, excluded, folderApps, displayApps) {
        this._unpinnedOrder = this._unpinnedOrder.filter(id =>
            !excluded.has(id) && !folderApps.has(id) && activeRunningAppMap.has(id)
        );

        activeRunningAppMap.forEach((_app, id) => {
            if (!excluded.has(id) && !folderApps.has(id) && !this._unpinnedOrder.includes(id)) {
                this._unpinnedOrder.push(id);
            }
        });

        this._unpinnedOrder.forEach(id => displayApps.push(activeRunningAppMap.get(id)));
    }

    getDisplayApps() {
        const folderApps = this.getFolderAppIds();
        const activeRunningAppMap = new Map();

        this.appSystem.get_running().forEach(app => {
            if (app.get_windows().some(w => !w.is_skip_taskbar())) {
                activeRunningAppMap.set(app.get_id(), app);
            }
        });

        this._dragPinnedIds.forEach(id => {
            if (!activeRunningAppMap.has(id)) this._dragPinnedIds.delete(id);
        });

        let displayApps;
        let pinnedIds;

        if (this.isIndependent()) {
            const standalonePinned = this.pinnedApps.filter(id => !folderApps.has(id));
            pinnedIds = new Set(standalonePinned);
            displayApps = standalonePinned
                .map(id => this.appSystem.lookup_app(id))
                .filter(app => app !== null);
        } else {
            displayApps = this.favManager.getFavorites().filter(app => !folderApps.has(app.get_id()));
            pinnedIds = new Set(displayApps.map(app => app.get_id()));
        }

        if (Settings.showUnpinnedApps) {
            this._collectUnpinned(activeRunningAppMap, pinnedIds, folderApps, displayApps);
        }
        return displayApps;
    }

    destroy() {
        if (this._cancellable) {
            this._cancellable.cancel();
            this._cancellable = null;
        }
        this.settings.disconnectObject(this);
        this.favManager.disconnectObject(this);
        this._docks.clear();
        this._stateListeners.clear();
        this.pinnedApps = [];
        this.dockOrder = [];
        this._unpinnedOrder = [];
        this._dragPinnedIds = new Set();
        this.independentFolders = [];
        this.nonIndependentFolders = [];
        this.appSystem = null;
        this.favManager = null;
    }
}