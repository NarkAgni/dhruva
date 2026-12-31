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


import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { Settings } from '../../core/SettingsManager.js';
import { finishMinimizeEffect, finishRestoreEffect } from './WindowEffects.js';


const DEFAULT_TARGET_OFFSET = 0.20;

export class BaseDeformEffect extends Clutter.DeformEffect {
    static {
        GObject.registerClass(this);
    }

    _init(iconScreenPos, dockPos, isRestore = false) {
        super._init();
        this._iconScreenPos = { ...iconScreenPos };
        this._dockPos = dockPos || 'BOTTOM';
        this._isRestore = isRestore;
        this.progress = isRestore ? 1 : 0;
        this._ready = false;
        this._finished = false;
        this._iconTracker = null;
    }

    get isRestore() {
        return this._isRestore;
    }

    setIconTracker(tracker) {
        this._iconTracker = tracker;
    }

    _applyIconRect(rect) {
        this._iconScreenPos = { ...rect };
        this._icon = {
            x: rect.x - this._monitor.x,
            y: rect.y - this._monitor.y,
            w: rect.w,
            h: rect.h
        };
        this._buildTarget();
    }

    _syncIconFromTracker() {
        const rect = this._iconTracker();
        if (rect) this._applyIconRect(rect);
    }

    _getDuration() {
        const val = Settings.windowEffectSpeed;
        return (Number.isFinite(val) && val >= 50) ? val : 350;
    }

    _getTiles() {
        return [24, 24];
    }

    vfunc_set_actor(actor) {
        super.vfunc_set_actor(actor);
        if (!actor || this._ready) return;

        this._ready = true;
        const monitor = Main.layoutManager.monitors[actor.meta_window.get_monitor()];
        this._monitor = monitor;

        this._win = {
            x: actor.get_x() - monitor.x,
            y: actor.get_y() - monitor.y,
            w: actor.get_width(),
            h: actor.get_height()
        };

        this._applyIconRect(this._iconScreenPos);

        // An offscreen effect added before this one paints around it and keeps only
        // what falls inside the window's own box, so the window would vanish at its
        // edge instead of reaching the dock (Rounded Window Corners puts its effects
        // first on purpose). Those effects rest while this one runs, also when their
        // owner turns them back on, as it does when the window loses focus.
        this._restingEffects = actor.get_effects().filter(effect =>
            effect !== this && effect instanceof Clutter.OffscreenEffect && effect.enabled);
        for (const effect of this._restingEffects) {
            effect.enabled = false;
            effect.connectObject('notify::enabled', () => {
                if (effect.enabled) effect.enabled = false;
            }, this);
        }

        const [tilesX, tilesY] = this._getTiles();
        this.set_n_tiles(tilesX, tilesY);

        this._timeline = new Clutter.Timeline({
            actor,
            duration: this._getDuration()
        });

        this._timeline.connectObject(
            'new-frame', (tl) => {
                const currentActor = this.get_actor();
                if (!currentActor) {
                    this._finish();
                    return;
                }
                this._syncIconFromTracker();
                this._setProgress(tl.get_progress());
                const parent = currentActor.get_parent();
                if (parent) parent.queue_redraw();
                this.invalidate();
            },
            'completed', () => this._finish(),
            this
        );

        this._timeline.start();
        actor.connectObject('destroy', () => this._finish(), this);
    }

    _buildTarget() {
        let tgtX = this._iconScreenPos.x - this._monitor.x + this._iconScreenPos.w / 2;
        let tgtY = this._iconScreenPos.y - this._monitor.y + this._iconScreenPos.h / 2;

        if (this._dockPos === 'BOTTOM') {
            tgtY += this._iconScreenPos.h * DEFAULT_TARGET_OFFSET;
        } else if (this._dockPos === 'TOP') {
            tgtY -= this._iconScreenPos.h * DEFAULT_TARGET_OFFSET;
        } else if (this._dockPos === 'LEFT') {
            tgtX -= this._iconScreenPos.w * DEFAULT_TARGET_OFFSET;
        } else if (this._dockPos === 'RIGHT') {
            tgtX += this._iconScreenPos.w * DEFAULT_TARGET_OFFSET;
        }

        this._tgt = { x: tgtX, y: tgtY };
    }

    _setProgress(p) {
        this.progress = this._isRestore ? (1 - p) : p;
    }

    _finish() {
        if (!this._finished) {
            this._finished = true;

            if (this._timeline) {
                this._timeline.stop();
                this._timeline.disconnectObject(this);
                this._timeline = null;
            }

            const actor = this.get_actor();
            if (actor) {
                actor.disconnectObject(this);
                actor.remove_effect(this);
                for (const effect of this._restingEffects) {
                    effect.disconnectObject(this);
                    effect.enabled = true;
                }
                this._onDone(actor);
            }
        }
    }

    destroy() {
        this._finish();
    }

    _onDone(actor) {
        if (actor) {
            if (this._isRestore) {
                actor.show();
                actor.remove_all_transitions();
                finishRestoreEffect(actor);
            } else {
                actor.hide();
                actor.remove_all_transitions();
                finishMinimizeEffect(actor);
            }
        }
    }

    vfunc_paint_target(node, paintContext) {
        paintContext.get_framebuffer().clear4f(Cogl.BufferBit.DEPTH, 0, 0, 0, 0);
        this.get_pipeline().set_layer_filters(0, Cogl.PipelineFilter.LINEAR, Cogl.PipelineFilter.LINEAR);
        super.vfunc_paint_target(node, paintContext);
    }

    vfunc_deform_vertex(w, h, v) {
        if (!this._ready || this.progress <= 0) return;

        this._deform(v);
        v.x *= w / this._win.w;
        v.y *= h / this._win.h;
    }

    vfunc_modify_paint_volume() {
        return false;
    }
}