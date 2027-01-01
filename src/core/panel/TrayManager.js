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

import { isActorAlive, mergeOrder } from '../Utils.js';
import { isTemporaryRole, trayKey } from './TrayKey.js';


const SYSTEM_INDICATORS = [
    'activities', 'aggregateMenu', 'quickSettings', 'dateMenu', 'appMenu',
    'a11y', 'screenShield', 'dwellClick', 'system', 'power',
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

export const TRAY_KEYS = [PANEL_KEY, WIDE_KEY, ORDER_KEY, PANEL_ORDER_KEY];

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
        if ((actor.icon_name && actor.icon_name.trim()) || actor.gicon || actor.content) leaves.push(actor);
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
    }

    _choices(key) {
        return new Set(this._settings.get_strv(key));
    }

    _liveIndicators() {
        const list = [];
        for (const [name, indicator] of Object.entries(Main.panel.statusArea)) {
            if (!indicator || !indicator.visible || isBlacklisted(name, indicator)) continue;
            const actor = indicator.container;
            const { span, hasText } = contentStats(actor);
            if (span === 0 && !hasText) continue;
            list.push({
                name,
                key: trayKey(name, indicator._indicator),
                actor,
                indicator,
                isIconLike: !hasText && span <= MAX_ICON_SPAN,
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
            const inTray = item.isIconLike ? !pinned.has(item.key) : wide.has(item.key);
            if (inTray) tray.push(item);
            else panel.push(item);
        }
        return { tray, panel, fixed };
    }

    _sorted(items, key) {
        const order = this._settings.get_strv(key);
        const rank = item => {
            const index = order.indexOf(item.key);
            return index === -1 ? order.length : index;
        };
        return items.sort((a, b) => rank(a) - rank(b));
    }

    getTrayIndicators() {
        return this._sorted(this._partition().tray, ORDER_KEY);
    }

    getPanelIndicators() {
        return this._sorted(this._partition().panel, PANEL_ORDER_KEY);
    }

    getPanelApplets() {
        const { panel, fixed } = this._partition();
        return this._sorted([...panel, ...fixed], PANEL_ORDER_KEY);
    }

    hasTrayContent() {
        const { tray, panel } = this._partition();
        return tray.length > 0 || panel.length > 0;
    }

    snapshot() {
        const { tray } = this._partition();
        return [...tray.map(item => item.actor), null, ...this.getPanelApplets().map(item => item.actor)];
    }

    _keysOf(names) {
        const items = new Map(this._liveIndicators().map(item => [item.name, item.key]));
        return [...new Set(names.map(name => items.get(name) || name))];
    }

    _setChoices(name, toPanel) {
        const [key] = this._keysOf([name]);
        const pinned = this._choices(PANEL_KEY);
        const wide = this._choices(WIDE_KEY);
        if (toPanel) {
            pinned.add(key);
            wide.delete(key);
        } else {
            pinned.delete(key);
            wide.add(key);
        }
        this._saveKeys(PANEL_KEY, [...pinned]);
        this._saveKeys(WIDE_KEY, [...wide]);
    }

    savePanelOrder(names) {
        this._saveOrder(PANEL_ORDER_KEY, names);
    }

    saveShelves({ tray, panel }, name) {
        this._saveOrder(ORDER_KEY, tray);
        this._saveOrder(PANEL_ORDER_KEY, panel);
        const isOnPanel = panel.includes(name);
        const wasOnPanel = this._partition().panel.some(item => item.name === name);
        if (isOnPanel !== wasOnPanel) this._setChoices(name, isOnPanel);
    }

    _saveOrder(key, names) {
        this._saveKeys(key, mergeOrder(this._settings.get_strv(key), this._keysOf(names)));
    }

    _saveKeys(key, values) {
        this._settings.set_strv(key, values.filter(value => !isTemporaryRole(value)));
    }
}
