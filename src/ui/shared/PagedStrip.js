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
import Pango from 'gi://Pango';
import Clutter from 'gi://Clutter';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

import { setBoxVertical } from '../../core/Utils.js';
import { Settings } from '../../core/SettingsManager.js';


const DOT_SIZE = 6;
const ACTIVE_DOT_WIDTH = 18;
const IDLE_DOT_OPACITY = 82;
const DOT_MS = 180;
const SCROLL_MS = 420;
const STEP_LOCK_MS = 260;
const SCROLL_PAUSE_MS = 300;
const TOUCHPAD_STEP = 4;

export class PagedStrip {
    constructor({ maxWidth, spacing, color }) {
        this._maxWidth = maxWidth;
        this._spacing = spacing;
        this._color = color;
        this._widths = new Map();
        this._page = 0;
        this._pageCount = 1;
        this._offsets = [0];
        this._scrollDelta = 0;
        this._lastScrollTime = 0;
        this._lastStepTime = 0;

        this.actor = new St.ScrollView({
            vscrollbar_policy: St.PolicyType.NEVER,
            hscrollbar_policy: St.PolicyType.EXTERNAL,
            enable_mouse_scrolling: false,
            style: `max-width: ${maxWidth}px;`
        });
        this.box = new St.BoxLayout({ style: `spacing: ${spacing}px;` });
        setBoxVertical(this.box, false);
        this.actor.add_child(this.box);

        this.dots = new St.BoxLayout({ style_class: 'dhruva-page-dots', x_align: Clutter.ActorAlign.CENTER, visible: false });
        setBoxVertical(this.dots, false);

        this._adjustment = this.actor.hadjustment;
        this._adjustment.connect('notify::value', () => this._syncPage());
        this.actor.connectObject('scroll-event', (_actor, event) => this._onScroll(event), this.actor);
        this.box.connectObject('child-removed', (_box, card) => {
            this._widths.delete(card);
            this._syncPageCount();
        }, this.actor);
    }

    addCard(card, width) {
        this._widths.set(card, width);
        this.box.add_child(card);
        this._syncPageCount();
    }

    _syncPageCount() {
        let end = 0;
        const starts = [...this._widths.values()].map(width => {
            const start = end;
            end += width + this._spacing;
            return start;
        });
        const max = Math.max(0, end - this._spacing - this._maxWidth);
        const lastPage = Math.max(0, starts.findIndex(start => start >= max));
        this._offsets = starts.length > 0 ? starts.slice(0, lastPage + 1) : [0];

        const count = lastPage + 1;
        if (count === this._pageCount) return;

        this._pageCount = count;
        this._page = Math.min(this._page, count - 1);
        this.dots.destroy_all_children();
        for (let page = 0; page < count; page++) this.dots.add_child(this._createDot(page));
        this.dots.visible = count > 1;
    }

    _createDot(page) {
        const isActive = page === this._page;
        const button = new St.Button({
            style_class: 'dhruva-page-dot',
            child: new St.Widget({
                style: `border-radius: ${DOT_SIZE / 2}px; background-color: ${this._color};`,
                width: (isActive ? ACTIVE_DOT_WIDTH : DOT_SIZE) * Settings.uiScale,
                height: DOT_SIZE * Settings.uiScale,
                opacity: isActive ? 255 : IDLE_DOT_OPACITY
            })
        });
        button.connectObject('clicked', () => this._scrollToPage(page), button);
        return button;
    }

    _maxValue() {
        return Math.max(0, this._adjustment.upper - this._adjustment.page_size);
    }

    _pageValue(page) {
        return Math.min(this._offsets[page] * Settings.uiScale, this._maxValue());
    }

    _scrollToPage(page) {
        const target = Math.max(0, Math.min(page, this._pageCount - 1));
        this._setPage(target);
        this._adjustment.ease(this._pageValue(target), { duration: SCROLL_MS, mode: Clutter.AnimationMode.EASE_OUT_CUBIC });
    }

    _setPage(page) {
        if (page === this._page) return;
        this._page = page;
        this.dots.get_children().forEach((button, index) => {
            const isActive = index === page;
            button.child.ease({
                width: (isActive ? ACTIVE_DOT_WIDTH : DOT_SIZE) * Settings.uiScale,
                opacity: isActive ? 255 : IDLE_DOT_OPACITY,
                duration: DOT_MS,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD
            });
        });
    }

    _syncPage() {
        if (this._adjustment.get_transition('value')) return;
        const distances = this._offsets.map((_offset, page) => Math.abs(this._pageValue(page) - this._adjustment.value));
        this._setPage(distances.indexOf(Math.min(...distances)));
    }

    _onScroll(event) {
        if (this._pageCount === 1) return Clutter.EVENT_PROPAGATE;
        if (event.get_flags() & Clutter.EventFlags.FLAG_POINTER_EMULATED) return Clutter.EVENT_STOP;

        const direction = event.get_scroll_direction();
        if (direction !== Clutter.ScrollDirection.SMOOTH) {
            const isBack = direction === Clutter.ScrollDirection.UP || direction === Clutter.ScrollDirection.LEFT;
            this._scrollBy(isBack ? -1 : 1, event.get_time());
            return Clutter.EVENT_STOP;
        }

        const [dx, dy] = event.get_scroll_delta();
        const delta = Math.abs(dy) > Math.abs(dx) ? dy : dx;
        const isWheel = event.get_scroll_source() === Clutter.ScrollSource.WHEEL;
        this._scrollBy(isWheel ? delta : delta / TOUCHPAD_STEP, event.get_time());
        return Clutter.EVENT_STOP;
    }

    _scrollBy(delta, time) {
        if (time - this._lastScrollTime > SCROLL_PAUSE_MS || this._scrollDelta * delta < 0) this._scrollDelta = 0;
        this._lastScrollTime = time;
        this._scrollDelta += delta;
        if (time - this._lastStepTime < STEP_LOCK_MS || Math.abs(this._scrollDelta) < 0.99) return;

        this._scrollToPage(this._page + Math.sign(this._scrollDelta));
        this._lastStepTime = time;
        this._scrollDelta = 0;
    }
}

export function createCardTitle(win) {
    const label = new St.Label({
        text: win.get_title() || _('Window'),
        style_class: 'dhruva-card-title',
        x_expand: true,
        y_expand: true,
        x_align: Clutter.ActorAlign.FILL,
        y_align: Clutter.ActorAlign.END,
        natural_width: 1
    });
    label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return label;
}

function createNewWindowCard(color, onClick) {
    const button = new St.Button({
        style_class: 'dhruva-new-window-card',
        y_expand: true,
        accessible_name: _('New Window'),
        child: new St.Icon({ icon_name: 'list-add-symbolic', style_class: 'dhruva-new-window-icon', style: `color: ${color};` })
    });
    button.connectObject('clicked', onClick, button);
    return button;
}

export function addPreviewRow(container, strip, app, color, closePopup) {
    const row = new St.BoxLayout({ style_class: 'dhruva-preview-row', x_align: Clutter.ActorAlign.CENTER });
    setBoxVertical(row, false);
    row.add_child(strip.actor);
    if (Settings.showNewWindowCard && app.can_open_new_window && app.can_open_new_window()) {
        row.add_child(createNewWindowCard(color, () => {
            closePopup();
            app.open_new_window(-1);
        }));
    }
    container.add_child(row);
    container.add_child(strip.dots);
}
