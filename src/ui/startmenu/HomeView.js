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
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Clutter from 'gi://Clutter';
import AccountsService from 'gi://AccountsService';
import * as UserWidget from 'resource:///org/gnome/shell/ui/userWidget.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';
import { gettext as _, ngettext } from 'resource:///org/gnome/shell/extensions/extension.js';

import { GridReorder } from './GridReorder.js';
import { isActorAlive } from '../../core/Utils.js';
import { centerOf, flyClone } from '../shared/GridMotion.js';
import { TimeoutTracker } from '../../core/TimeoutTracker.js';
import {
    vbox, hbox, label, button, iconButton, pillButton, sectionHeader,
    appIcon, folderIcon, thumbnail, relativeTime, fitWidth, isKeyboardEvent,
    onSecondaryClick, horizontalScroller, scrollAdjustment, revealOnFocus, rowContent, animateIcon, contentWidth, EDGE_PADDING,
} from './StartMenuWidgets.js';
import { Settings } from '../../core/SettingsManager.js';


const COLUMNS = 6;
const PINNED_SPACING = 2;
const CARD_SPACING = 10;
const PINNED_ROWS = 2;
const PAGE_SIZE = COLUMNS * PINNED_ROWS;
const PAGE_MS = 320;
const SESSION_MS = 220;
const PAGE_EDGE = 24;
const PAGE_DWELL_MS = 450;
const WHEEL_COOLDOWN_MS = 300;
const RECENT_APPS = 6;
const RECENT_COLUMNS = 3;
const CONTINUE_VISIBLE = 5;
const ICON_SIZE = 48;
const RECENT_ICON_SIZE = 38;
const CELL_WIDTH = fitWidth(COLUMNS, PINNED_SPACING);
const RECENT_CARD_WIDTH = fitWidth(RECENT_COLUMNS, CARD_SPACING);
const FILE_CARD_WIDTH = fitWidth(CONTINUE_VISIBLE, CARD_SPACING);
const FILE_CARD_INSET = 16;
const THUMB_HEIGHT = 80;
const THUMB_RADIUS = 10;
const CARD_BATCH = 4;
const SETTINGS_APP_ID = 'org.gnome.Settings.desktop';


function pinnedSignature(items) {
    return items.map(({ key, app, folder, apps }) => (app
        ? [key, app.get_name()]
        : [key, folder.name, ...apps.map(member => member.get_id())]).join('\t')).join('\n');
}

function fileKey(entry) {
    return `${entry.uri}\t${entry.time}\t${entry.thumbnail}`;
}


export class HomeView {
    constructor(menu) {
        this._menu = menu;
        this._cells = new Map();
        this._order = [];
        this._items = new Map();
        this._runningDots = new Map();
        this._signatures = {};
        this._files = [];
        this._fileCards = new Map();
        this._fillId = 0;
        this._isRevealed = false;
        this._pageBoxes = [];
        this._dotButtons = [];
        this._page = 0;
        this._lastFlip = 0;
        this._wheelDelta = 0;
        this._dwellId = 0;
        this._dwellStep = 0;
        this._isSessionOpen = false;
        this._timers = new TimeoutTracker();
        this._reorder = new GridReorder({
            order: () => this._order,
            cell: key => this._cells.get(key),
            commit: order => this._menu.data.setPinnedOrder(order),
            canGroup: (sourceKey, targetKey) => this._canGroup(sourceKey, targetKey),
            group: (sourceKey, targetKey) => this._group(sourceKey, targetKey),
            motion: (x, y) => this._onDragMotion(x, y),
            end: () => this._cancelDwell(),
        });
        this._systemActions = SystemActions.getDefault();

        this.actor = vbox('spacing: 14px;', { x_expand: true, y_expand: true });

        this._content = vbox(`spacing: 22px; padding-right: ${EDGE_PADDING}px;`, { x_expand: true });
        this._body = new St.ScrollView({
            x_expand: true,
            y_expand: true,
            min_height: 0,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.NEVER,
            enable_mouse_scrolling: false,
            style: '-st-vfade-offset: 24px;',
        });
        this._body.set_child(this._content);
        this.actor.add_child(revealOnFocus(this._body));

        this._pinnedSection = vbox('spacing: 8px;');
        this._recentAppsSection = vbox('spacing: 12px;');
        this._continueSection = vbox('spacing: 12px;', { visible: false });
        this._content.add_child(this._pinnedSection);
        this._content.add_child(this._recentAppsSection);
        this._content.add_child(this._continueSection);

        this._continueSection.add_child(sectionHeader(_('Continue where you left off')));
        this._fileRow = hbox(`spacing: ${CARD_SPACING}px;`);
        this._fileScroller = horizontalScroller(this._fileRow, this);
        this._continueSection.add_child(this._fileScroller);

        this._sessionRow = hbox(`spacing: 8px; margin-right: ${EDGE_PADDING}px;`, { visible: false, opacity: 0, clip_to_allocation: true, x_align: Clutter.ActorAlign.END });
        this.actor.add_child(this._sessionRow);
        this.actor.add_child(this._buildFooter());

    }

