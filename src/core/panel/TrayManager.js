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
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { isActorAlive, mergeOrder } from '../Utils.js';


const SYSTEM_INDICATORS = [
    'activities', 'aggregateMenu', 'quickSettings', 'dateMenu', 'appMenu',
    'keyboard', 'a11y', 'screenShield', 'dwellClick', 'system', 'power',
    'volume', 'network', 'bluetooth', 'input-method', 'ibus',
    'tiling-assistant@leleat-on-github',
    'tiling-assistant@ubuntu.com',
    'tiling-assistant',
];

const PANEL_ONLY_INDICATORS = ['screenRecording', 'screenSharing'];

const BLACKLISTED_KEYWORDS = [
    'tiling-assistant',
    'tilingassistant',
    'leleat-on-github',
];

const PANEL_KEY = 'tray-panel-indicators';
const WIDE_KEY = 'tray-wide-indicators';
const ORDER_KEY = 'tray-order';
const PANEL_ORDER_KEY = 'panel-applet-order';
export const APP_ORDER_KEY = 'tray-inline-order';

export const TRAY_KEYS = [PANEL_KEY, WIDE_KEY, ORDER_KEY];

const INLINE_KEY = 'tray-inline';
const MAX_ICON_SPAN = 1.5;


function isBlacklisted(name, indicator) {
    if (SYSTEM_INDICATORS.includes(name)) return true;

    const lowerName = name.toLowerCase();
    const ctor = indicator.constructor;
    const className = (ctor && ctor.name ? ctor.name : '').toLowerCase();
    const gtypeName = (ctor && ctor.$gtype && ctor.$gtype.name ? ctor.$gtype.name : '').toLowerCase();
    const accName = (indicator.accessible_name || '').toLowerCase();

    return BLACKLISTED_KEYWORDS.some(keyword =>
        lowerName.includes(keyword) ||
        className.includes(keyword) ||
        gtypeName.includes(keyword) ||
        accName.includes(keyword)
    );
}

function naturalRatio(actor) {
    const [, width] = actor.get_preferred_width(-1);
    const [, height] = actor.get_preferred_height(-1);
    return width > 0 && height > 0 ? width / height : 1;
}

export function visualLeaves(actor, leaves = []) {
    if (!isActorAlive(actor) || !actor.visible) return leaves;

    if ('icon_size' in actor) {
        if ((actor.icon_name && actor.icon_name.trim()) || actor.gicon) leaves.push(actor);
    } else if ('clutter_text' in actor) {
        if (actor.text && actor.text.trim()) leaves.push(actor);
    } else if ('get_surface_size' in actor || 'source' in actor || actor.content) {
        leaves.push(actor);
    } else {
        for (const child of actor.get_children()) visualLeaves(child, leaves);
    }
    return leaves;
}

function contentStats(actor) {
    const stats = { span: 0, hasText: false };
    for (const leaf of visualLeaves(actor)) {
        if ('icon_size' in leaf) stats.span += 1;
        else if ('clutter_text' in leaf) stats.hasText = true;
        else stats.span += naturalRatio(leaf);
    }
    return stats;
}

function indicatorDisplayName(name, indicator) {
    if (indicator.accessible_name) return indicator.accessible_name;
    const base = name.split('@')[0].replace(/[-_.]+/g, ' ').trim();
    return base.charAt(0).toUpperCase() + base.slice(1);
}

export default class TrayManager {
    constructor(settings) {
        this._settings = settings;
        this._generatedIds = new WeakMap();
        this.onOrderChanged = null;
    }

    _choices(key) {
        return new Set(this._settings.get_strv(key));
    }

    // Resolve the notifier before partitioning: hidden icons are never adopted by the panel.
    _trayId(name, indicator) {
        const sni = name.startsWith('appindicator-') ? indicator._indicator : null;
        if (!sni?.id) return null;
        if (!/^chrome_status_icon_\d+$/.test(sni.id) && !/^tray-icon tray app \d+-\d+$/.test(sni.id))
            return sni.id;
        if (!sni.busName) return null;
        if (!this._generatedIds.has(indicator)) {
            this._generatedIds.set(indicator, null);
            this._resolveGeneratedId(name, indicator, sni);
        }
        return this._generatedIds.get(indicator);
    }

