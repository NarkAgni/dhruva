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


import Meta from 'gi://Meta';
import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { ExtensionState } from 'resource:///org/gnome/shell/misc/extensionUtils.js';


export const CHILD_ADDED_SIGNAL = GObject.signal_lookup('child-added', Clutter.Actor.$gtype) ? 'child-added' : 'actor-added';
export const CHILD_REMOVED_SIGNAL = GObject.signal_lookup('child-removed', Clutter.Actor.$gtype) ? 'child-removed' : 'actor-removed';
const DEACTIVATING_STATE = ExtensionState.DEACTIVATING || ExtensionState.DISABLING;

export function isExtensionDeactivating(extension) {
    return extension.state === DEACTIVATING_STATE;
}

export function isAnotherExtensionDeactivating(ownUuid) {
    const manager = Main.extensionManager;
    return manager.getUuids().some(uuid => uuid !== ownUuid && isExtensionDeactivating(manager.lookup(uuid)));
}

export function getCursorTracker() {
    return global.backend.get_cursor_tracker
        ? global.backend.get_cursor_tracker()
        : Meta.CursorTracker.get_for_display(global.display);
}

export function setUnredirectEnabled(enabled) {
    const compositor = global.compositor;
    if (compositor && compositor.disable_unredirect) {
        if (enabled) compositor.enable_unredirect();
        else compositor.disable_unredirect();
    } else if (enabled) {
        Meta.enable_unredirect_for_display(global.display);
    } else {
        Meta.disable_unredirect_for_display(global.display);
    }
}

export function disableChildLayout(actor) {
    if (actor.set_no_layout) actor.set_no_layout(true);
    else actor.set_flags(Clutter.ActorFlags.NO_LAYOUT);
}

export function createVirtualPointer() {
    const backend = global.stage.context ? global.stage.context.get_backend() : Clutter.get_default_backend();
    return backend.get_default_seat().create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
}

export function sendVirtualClick(device, button) {
    const time = GLib.get_monotonic_time();
    device.notify_button(time, button, Clutter.ButtonState.PRESSED);
    device.notify_button(time, button, Clutter.ButtonState.RELEASED);
}

export function hasPointerBarriers() {
    return Boolean(
        global.backend &&
        Meta.BackendCapabilities &&
        (global.backend.capabilities & Meta.BackendCapabilities.BARRIERS) !== 0
    );
}

export function isWindowMaximized(win) {
    return win.is_maximized ? win.is_maximized() : win.get_maximized() === Meta.MaximizeFlags.BOTH;
}

export function toggleWindowMaximized(win) {
    const flags = win.is_maximized ? [] : [Meta.MaximizeFlags.BOTH];
    if (isWindowMaximized(win)) win.unmaximize(...flags);
    else win.maximize(...flags);
}

export function isWindowHidden(win) {
    return Boolean(win.is_hidden && win.is_hidden());
}

export function getOverviewControls() {
    const overview = Main.overview._overview;
    return overview ? overview._controls : null;
}

export function getOverviewStateAdjustment() {
    const controls = getOverviewControls();
    return controls ? controls._stateAdjustment : null;
}

export function resetOverviewSearch() {
    const controls = getOverviewControls();
    const search = controls ? controls._searchController : null;
    if (search && search.reset) search.reset();
}

export function preloadAppGridIcons() {
    const controls = getOverviewControls();
    const appDisplay = controls ? controls._appDisplay : null;
    if (appDisplay && appDisplay._ensureIcon) appDisplay.create_all_apps();
}

export function queueLayoutRegionsUpdate() {
    Main.layoutManager._queueUpdateRegions();
}

export function keepInputRegionSynced(actor, owner) {
    if (!Meta.is_wayland_compositor || Meta.is_wayland_compositor()) return;
    const sync = () => {
        if (!actor._affectsStruts) queueLayoutRegionsUpdate();
    };
    actor.connectObject('notify::translation-x', sync, 'notify::translation-y', sync, owner);
}

export function getBackgroundGroup(excludedActor = null) {
    const overviewGroup = Main.layoutManager.overviewGroup;
    if (overviewGroup && overviewGroup.visible &&
        (!excludedActor || !overviewGroup.contains(excludedActor))) return overviewGroup;
    return Main.layoutManager._backgroundGroup;
}

export function getPanelLeftBox() {
    return Main.panel._leftBox;
}

export function getPanelBoxes() {
    return [Main.panel._leftBox, Main.panel._centerBox, Main.panel._rightBox];
}

export function getNotificationBannerBin() {
    return Main.messageTray._bannerBin;
}

export function getWindowAnimationFilter() {
    return Main.wm._shouldAnimateActor;
}

export function setWindowAnimationFilter(filter) {
    Main.wm._shouldAnimateActor = filter;
}