    refresh() {
        const { data, settings } = this._menu;
        const pinned = data.pinnedItems();
        if (this._hasChanged('pinned', pinnedSignature(pinned))) this._buildPinned(pinned);
        for (const { key, app } of pinned.filter(item => item.app)) this._runningDots.get(key).opacity = app.get_n_windows() > 0 ? 255 : 0;

        const recent = settings.get_boolean('start-menu-recent-apps') ? data.recentApps(RECENT_APPS) : [];
        const signature = recent.map(app => `${app.get_id()}\t${app.get_name()}\t${app.get_n_windows()}`).join('\n');
        if (this._hasChanged('recent', signature)) this._buildRecentApps(recent);
        this._recentAppsSection.visible = recent.length > 0;

        if (settings.get_boolean('start-menu-continue')) this._loadContinue();
        else this._renderContinue([]);
    }

    reset() {
        this._page = 0;
        this._wheelDelta = 0;
        this._pages.remove_all_transitions();
        this._pages.translation_x = 0;
        this._syncDots();
        for (const [view, isVertical] of [[this._body, true], [this._fileScroller, false]]) {
            const adjustment = scrollAdjustment(view, isVertical);
            adjustment.remove_transition('value');
            adjustment.value = 0;
        }

        this._isSessionOpen = false;
        this._sessionRow.remove_all_transitions();
        this._sessionRow.set({ visible: false, opacity: 0 });
        this._sessionRow.destroy_all_children();
        this.actor.set_height(-1);
        this._isRevealed = false;
        this._syncRevealed();
    }

    pinnedCell(key) {
        return this._cells.get(key) || null;
    }

    landPinned(key, from) {
        const cell = this._cells.get(key);
        if (!cell || !this._pageBoxes[this._page].contains(cell)) return;

        cell.get_allocation_box();
        const icon = cell._delegate.getDragActorSource();
        const [width, height] = icon.get_size();
        icon.opacity = 0;
        flyClone(new Clutter.Clone({ source: icon, reactive: false, width, height }), from, centerOf(icon), () => {
            if (isActorAlive(icon)) icon.opacity = 255;
        });
    }

    reveal() {
        if (this._isRevealed) return;
        this._isRevealed = true;
        this._syncRevealed();
    }

    _syncRevealed() {
        this._pageBoxes.forEach((page, index) => {
            page.visible = this._isRevealed || index === this._page;
        });
        this._fileRow.get_children().forEach((card, index) => {
            card.visible = this._isRevealed || index <= CONTINUE_VISIBLE;
        });
    }

    _hasChanged(section, signature) {
        if (this._signatures[section] === signature) return false;
        this._signatures[section] = signature;
        return true;
    }

