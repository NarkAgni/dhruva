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


import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

import PeekManager from '../../core/PeekManager.js';
import { Settings } from '../../core/SettingsManager.js';
import { StageFrameWatcher } from '../../core/FrameTicker.js';
import { TimeoutTracker } from '../../core/TimeoutTracker.js';
import { filterTaskbarWindows } from '../../core/WorkspaceFilter.js';
import { attachTrashActions } from './TrashActionsHandler.js';
import { getAlternateLaunchGpu } from '../../core/GpuLaunch.js';
import { applyMenuThemeStyle } from '../shared/MenuThemeStyle.js';
import { ActionBar, iconForAppAction, setTileOpen, shortActionName } from '../shared/ActionBar.js';
import { setBoxVertical, isActorAlive, connectEscape } from '../../core/Utils.js';
import { addThumbnailStrip } from './WindowThumbnailBuilder.js';
import { resetMagnification } from '../magnifier/MagnifierReset.js';
import { setMagnifierPauseState } from '../magnifier/MagnifierState.js';
import { deleteCustomFolderIcon } from '../folder-menu/FolderIconFiles.js';
import { createMenuItem, addSeparator } from './ContextMenuItems.js';


const ARROW_HEIGHT = 12;
const ARROW_WIDTH = 24;

const DOCK_ICON_GAP = 22;
const FOLDER_ICON_GAP = -8;
const POPUP_ICON_GAP = 6;

function folderDisplayName(name) {
    if (name === 'New Folder') return _('New Folder');
    if (name === 'Stack') return _('Stack');
    return name;
}