    // Some libraries reuse an ID across apps or generate one per process. Never save command lines.
    _resolveGeneratedId(name, indicator, { id, busName }) {
        Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus',
            'org.freedesktop.DBus', 'GetConnectionUnixProcessID',
            new GLib.Variant('(s)', [busName]), new GLib.VariantType('(u)'),
            Gio.DBusCallFlags.NONE, 2000, null, (bus, result) => {
                let trayId;
                try {
                    const [pid] = bus.call_finish(result).deepUnpack();
                    const executable = GLib.path_get_basename(GLib.file_read_link(`/proc/${pid}/exe`));
                    trayId = id.startsWith('chrome_status_icon_') ? `${executable}::${id}` : executable;
                } catch (error) {
                    if (Main.panel.statusArea[name] !== indicator) return;
                    console.warn(`Dhruva: could not resolve tray order for ${id}: ${error.message}`);
                    return;
                }
                this._generatedIds.set(indicator, trayId);
                if (Main.panel.statusArea[name] === indicator) this.onOrderChanged?.();
            });
    }

    _liveIndicators() {
        const list = [];
        const rememberOrder = this._settings.get_boolean('tray-fixed-order');
        for (const [name, indicator] of Object.entries(Main.panel.statusArea)) {
            if (!indicator || !indicator.visible || isBlacklisted(name, indicator)) continue;
            const actor = indicator.container;
            const { span, hasText } = contentStats(actor);
            if (span === 0 && !hasText) continue;
            const isIconLike = !hasText && span <= MAX_ICON_SPAN;
            list.push({
                name,
                trayId: rememberOrder && isIconLike ? this._trayId(name, indicator) : null,
                actor,
                indicator,
                isIconLike,
                displayName: indicatorDisplayName(name, indicator),
            });
        }
        return list;
    }

    isInline() {
        return this._settings.get_boolean(INLINE_KEY);
    }

    _partition() {
        const fixed = [];
        const movable = [];
        for (const item of this._liveIndicators()) {
            if (PANEL_ONLY_INDICATORS.includes(item.name)) fixed.push(item);
            else movable.push(item);
        }

        if (this.isInline()) {
            return { tray: [], panel: movable, fixed };
        }
        const pinned = this._choices(PANEL_KEY);
        const wide = this._choices(WIDE_KEY);
        const tray = [];
        const panel = [];
        for (const item of movable) {
            const inTray = item.isIconLike ? !pinned.has(item.name) : wide.has(item.name);
            if (inTray) tray.push(item);
            else panel.push(item);
        }
        return { tray, panel, fixed };
    }

    // Respect existing role-based positions for non-application applets and when opted out.
    _sortByRole(items, key) {
        const order = this._settings.get_strv(key);
        const rank = name => {
            const index = order.indexOf(name);
            return index === -1 ? order.length : index;
        };
        return items.sort((a, b) => rank(a.name) - rank(b.name));
    }

    // Apply the same preference to each visible subset without displacing other applets.
    _sortApps(items) {
        if (!this._settings.get_boolean('tray-fixed-order')) return items;
        const order = this._settings.get_strv(APP_ORDER_KEY);
        const ranks = new Map(order.map((id, index) => [id, index]));
        const rank = item => ranks.get(item.trayId) ?? order.length;
        const apps = items.filter(item => item.trayId).sort((a, b) => rank(a) - rank(b));
        let index = 0;
        return items.map(item => item.trayId ? apps[index++] : item);
    }

    getTrayIndicators() {
        return this._sortApps(this._sortByRole(this._partition().tray, ORDER_KEY));
    }

    getPanelIndicators() {
        return this._sortApps(this._partition().panel);
    }

    getPanelApplets() {
        const { panel, tray, fixed } = this._partition();
        const items = this._sortByRole([...panel, ...fixed], PANEL_ORDER_KEY);
        if (!this._settings.get_boolean('tray-fixed-order')) return items;

        // Seed from the current layout, including the popup even if it has never been opened.
        const order = this._choices(APP_ORDER_KEY);
        const previous = order.size;
        for (const { trayId } of [...items, ...this._sortByRole(tray, ORDER_KEY)]) {
            if (trayId) order.add(trayId);
        }
        if (order.size !== previous) this._settings.set_strv(APP_ORDER_KEY, [...order]);
        return this._sortApps(items);
    }

    hasTrayContent() {
        const { tray, panel } = this._partition();
        return tray.length > 0 || panel.length > 0;
    }

    snapshot() {
        const { tray, panel, fixed } = this._partition();
        return [...tray.map(item => item.actor), null, ...[...panel, ...fixed].map(item => item.actor)];
    }

    _setChoices(name, toPanel) {
        const pinned = this._choices(PANEL_KEY);
        const wide = this._choices(WIDE_KEY);
        if (toPanel) {
            pinned.add(name);
            wide.delete(name);
        } else {
            pinned.delete(name);
            wide.add(name);
        }
        this._settings.set_strv(PANEL_KEY, [...pinned]);
        this._settings.set_strv(WIDE_KEY, [...wide]);
    }

    moveToPanel(name) {
        this._setChoices(name, true);
    }

    moveToTray(name) {
        this._setChoices(name, false);
    }

    resetToDefaults() {
        this._settings.reset(APP_ORDER_KEY);
        this._settings.set_strv(PANEL_KEY, []);
        this._settings.set_strv(WIDE_KEY, []);
        this._settings.set_strv(ORDER_KEY, []);
    }

    // Replace only the slots involved in this drag. Closed and hidden apps keep their places.
    _saveOrder(names, key) {
        if (this._settings.get_boolean('tray-fixed-order')) {
            const byName = new Map(this._liveIndicators().map(item => [item.name, item.trayId]));
            const ids = names.map(name => byName.get(name)).filter(Boolean);
            const moved = new Set(ids);
            const visible = [...moved];
            const order = this._choices(APP_ORDER_KEY);
            for (const id of visible) order.add(id);
            let index = 0;
            const next = [...order].map(id => moved.has(id) ? visible[index++] : id);
            this._settings.set_strv(APP_ORDER_KEY, next);
            if (ids.length === names.length) return;
        }
        this._settings.set_strv(key, mergeOrder(this._settings.get_strv(key), names));
    }

    // The bar and popup have separate legacy orders but share the saved application order.
    savePanelOrder(names) {
        this._saveOrder(names, PANEL_ORDER_KEY);
    }

    saveTrayOrder(names) {
        this._saveOrder(names, ORDER_KEY);
    }
}