    _buildPinned(items) {
        this._reorder.clear();
        this._pinnedSection.destroy_all_children();
        this._cells = new Map();
        this._runningDots = new Map();

        this._items = new Map(items.map(item => [item.key, item]));
        this._order = items.map(item => item.key);
        this._pinnedSection.add_child(sectionHeader(_('Pinned'), pillButton(_('All apps'), 'go-next-symbolic', () => this._menu.showAllApps(), this, true)));

        items.forEach(item => this._cells.set(item.key, item.folder ? this._folderCell(item) : this._appCell(item)));

        this._pages = hbox('spacing: 0;', { x_align: Clutter.ActorAlign.START, y_align: Clutter.ActorAlign.START });
        this._pager = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            clip_to_allocation: true,
            reactive: true,
            width: contentWidth(),
        });
        this._pager.add_child(this._pages);
        this._pager._revealChild = actor => this._showPageOf(actor);
        this._pager.connectObject('scroll-event', (_actor, event) => this._onPagerScroll(event), this);

        this._dots = hbox('spacing: 6px; padding-top: 4px;', { x_align: Clutter.ActorAlign.CENTER });
        this._layoutGrid();

        this._pinnedSection.add_child(this._pager);
        this._pinnedSection.add_child(this._dots);
        this._pinnedSection._delegate = this._reorder.areaDelegate;
    }

    _layoutGrid() {
        this._pageBoxes = [];
        const pageCount = Math.max(1, Math.ceil(this._order.length / PAGE_SIZE));
        for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
            const page = vbox(`spacing: ${PINNED_SPACING}px;`, { width: contentWidth() });
            const keys = this._order.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE);
            for (let start = 0; start < keys.length; start += COLUMNS) {
                const row = hbox(`spacing: ${PINNED_SPACING}px;`);
                keys.slice(start, start + COLUMNS).forEach(key => row.add_child(this._cells.get(key)));
                page.add_child(row);
            }
            this._pages.add_child(page);
            this._pageBoxes.push(page);
        }

        this._page = Math.min(this._page, pageCount - 1);
        this._pages.translation_x = -this._page * contentWidth();
        this._buildDots();
        this._syncRevealed();
    }

    _buildDots() {
        this._dots.destroy_all_children();
        this._dots.visible = this._pageBoxes.length > 1;
        this._dotButtons = this._pageBoxes.map((_page, index) => {
            const dot = new St.Button({
                style_class: 'dhruva-start-page-dot',
                can_focus: false,
                accessible_name: _('Page %d').format(index + 1),
                y_align: Clutter.ActorAlign.CENTER,
            });
            dot.connectObject('clicked', () => this._setPage(index), this);
            this._dots.add_child(dot);
            return dot;
        });
        this._syncDots();
    }

    _syncDots() {
        this._dotButtons.forEach((dot, index) => {
            dot.checked = index === this._page;
        });
    }

    _setPage(index) {
        const page = Math.max(0, Math.min(this._pageBoxes.length - 1, index));
        if (page === this._page) return false;
        this.reveal();

        const shift = (page - this._page) * contentWidth();
        this._page = page;
        this._pages.remove_transition('translation-x');
        this._pages.ease({ translation_x: -page * contentWidth(), duration: PAGE_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC });
        this._syncDots();
        this._reorder.shiftSlots(-shift, 0);
        return true;
    }

    _showPageOf(actor) {
        const index = this._pageBoxes.findIndex(page => page.contains(actor));
        if (index >= 0) this._setPage(index);
    }

    _onPagerScroll(event) {
        if (this._pageBoxes.length < 2) return Clutter.EVENT_PROPAGATE;

        const direction = event.get_scroll_direction();
        let step = 0;
        if (direction === Clutter.ScrollDirection.UP || direction === Clutter.ScrollDirection.LEFT) step = -1;
        else if (direction === Clutter.ScrollDirection.DOWN || direction === Clutter.ScrollDirection.RIGHT) step = 1;
        else if (direction === Clutter.ScrollDirection.SMOOTH) {
            const [dx, dy] = event.get_scroll_delta();
            this._wheelDelta += Math.abs(dx) > Math.abs(dy) ? dx : dy;
            const pending = Math.sign(this._wheelDelta);
            if (pending === 0) return Clutter.EVENT_STOP;
            if (!this._canMove(pending)) {
                this._wheelDelta = 0;
                return Clutter.EVENT_PROPAGATE;
            }
            if (Math.abs(this._wheelDelta) < 1) return Clutter.EVENT_STOP;
            step = pending;
            this._wheelDelta = 0;
        }

        if (step === 0 || !this._canMove(step)) return Clutter.EVENT_PROPAGATE;

        const now = GLib.get_monotonic_time() / 1000;
        if (now - this._lastFlip < WHEEL_COOLDOWN_MS) return Clutter.EVENT_STOP;
        if (this._setPage(this._page + step)) this._lastFlip = now;
        return Clutter.EVENT_STOP;
    }

    _canMove(step) {
        const target = this._page + step;
        return target >= 0 && target < this._pageBoxes.length;
    }

    _onDragMotion(x, y) {
        let step = 0;
        if (this._pageBoxes.length > 1) {
            const [pagerX, pagerY] = this._pager.get_transformed_position();
            const [width, height] = this._pager.get_transformed_size();
            if (y >= pagerY && y <= pagerY + height) {
                if (x < pagerX + PAGE_EDGE) step = -1;
                else if (x > pagerX + width - PAGE_EDGE) step = 1;
            }
        }
        if (step !== 0 && !this._canMove(step)) step = 0;
        if (step === this._dwellStep) return;

        this._cancelDwell();
        this._dwellStep = step;
        if (step === 0) return;

        this._dwellId = this._timers.addTimeout(GLib.PRIORITY_DEFAULT, PAGE_DWELL_MS, () => {
            this._dwellId = 0;
            this._dwellStep = 0;
            this._setPage(this._page + step);
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelDwell() {
        if (this._dwellId) this._timers.remove(this._dwellId);
        this._dwellId = 0;
        this._dwellStep = 0;
    }

    focusFirst() {
        const first = this._cells.get(this._order[this._page * PAGE_SIZE]);
        if (first) first.grab_key_focus();
        else this.actor.navigate_focus(null, St.DirectionType.TAB_FORWARD, false);
    }

    _runningDot(styleClass, opacity) {
        return new St.Widget({
            style_class: styleClass,
            opacity,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
    }

    _cell(key, icon, name, onClick) {
        const content = vbox('spacing: 6px;', { x_expand: true });
        const iconBox = vbox('spacing: 4px;', { x_align: Clutter.ActorAlign.CENTER });
        iconBox.add_child(icon);
        const dot = this._runningDot('dhruva-start-dot', 0);
        this._runningDots.set(key, dot);
        iconBox.add_child(dot);
        content.add_child(iconBox);
        content.add_child(label(name, 'dhruva-start-cell-label', { x_align: Clutter.ActorAlign.CENTER }));
        return animateIcon(button('dhruva-start-item', content, onClick, this, { width: CELL_WIDTH * Settings.uiScale }), icon, this);
    }

    _appCell(item) {
        const app = item.app;
        const icon = appIcon(app, ICON_SIZE);
        const cell = this._cell(item.key, icon, app.get_name(), () => this._menu.launchApp(app));
        onSecondaryClick(cell, (x, y) => this._menu.showContextMenu(this._menu.appMenuItems(app), x, y), this);
        this._makeDraggable(cell, item, icon);
        return cell;
    }

    _folderCell(item) {
        const icon = folderIcon(item.apps, ICON_SIZE);
        const cell = this._cell(item.key, icon, item.folder.name, () => this._menu.showFolder(item.key));
        onSecondaryClick(cell, (x, y) => this._menu.showContextMenu([
            { text: _('Open'), icon: 'folder-open-symbolic', run: () => this._menu.showFolder(item.key) },
            { text: _('Unpin from Start'), icon: 'view-pin-symbolic', run: () => this._menu.data.unpin(item.key) },
        ], x, y), this);
        this._makeDraggable(cell, item, icon);
        return cell;
    }

    _makeDraggable(cell, item, icon) {
        const dragActor = () => (item.app ? appIcon(item.app, ICON_SIZE) : folderIcon(item.apps, ICON_SIZE));
        this._reorder.makeDraggable(cell, item.key, dragActor, icon);
    }

    _canGroup(sourceKey, targetKey) {
        if (sourceKey.includes(':')) return false;
        return this._items.has(targetKey);
    }

    _group(sourceKey, targetKey) {
        const data = this._menu.data;
        if (this._items.get(targetKey).app) data.groupIntoFolder(targetKey, sourceKey);
        else data.addToFolder(targetKey, sourceKey);
    }

    _buildRecentApps(apps) {
        this._recentAppsSection.destroy_all_children();
        this._recentAppsSection.add_child(sectionHeader(_('Recent apps')));
        const grid = vbox(`spacing: ${CARD_SPACING}px;`);
        for (let start = 0; start < apps.length; start += RECENT_COLUMNS) {
            const row = hbox(`spacing: ${CARD_SPACING}px;`);
            apps.slice(start, start + RECENT_COLUMNS).forEach(app => row.add_child(this._recentAppCard(app)));
            grid.add_child(row);
        }
        this._recentAppsSection.add_child(grid);
    }

    _recentAppCard(app) {
        const windows = app.get_n_windows();
        const isRunning = windows > 0;

        const status = hbox('spacing: 6px;');
        if (isRunning) status.add_child(this._runningDot('dhruva-start-run-dot', 255));
        status.add_child(label(
            isRunning ? ngettext('%d window', '%d windows', windows).format(windows) : app.get_description() || _('Recently used'),
            'dhruva-start-meta',
            { y_align: Clutter.ActorAlign.CENTER }
        ));

        const text = vbox('spacing: 3px;', { x_expand: true, y_align: Clutter.ActorAlign.CENTER });
        text.add_child(label(app.get_name(), 'dhruva-start-title dhruva-start-card-title'));
        text.add_child(status);

        const content = rowContent();
        const icon = appIcon(app, RECENT_ICON_SIZE);
        icon.y_align = Clutter.ActorAlign.CENTER;
        content.add_child(icon);
        content.add_child(text);
        const card = animateIcon(button('dhruva-start-card', content, () => this._menu.launchApp(app), this, { width: RECENT_CARD_WIDTH * Settings.uiScale }), icon, this);
        onSecondaryClick(card, (x, y) => this._menu.showContextMenu(this._menu.appMenuItems(app), x, y), this);
        return card;
    }

    _loadContinue() {
        this._renderContinue(this._menu.data.recentFiles);
        this._menu.data.loadRecentFiles().then(files => {
            if (isActorAlive(this._continueSection)) this._renderContinue(files);
        });
    }

    _renderContinue(allFiles) {
        this._files = allFiles.slice(0, this._menu.data.recentFilesCount);
        this._continueSection.visible = this._files.length > 0;

        const wanted = new Set(this._files.map(fileKey));
        for (const [key, card] of this._fileCards) {
            if (wanted.has(key)) continue;
            this._fileCards.delete(key);
            card.destroy();
        }
        this._fillCards(CONTINUE_VISIBLE + 1);
        this._files.forEach(entry => {
            const card = this._fileCards.get(fileKey(entry));
            if (card) card._meta.text = this._fileMeta(entry);
        });

        if (this._fileCards.size === wanted.size || this._fillId) return;
        this._fillId = this._timers.addIdle(GLib.PRIORITY_LOW, () => {
            if (this._fillCards(CARD_BATCH)) return GLib.SOURCE_CONTINUE;
            this._fillId = 0;
            return GLib.SOURCE_REMOVE;
        });
    }

    _fillCards(limit) {
        let built = 0;
        for (let index = 0; index < this._files.length && built < limit; index++) {
            const entry = this._files[index];
            const key = fileKey(entry);
            if (!this._fileCards.has(key)) {
                const card = this._fileCard(entry);
                this._fileCards.set(key, card);
                this._fileRow.add_child(card);
                built++;
            }
            const card = this._fileCards.get(key);
            if (this._fileRow.get_child_at_index(index) !== card) this._fileRow.set_child_at_index(card, index);
        }
        this._syncRevealed();
        return built === limit;
    }

    _fileMeta(entry) {
        const type = this._fileType(entry);
        const time = relativeTime(entry.time);
        return type ? `${type} · ${time}` : time;
    }

    _fileType(entry) {
        if (entry.isDirectory) return _('Folder');
        const dot = entry.name.lastIndexOf('.');
        return dot > 0 ? entry.name.slice(dot + 1).toUpperCase() : '';
    }

    _fileCard(entry) {
        const name = label(entry.name, 'dhruva-start-title');
        const meta = label(this._fileMeta(entry), 'dhruva-start-meta');

        const caption = vbox('spacing: 2px; padding: 0 3px;');
        caption.add_child(name);
        caption.add_child(meta);

        const content = vbox('spacing: 8px;');
        content.add_child(thumbnail(entry, FILE_CARD_WIDTH - FILE_CARD_INSET, THUMB_HEIGHT, THUMB_RADIUS));
        content.add_child(caption);
        const card = button('dhruva-start-card dhruva-start-file-card', content, () => this._menu.openFile(entry), this, { width: FILE_CARD_WIDTH * Settings.uiScale });
        card._meta = meta;
        onSecondaryClick(card, (x, y) => this._menu.showContextMenu(this._menu.fileMenuItems(entry), x, y), this);
        return card;
    }

    _buildFooter() {
        const footer = hbox(`spacing: 8px; padding-top: 6px; margin-right: ${EDGE_PADDING}px;`);

        const user = AccountsService.UserManager.get_default().get_user(GLib.get_user_name());
        this._user = user;
        this._avatar = new UserWidget.Avatar(user, { styleClass: 'dhruva-start-avatar', iconSize: 36 });
        this._avatar.y_align = Clutter.ActorAlign.CENTER;
        this._userName = label('', 'dhruva-start-user', { y_align: Clutter.ActorAlign.CENTER, x_expand: true });

        const syncUser = () => {
            this._avatar.update();
            this._userName.text = user.get_real_name() || user.get_user_name() || GLib.get_user_name();
        };
        user.connectObject('notify::is-loaded', syncUser, 'changed', syncUser, this);
        syncUser();

        footer.add_child(this._avatar);
        footer.add_child(this._userName);
        footer.add_child(iconButton('emblem-system-symbolic', _('Settings'), () => this._menu.launchAppId(SETTINGS_APP_ID), this));
        footer.add_child(iconButton('system-lock-screen-symbolic', _('Lock'), () => this._runAction(() => this._systemActions.activateLockScreen()), this));
        const power = iconButton('system-shutdown-symbolic', _('Power Off / Log Out'), () => this._toggleSession(), this);
        power.add_style_class_name('dhruva-start-power');
        footer.add_child(power);
        return footer;
    }

    _sessionActions() {
        const actions = this._systemActions;
        const data = this._menu.data;
        return [
            [actions.can_switch_user, _('Switch User'), 'system-switch-user-symbolic', () => actions.activateSwitchUser()],
            [actions.can_suspend, _('Suspend'), 'media-playback-pause-symbolic', () => actions.activateSuspend()],
            [data.canHibernate, _('Hibernate'), 'document-save-symbolic', () => data.hibernate()],
            [actions.can_restart, _('Restart'), 'system-reboot-symbolic', () => actions.activateRestart()],
            [actions.can_power_off, _('Power Off'), 'system-shutdown-symbolic', () => actions.activatePowerOff()],
            [actions.can_logout, _('Log Out'), 'system-log-out-symbolic', () => actions.activateLogout()],
        ].filter(([isAvailable]) => isAvailable);
    }

    _toggleSession() {
        if (this._sessionRow.get_n_children() === 0) {
            this._sessionActions().forEach(([, text, icon, run]) => this._sessionRow.add_child(pillButton(text, icon, () => this._runAction(run), this)));
        }
        this._isSessionOpen = !this._isSessionOpen;
        const isOpening = this._isSessionOpen;
        const row = this._sessionRow;
        row.remove_all_transitions();
        if (!row.visible) {
            this.actor.set_height(this.actor.height);
            row.set({ visible: true, height: 0 });
        }
        row.ease({
            height: isOpening ? row.get_first_child().get_preferred_height(-1)[1] : 0,
            opacity: isOpening ? 255 : 0,
            duration: SESSION_MS,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            onComplete: () => {
                if (isOpening) return;
                row.hide();
                this.actor.set_height(-1);
            },
        });
        if (isOpening && isKeyboardEvent()) row.navigate_focus(null, St.DirectionType.TAB_FORWARD, false);
    }

    _runAction(run) {
        this._menu.close();
        run();
    }

    destroy() {
        this._timers.destroy();
        this._timers = null;
        this._reorder.destroy();
        if (this._user) this._user.disconnectObject(this);
        this._user = null;
        if (isActorAlive(this.actor)) this.actor.destroy();
        this.actor = null;
    }
}