export default class AppContextMenu {
    constructor(dockUI, app, buttonActor, isCtrlPressed = false, openPrefsCallback = null, disablePeek = false, pickerWindows = null) {
        this.dockUI = dockUI;
        this.appManager = dockUI.appManager;
        this.app = app;
        this.buttonActor = buttonActor;
        this._pickerWindows = pickerWindows;

        if (this.buttonActor && isActorAlive(this.buttonActor)) {
            this.buttonActor.connectObject('destroy', () => { this.buttonActor = null; }, this);
        }

        this.isCtrlPressed = isCtrlPressed;
        this.openPrefsCallback = openPrefsCallback;
        this.timers = new TimeoutTracker();

        this._isHiding = false;
        this._previousFocus = global.stage.get_key_focus();

        this.actor = new St.Widget({
            style_class: 'context-menu-overlay',
            reactive: true,
            x_expand: true,
            y_expand: true
        });
        global.stage.set_key_focus(null);

        this.actor.connectObject(
            'button-release-event', (_a, event) => {
                if (event.get_button() === Clutter.BUTTON_PRIMARY) this.hide();
                return Clutter.EVENT_STOP;
            },
            'button-press-event', (_a, event) => {
                if (!this._isOnOverlay(event)) return Clutter.EVENT_PROPAGATE;
                if (event.get_button() === Clutter.BUTTON_SECONDARY) this._forwardSecondaryPress(event);
                return Clutter.EVENT_STOP;
            },
            'touch-event', (_a, event) => {
                if (!this._isOnOverlay(event)) return Clutter.EVENT_PROPAGATE;
                if (event.type() === Clutter.EventType.TOUCH_END) this.hide();
                return Clutter.EVENT_STOP;
            },
            'destroy', () => this._cleanup(),
            this
        );
        connectEscape(this.actor, () => this.hide(), this);

        Main.sessionMode.connectObject('updated', () => {
            this.hide();
        }, this);

        if (!disablePeek) this.peekManager = new PeekManager(this.dockUI, this.actor);

        this.menuContainer = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            reactive: true,
            style: 'background-color: transparent;'
        });

        this.bgDrawingArea = new St.DrawingArea({
            x_expand: true,
            y_expand: true,
            style: 'background-color: transparent;'
        });
        this.menuContainer.add_child(this.bgDrawingArea);

        this.panel = new St.BoxLayout({
            reactive: true,
            style_class: 'context-menu-panel',
            style: 'background-color: transparent; border: none; box-shadow: none;'
        });
        setBoxVertical(this.panel, true);

        this.panel.connectObject(
            'button-release-event', () => Clutter.EVENT_STOP,
            'touch-event', () => Clutter.EVENT_STOP,
            this
        );

        this.menuContainer.add_child(this.panel);
        this._buildMenu();
        applyMenuThemeStyle(this, this.panel);
        this.actor.add_child(this.menuContainer);
    }

    _cleanup() {
        if (this._showDelayId) {
            this.timers.remove(this._showDelayId);
            this._showDelayId = null;
        }
        if (this._posTracker) {
            this._posTracker.destroy();
            this._posTracker = null;
        }
        this.timers.destroy();

        Main.sessionMode.disconnectObject(this);
        global.disconnectObject(this);
        if (this.app && !this.app.is_module) this.app.disconnectObject(this);

        if (this.peekManager) {
            this.peekManager.destroy();
            this.peekManager = null;
        }

        if (this._blurPanel) {
            this._blurPanel.destroy();
            this._blurPanel = null;
        }

        if (this.dockUI && isActorAlive(this.dockUI.actor)) {
            this.dockUI.actor.disconnectObject(this);
        }
        if (this.bgDrawingArea) this.bgDrawingArea.disconnectObject(this);
        if (this.actor) this.actor.disconnectObject(this);
        if (this.panel) this.panel.disconnectObject(this);
        if (this.buttonActor) this.buttonActor.disconnectObject(this);
    }

    _buildMenu() {
        if (!this.app) {
            if (this.buttonActor && this.buttonActor._isFolder) this._buildFolderMenu(this.buttonActor._folderData);
            return;
        }

        this._addTitle(this.app.get_name());

        const windows = this._pickerWindows || filterTaskbarWindows(this.app.get_windows());
        if (windows.length > 0) addThumbnailStrip(this, this.app, windows, Settings.contextMenuSize);
        if (this._pickerWindows) return;

        addSeparator(this.panel);
        const bar = new ActionBar(this.panel, this.actor);
        this._addAppActions(bar);
        this._addPinActions(bar);
        this._addCloseAction(bar, windows.length);
        this._addSettingsAction(bar);
        bar.layout();
    }

    _addTitle(text) {
        this.panel.add_child(new St.Label({ text, style_class: 'context-menu-header-title', x_align: Clutter.ActorAlign.CENTER }));
    }

    _buildFolderMenu(folder) {
        const { appManager, folderManager } = this.dockUI;
        const folderName = folderDisplayName(folder.name);
        const removeFolder = () => {
            deleteCustomFolderIcon(this.dockUI, folder.icon);
            folderManager.deleteFolder(folder.id);
            this.dockUI.queueRender('incremental');
            this.hide();
        };

        this._addTitle(folderName);
        addSeparator(this.panel);
        const bar = new ActionBar(this.panel, this.actor);
        bar.add(_('Unpack'), _('Unpack Stack'), 'folder-open-symbolic', () => {
            folder.apps.forEach(appId => appManager.addApp(appId));
            removeFolder();
        });
        bar.add(_('Close All'), _('Close All Apps'), 'window-close-symbolic', () => {
            folder.apps.forEach(appId => {
                const app = appManager.appSystem.lookup_app(appId);
                if (app) app.request_quit();
            });
            this.hide();
        });
        bar.add(_('Delete'), _('Delete %s').format(folderName), 'user-trash-symbolic', removeFolder, true);
        bar.layout();
    }

    _addAppActions(bar) {
        if (this.app.is_module && this.app.open) {
            bar.add(_('Open'), _('Open %s').format(this.app.get_name()), 'folder-open-symbolic', () => {
                this.app.open();
                this.hide();
            });
        }

        if (this.buttonActor._isTrash) attachTrashActions(this, bar);

        const hasNewWindow = Boolean(this.app.can_open_new_window) && this.app.can_open_new_window();
        if (hasNewWindow) {
            bar.add(_('New'), _('New Window'), 'window-new-symbolic', () => {
                this.app.open_new_window(-1);
                this.hide();
            });
        }

        const appInfo = this.app.get_app_info ? this.app.get_app_info() : null;
        if (!appInfo) return;

        const quietContext = new Gio.AppLaunchContext();
        appInfo.list_actions().forEach(action => {
            if (action.toLowerCase().includes('new-window') && hasNewWindow) return;
            const name = appInfo.get_action_name(action);
            bar.add(shortActionName(action, name), name, iconForAppAction(action), () => {
                appInfo.launch_action(action, quietContext);
                this.hide();
            });
        });

        if (!this.app.is_module) this._addGpuLaunchAction(bar);
    }

    _addPinActions(bar) {
        if (this.app.is_module || !this.app.get_id) return;

        if (this.buttonActor && this.buttonActor._inFolder) {
            const folderId = this.buttonActor._folderId;
            const liveFolder = this.dockUI.folderManager.getFolders().find(f => f.id === folderId);
            const rawName = liveFolder ? liveFolder.name : (this.buttonActor._folderName || 'Stack');

            bar.add(_('Remove'), _('Remove from %s').format(folderDisplayName(rawName)), 'list-remove-symbolic', () => {
                this.dockUI.folderManager.removeAppFromFolder(folderId, this.app.get_id());
                this.buttonActor = null;
                this.dockUI.queueRender('incremental');
                this.hide();
            });
            return;
        }

        this._addFolderActions(bar);

        const isPinned = this.appManager.hasApp(this.app);
        bar.add(isPinned ? _('Unpin') : _('Pin'), isPinned ? _('Unpin from Dhruva') : _('Pin to Dhruva'), 'view-pin-symbolic', () => {
            if (isPinned) this.appManager.removeApp(this.app);
            else this.appManager.addApp(this.app);
            this.dockUI.queueRender('incremental');
            this.hide();
        });
    }

    _addFolderActions(bar) {
        if (!this.buttonActor || !this.dockUI.folderManager) return;

        const targets = this._folderTargets();
        if (targets.length === 0) return;
        if (targets.length === 1) {
            bar.add(_('Folder'), _('Add to %s').format(targets[0].name), 'folder-new-symbolic', () => this._moveToFolder(targets[0].id));
            return;
        }

        const list = new St.BoxLayout({ visible: false });
        setBoxVertical(list, true);
        addSeparator(list);
        targets.forEach(({ id, name }) => list.add_child(createMenuItem(_('Add to %s').format(name), () => this._moveToFolder(id))));
        this.panel.add_child(list);

        const button = bar.add(_('Folder'), _('Folder'), 'folder-new-symbolic', () => {
            list.visible = !list.visible;
            setTileOpen(button, list.visible);
        });
    }

    _folderTargets() {
        const folders = this.dockUI.folderManager.getFolders();
        const totals = new Map();
        folders.forEach(f => totals.set(folderDisplayName(f.name), (totals.get(folderDisplayName(f.name)) || 0) + 1));

        const seen = new Map();
        return folders.map(f => {
            const baseName = folderDisplayName(f.name);
            const count = (seen.get(baseName) || 0) + 1;
            seen.set(baseName, count);
            return { id: f.id, apps: f.apps, name: totals.get(baseName) > 1 ? `${baseName} (#${count})` : baseName };
        }).filter(f => !f.apps.includes(this.app.get_id()));
    }

    _moveToFolder(folderId) {
        const appId = this.app.get_id();
        const { folderManager } = this.dockUI;
        const commitAdd = () => folderManager.addAppToFolder(folderId, appId);

        if (isActorAlive(this.buttonActor)) {
            this.buttonActor.remove_all_transitions();
            this.buttonActor.set_pivot_point(0.5, 0.5);
            this.buttonActor.ease({
                opacity: 0,
                scale_x: 0.1,
                scale_y: 0.1,
                duration: 150,
                mode: Clutter.AnimationMode.EASE_IN_CUBIC,
                onStopped: commitAdd
            });
        } else {
            commitAdd();
        }
        this.hide();
    }

    _addCloseAction(bar, windowCount) {
        if (this.app.get_state() !== Shell.AppState.RUNNING) return;

        let names = this.app.is_module ? [_('Close'), _('Close Folder')] : [_('Quit'), _('Quit')];
        if (windowCount > 1) names = [_('Close All'), _('Close All Windows')];
        bar.add(...names, 'window-close-symbolic', () => {
            this._addAppToIgnoreList(this.app);
            if (this.app.request_quit) this.app.request_quit();
            if (this.dockUI.actor) this.dockUI.actor._lastIconClickTime = 0;
            this.dockUI.queueRender('incremental');
            this.hide();
        }, true);
    }

    _addSettingsAction(bar) {
        const isAppGrid = Boolean(this.app.get_id) && this.app.get_id() === 'dhruva-grid-button';
        if (!this.openPrefsCallback || !(this.isCtrlPressed || isAppGrid)) return;

        bar.add(_('Settings'), _('Dhruva Settings'), 'preferences-system-symbolic', () => {
            this.hide();
            const res = this.openPrefsCallback();
            if (res && res.catch) res.catch(e => console.warn('[Dhruva]', e.message));
        });
    }

    _addGpuLaunchAction(bar) {
        const getGpu = () => getAlternateLaunchGpu(this.app, global.get_switcheroo_control(), Shell);
        const button = bar.add(_('GPU'), '', 'video-display-symbolic', () => {
            const gpu = getGpu();
            this.hide();
            if (gpu === null) return;
            try {
                this.app.launch(0, -1, gpu);
                Main.overview.hide();
            } catch (e) {
                console.warn('[Dhruva] GPU launch failed:', e.message);
                Main.notifyError(_('Unable to launch app'), e.message);
            }
        });
        const sync = () => {
            const gpu = getGpu();
            button.isListed = gpu !== null;
            if (gpu !== null) {
                button.fullText = gpu === Shell.AppLaunchGpu.DEFAULT
                    ? _('Launch Using Integrated Graphics Card')
                    : _('Launch Using Discrete Graphics Card');
                button.accessible_name = button.fullText;
            }
        };
        const resync = () => {
            sync();
            bar.layout();
        };
        this.app.connectObject('notify::state', resync, this);
        global.connectObject('notify::switcheroo-control', resync, this);
        sync();
    }

    _addAppToIgnoreList(app) {
        if (!this.dockUI || !app.get_id) return;
        this.dockUI.ignoreAppBriefly(app.get_id());
    }

    _isOnOverlay(event) {
        return global.stage.get_event_actor(event) === this.actor;
    }

    _forwardSecondaryPress(event) {
        const icon = this._iconUnderOverlay(event);
        if (!icon || icon === this.buttonActor) return;

        this.hide();
        icon.event(event, false);
    }

    _iconUnderOverlay(event) {
        const [x, y] = event.get_coords();
        this.actor.reactive = false;
        let actor = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
        this.actor.reactive = true;

        for (; actor; actor = actor.get_parent()) {
            if (actor._delegate || actor._inFolder || actor._inPopup) return actor;
        }
        return null;
    }

    _updatePosition() {
        if (this._isHiding || !this.actor || !isActorAlive(this.actor) || !this.menuContainer || !isActorAlive(this.menuContainer)) return;

        if (!this.buttonActor || !isActorAlive(this.buttonActor) || !this.buttonActor.get_parent()) {
            if (this.dockUI && this.dockUI.boxActor && isActorAlive(this.dockUI.boxActor) && this.app) {
                const newBtn = this.dockUI.boxActor.get_children().find(c => c._delegate && c._delegate.app && c._delegate.app.get_id() === this.app.get_id());
                if (newBtn && isActorAlive(newBtn)) {
                    if (this.buttonActor) this.buttonActor.disconnectObject(this);
                    this.buttonActor = newBtn;
                    this.buttonActor.connectObject('destroy', () => { this.buttonActor = null; }, this);
                } else {
                    this.hide();
                    return;
                }
            } else {
                this.hide();
                return;
            }
        }

        const [btnX, btnY] = this.buttonActor.get_transformed_position();
        const [btnW, btnH] = this.buttonActor.get_transformed_size();
        if (Number.isNaN(btnX) || Number.isNaN(btnY) || btnW <= 0 || (btnX === 0 && btnY === 0 && !this.buttonActor.get_parent())) return;

        const [, panelW] = this.panel.get_preferred_width(-1);
        let [, panelH] = this.panel.get_preferred_height(panelW);

        const currentMonData = this.dockUI.monitorManager ? this.dockUI.monitorManager.getCurrentMonitor() : null;
        const monitor = (currentMonData && currentMonData.monitor)
            ? currentMonData.monitor
            : Main.layoutManager.primaryMonitor || { x: 0, y: 0, width: global.stage.width, height: global.stage.height };

        if (!monitor) {
            this.hide();
            return;
        }

        const maxPanelHeight = monitor.height * 0.85;
        if (panelH > maxPanelHeight) panelH = maxPanelHeight;

        const stateStr = `${btnX},${btnY},${btnW},${panelW},${panelH}`;
        if (this._lastStateStr === stateStr) return;
        this._lastStateStr = stateStr;

        const isInsideFolder = this.buttonActor._inFolder;
        const isInsidePopup = this.buttonActor._inPopup;
        const isAppGrid = !this.peekManager && !isInsideFolder && !isInsidePopup;
        let gap = DOCK_ICON_GAP;
        if (isInsidePopup) gap = POPUP_ICON_GAP;
        else if (isInsideFolder || isAppGrid) gap = FOLDER_ICON_GAP;
        gap *= Settings.uiScale;

        let posX = btnX + (btnW / 2) - (panelW / 2);
        let posY = btnY;
        const dockPos = this._dockPos;

        if (dockPos === 'BOTTOM') {
            posY = btnY - panelH - gap;
            this.menuContainer.set_pivot_point(0.5, 1.0);
        } else if (dockPos === 'TOP') {
            posY = btnY + btnH + gap;
            this.menuContainer.set_pivot_point(0.5, 0.0);
        } else if (dockPos === 'LEFT') {
            posX = btnX + btnW + gap;
            posY = btnY + (btnH / 2) - (panelH / 2);
            this.menuContainer.set_pivot_point(0.0, 0.5);
        } else if (dockPos === 'RIGHT') {
            posX = btnX - panelW - gap;
            posY = btnY + (btnH / 2) - (panelH / 2);
            this.menuContainer.set_pivot_point(1.0, 0.5);
        }

        if (posX < monitor.x + gap) posX = monitor.x + gap;
        if (posX + panelW > monitor.x + monitor.width - gap) posX = monitor.x + monitor.width - panelW - gap;
        if (dockPos !== 'BOTTOM' && posY + panelH > monitor.y + monitor.height - gap) posY = monitor.y + monitor.height - panelH - gap;
        if (dockPos !== 'BOTTOM' && posY < monitor.y + gap) posY = monitor.y + gap;

        posX = Math.round(posX);
        posY = Math.round(posY);

        if (dockPos === 'BOTTOM' || dockPos === 'TOP') this.bgDrawingArea._arrowCenter = Math.round((btnX + btnW / 2) - posX);
        else this.bgDrawingArea._arrowCenter = Math.round((btnY + btnH / 2) - posY);
        this.bgDrawingArea.queue_repaint();

        if (this._isFirstPosition !== false) {
            this.menuContainer.set_position(posX, posY);
            this.menuContainer.set_size(panelW, panelH);
            this._isFirstPosition = false;
        } else {
            this.menuContainer.ease({ x: posX, y: posY, width: panelW, height: panelH, duration: 100, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
        }

        if (this._blurPanel) {
            const basePad = this._blurPanel.basePad;
            this._blurPanel.setCustomInsets({ top: basePad, bottom: basePad, left: basePad, right: basePad });
            this._blurPanel.setArrow({ side: dockPos, center: this.bgDrawingArea._arrowCenter, width: ARROW_WIDTH, height: ARROW_HEIGHT });
        }
    }

    show(dockPosition) {
        const isDockIcon = this.buttonActor && !this.buttonActor._inFolder && !this.buttonActor._isGridBtn && Boolean(this.peekManager);
        if (isDockIcon && !this._pickerWindows && !Settings.enableContextMenu && !this.isCtrlPressed) {
            this.hide();
            return;
        }

        this._dockPos = dockPosition;
        this._isFirstPosition = true;

        if (this.dockUI && isActorAlive(this.dockUI.actor)) {
            setMagnifierPauseState(this.dockUI.actor, 'context-menu', true);
        }

        if (this._showDelayId) {
            this.timers.remove(this._showDelayId);
            this._showDelayId = 0;
        }

        const setupUI = () => {
            this._showDelayId = null;
            if (this._isHiding || !this.actor) return GLib.SOURCE_REMOVE;

            if (this.dockUI && this.dockUI.activeContextMenu && this.dockUI.activeContextMenu !== this) {
                this.dockUI.activeContextMenu.hide();
            }
            this.dockUI.activeContextMenu = this;

            Main.layoutManager.addChrome(this.actor, { affectsStruts: false });
            global.stage.set_key_focus(this.actor);
            this.actor.grab_key_focus();

            if (this.dockUI && isActorAlive(this.dockUI.actor)) {
                const parent = this.actor.get_parent();
                if (!this.peekManager) {
                    if (parent) parent.set_child_above_sibling(this.actor, null);
                } else {
                    const sibling = this.dockUI.actor;
                    if (parent && parent === sibling.get_parent()) parent.set_child_below_sibling(this.actor, sibling);
                }

                this.dockUI.actor.connectObject('button-press-event', (_a, event) => {
                    if (event.get_button() === Clutter.BUTTON_PRIMARY) this.hide();
                    return Clutter.EVENT_STOP;
                }, this);
            }

            this.actor.set_position(0, 0);
            this.actor.set_size(global.stage.width, global.stage.height);

            const ah = 12;
            let padBottom = 12, padTop = 12, padLeft = 12, padRight = 12;
            if (dockPosition === 'BOTTOM') padBottom += ah;
            else if (dockPosition === 'TOP') padTop += ah;
            else if (dockPosition === 'LEFT') padLeft += ah;
            else if (dockPosition === 'RIGHT') padRight += ah;

            this.panel.set_style(`background-color: transparent; border: none; box-shadow: none; padding: ${padTop}px ${padRight}px ${padBottom}px ${padLeft}px;`);
            this.menuContainer.opacity = 0;
            this._updatePosition();

            if (this.panel && this.bgDrawingArea) {
                this.menuContainer.set_child_above_sibling(this.panel, this.bgDrawingArea);
            }

            if (this._blurPanel) {
                this._blurPanel.syncGeometry();
            }

            this.menuContainer.ease({ opacity: 255, duration: 180, mode: Clutter.AnimationMode.EASE_OUT_QUAD });

            if (this._posTracker) {
                this._posTracker.destroy();
                this._posTracker = null;
            }
            this._posTracker = new StageFrameWatcher(() => {
                this._updatePosition();
                return !this._isHiding;
            });
            this._posTracker.start();

            return GLib.SOURCE_REMOVE;
        };

        this._showDelayId = this.timers.addTimeout(GLib.PRIORITY_DEFAULT, 150, setupUI);
    }

    hide() {
        if (!this._isHiding) {
            this._isHiding = true;

            if (this._showDelayId) {
                this.timers.remove(this._showDelayId);
                this._showDelayId = 0;
            }

            if (this._posTracker) {
                this._posTracker.destroy();
                this._posTracker = null;
            }

            if (this.dockUI && isActorAlive(this.dockUI.actor)) {
                this.dockUI.actor.disconnectObject(this);
                setMagnifierPauseState(this.dockUI.actor, 'context-menu', false);
            }
            if (this.dockUI && this.dockUI.activeContextMenu === this) {
                this.dockUI.activeContextMenu = null;
                if (this.dockUI.autoHideManager) this.dockUI.autoHideManager.scheduleCheck(100);
            }
            if (this.peekManager) this.peekManager.stopPeek();

            if (this.dockUI && isActorAlive(this.dockUI.actor)) {
                const [px, py] = global.get_pointer();
                const [dx, dy] = this.dockUI.actor.get_transformed_position();
                const [dw, dh] = this.dockUI.actor.get_transformed_size();
                const pad = 15;
                const isInside = px >= dx - pad && px <= dx + dw + pad && py >= dy - pad && py <= dy + dh + pad;

                if (!isInside) {
                    resetMagnification(this.dockUI.actor, 180, false);
                }
            }

            const actor = this.actor;
            actor.reactive = false;

            const dispose = () => {
                if (isActorAlive(actor)) {
                    if (global.stage.get_key_focus() === actor) {
                        global.stage.set_key_focus(isActorAlive(this._previousFocus) ? this._previousFocus : null);
                    }
                    if (actor.get_parent()) Main.layoutManager.removeChrome(actor);
                    actor.destroy();
                }
            };

            if (isActorAlive(this.menuContainer) && actor.get_stage()) {
                this.menuContainer.remove_all_transitions();
                this.menuContainer.ease({
                    opacity: 0,
                    scale_x: 0.95,
                    scale_y: 0.95,
                    duration: 120,
                    mode: Clutter.AnimationMode.EASE_IN_QUAD,
                    onStopped: dispose
                });
            } else {
                dispose();
            }
        }
    }
}