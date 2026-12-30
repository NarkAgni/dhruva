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
import cairo from 'gi://cairo';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

import { BlurPanel } from '../blur/BlurPanel.js';
import { traceMenuPath } from '../shared/MenuShape.js';
import { Settings } from '../../core/SettingsManager.js';
import { isWindowMaximized, toggleWindowMaximized } from '../../core/Compat.js';
import WorkspaceFilter, { filterTaskbarWindows } from '../../core/WorkspaceFilter.js';
import { StageFrameWatcher } from '../../core/FrameTicker.js';
import { TimeoutTracker } from '../../core/TimeoutTracker.js';
import { isPointerWithinDockBounds } from './MagnifierMath.js';
import { createWindowControl } from '../context-menu/ContextMenuItems.js';
import { compareWindowOrder } from '../dock/WindowOrder.js';
import { resolveTooltipColors } from '../dock/DockThemeResolver.js';
import { animateMinimize, animateRestore } from '../effects/WindowEffects.js';
import { isActorAlive, setBoxVertical, getBoxVertical, hexToRgba } from '../../core/Utils.js';
import { hideTooltip, isInsideTooltip, isPointerInDockTooltipBridge } from './MagnifierTooltip.js';


const ARROW_HEIGHT = 12;
const ARROW_WIDTH = 24;
const CORNER_RADIUS = 18;
const MIN_ARROW_PADDING = 18;

function parseRgba(str) {
    const m = (str || '').match(/[\d.]+/g);
    return m ? m.map(Number) : [0, 0, 0, 0];
}

export function createTooltipActor(dockActor, settings) {
    const tooltip = new St.Widget({
        layout_manager: new Clutter.BinLayout(),
        visible: false,
        opacity: 0,
        reactive: true,
        track_hover: true,
        style: 'background-color: transparent;'
    });
    const tooltipBg = new St.DrawingArea({ x_expand: true, y_expand: true, style: 'background-color: transparent;' });
    const tooltipBox = new St.BoxLayout({
        style_class: 'dhruva-tooltip',
        style: 'background-color: transparent; border: none; box-shadow: none;'
    });
    setBoxVertical(tooltipBox, true);
    tooltip.add_child(tooltipBg);
    tooltip.add_child(tooltipBox);

    if (dockActor) {
        tooltip.connectObject('leave-event', () => {
            if (!dockActor._magTimers) dockActor._magTimers = new TimeoutTracker();
            if (dockActor._tooltipLeaveIdleId) {
                dockActor._magTimers.remove(dockActor._tooltipLeaveIdleId);
                dockActor._tooltipLeaveIdleId = 0;
            }
            dockActor._tooltipLeaveIdleId = dockActor._magTimers.addIdle(GLib.PRIORITY_DEFAULT_IDLE, () => {
                dockActor._tooltipLeaveIdleId = 0;
                if (!isActorAlive(dockActor) || !dockActor._magTooltip || !dockActor._magTooltip.visible) {
                    return GLib.SOURCE_REMOVE;
                }
                const [cx, cy] = global.get_pointer();
                const isVertical = dockActor.boxActor ? getBoxVertical(dockActor.boxActor) : false;
                const onDock = isPointerWithinDockBounds(dockActor, cx, cy, isVertical, settings);
                const inBridge = isPointerInDockTooltipBridge(dockActor, cx, cy, settings);
                const inTip = isInsideTooltip(dockActor, cx, cy, 6);

                if (!onDock && !inBridge && !inTip) {
                    hideTooltip(dockActor);
                }
                return GLib.SOURCE_REMOVE;
            });
            return Clutter.EVENT_PROPAGATE;
        }, tooltip);
    }

    return { tooltip, tooltipBg, tooltipBox };
}

function applyTooltipCairoDrawing(tooltipBg, settings) {
    if (tooltipBg._repaintConnected) return;
    tooltipBg._repaintConnected = true;

    tooltipBg.connectObject('repaint', (area) => {
        const dockPos = Settings.dockPosition || 'BOTTOM';
        const cr = area.get_context();
        const [fullW, fullH] = area.get_surface_size();
        const sw = area._sWidth || 1;
        const half = sw / 2;
        const w = fullW - sw;
        const h = fullH - sw;

        const ax = (area._arrowCenter || fullW / 2) - half;
        const ay = (area._arrowCenter || fullH / 2) - half;

        cr.save();
        cr.setOperator(cairo.Operator.CLEAR);
        cr.paint();
        cr.restore();

        cr.translate(half, half);
        traceMenuPath(cr, w, h, CORNER_RADIUS, ARROW_HEIGHT, ARROW_WIDTH, dockPos, ax, ay);

        const [br, bg, bb, ba] = parseRgba(area._bgRgba);
        if (ba > 0) {
            cr.setSourceRGBA(br / 255, bg / 255, bb / 255, ba);
            cr.fillPreserve();
        }

        const [sr, sg, sb, sa] = parseRgba(area._strokeRgba);
        cr.setSourceRGBA(sr / 255, sg / 255, sb / 255, Math.max(0.20, sa));
        cr.setLineWidth(sw);
        cr.setLineJoin(cairo.LineJoin.ROUND);
        cr.stroke();

        cr.$dispose();
    }, tooltipBg);
}

export function populateTooltipContent(dockActor, btn, appName, settings) {
    dockActor._magTooltipBox.destroy_all_children();

    const isBlur = Settings.blurEnabled;
    const tFg = dockActor._tooltipFg || '#ffffff';
    const sWidth = Math.max(1, Settings.strokeWidth || 1);
    const sOpacity = (Settings.strokeOpacity || 20) / 100.0;
    const sColor = Settings.strokeColor || '#ffffff';
    const dockPos = Settings.dockPosition || 'BOTTOM';

    if (isBlur) {
        const basePad = 2;
        const insets = { top: basePad, bottom: basePad, left: basePad, right: basePad };

        if (!dockActor._magTooltipBlur) {
            dockActor._magTooltipBlur = new BlurPanel(
                dockActor._magTooltip,
                settings,
                CORNER_RADIUS - basePad,
                dockActor._magTooltip,
                insets
            );
            dockActor._magTooltipBlur.basePad = basePad;
            dockActor._magTooltipBlur.contentActor = dockActor._magTooltipBox;
        } else {
            dockActor._magTooltipBlur.basePad = basePad;
            dockActor._magTooltipBlur.contentActor = dockActor._magTooltipBox;
            dockActor._magTooltipBlur.setCustomInsets(insets);
        }
    } else if (dockActor._magTooltipBlur) {
        dockActor._magTooltipBlur.destroy();
        dockActor._magTooltipBlur = null;
    }

    let bgRgba = 'rgba(20, 20, 22, 0.92)';
    if (isBlur) {
        bgRgba = 'rgba(0, 0, 0, 0)';
    } else {
        const themeId = Settings.dockTheme || 'default';
        const tBg = dockActor._tooltipBg || '';

        let match = tBg.match(/background-gradient-start:\s*([^;]+)/i);
        if (!match) match = tBg.match(/background-color:\s*([^;]+)/i);

        if (match && match[1] && match[1].trim() !== 'rgba(0, 0, 0, 0)' && match[1].trim() !== 'transparent') {
            bgRgba = match[1].trim();
        } else if (dockActor._dockUI) {
            const resolved = resolveTooltipColors(dockActor._dockUI, themeId);
            if (resolved && resolved.css) {
                let m = resolved.css.match(/background-gradient-start:\s*([^;]+)/i);
                if (!m) m = resolved.css.match(/background-color:\s*([^;]+)/i);
                if (m && m[1]) bgRgba = m[1].trim();
            }
        }
    }

    const strokeRgba = hexToRgba(sColor, sOpacity);

    dockActor._magTooltipBg._bgRgba = bgRgba;
    dockActor._magTooltipBg._strokeRgba = strokeRgba;
    dockActor._magTooltipBg._sWidth = sWidth * Settings.uiScale;
    applyTooltipCairoDrawing(dockActor._magTooltipBg, settings);

    let padBottom = 12;
    let padTop = 12;
    let padLeft = 14;
    let padRight = 14;
    if (dockPos === 'BOTTOM') padBottom += ARROW_HEIGHT;
    else if (dockPos === 'TOP') padTop += ARROW_HEIGHT;
    else if (dockPos === 'LEFT') padLeft += ARROW_HEIGHT;
    else if (dockPos === 'RIGHT') padRight += ARROW_HEIGHT;

    dockActor._magTooltipBox.set_style(`color: ${tFg}; padding: ${padTop}px ${padRight}px ${padBottom}px ${padLeft}px; background-color: transparent; border: none; box-shadow: none;`);
    const titleLbl = new St.Label({ text: appName, style: `font-weight: bold; text-align: center; color: ${tFg};` });
    dockActor._magTooltipBox.add_child(titleLbl);

    let windows = [];
    if (btn._delegate && btn._delegate.app && btn._delegate.app.get_windows) {
        windows = filterTaskbarWindows(btn._delegate.app.get_windows() || []);

        if (windows.length > 0) {
            if (Settings.isolateMonitors && dockActor._dockUI) {
                const currentMonitorIndex = dockActor._dockUI.monitorManager.getCurrentMonitor().index;
                windows = windows.filter(w => w && w.get_monitor && w.get_monitor() === currentMonitorIndex);
            }
            windows = WorkspaceFilter.filterWindows(windows);
        }
    }

    if (windows.length > 0) {
        const thumbBox = new St.BoxLayout({ style: 'spacing: 12px; margin-top: 10px;' });
        setBoxVertical(thumbBox, false);
        const customSize = Settings.contextMenuSize || 200;

        const dotStyle = (Settings.indicatorStyle || 'dot') === 'dot';
        if (dotStyle) windows.sort(compareWindowOrder);

        windows.forEach(win => {
            const thumbContainer = new St.Widget({ layout_manager: new Clutter.BinLayout(), reactive: true });
            const thumbBtn = new St.Button({
                reactive: true,
                x_expand: true,
                y_expand: true,
                style_class: 'context-menu-thumb-btn',
                style: 'border-radius: 8px; background-color: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08); transition-duration: 150ms;'
            });

            const compPrivate = win.get_compositor_private();
            if (compPrivate) {
                const clone = new Clutter.Clone({ source: compPrivate, reactive: false });
                const rect = win.get_frame_rect();
                const w = Math.max(1, rect.width || 1);
                const h = Math.max(1, rect.height || 1);
                let thumbW = customSize;
                let thumbH = (h / w) * thumbW;
                if (thumbH > customSize * 0.8) {
                    thumbH = customSize * 0.8;
                    thumbW = (w / h) * thumbH;
                }
                clone.set_size(thumbW * Settings.uiScale, thumbH * Settings.uiScale);
                thumbBtn.set_child(new St.Bin({ child: clone, style: 'border-radius: 6px; overflow: hidden;' }));
            } else {
                thumbBtn.set_size(customSize * Settings.uiScale, customSize * 0.6 * Settings.uiScale);
            }

            let winTitleText = win.get_title() || _('Window');
            if (winTitleText.length > 20) winTitleText = `${winTitleText.substring(0, 18)}...`;
            const winTitleLbl = new St.Label({ text: winTitleText, style_class: 'context-menu-thumb-title', reactive: false });
            const labelBin = new St.Bin({
                child: winTitleLbl,
                x_align: Clutter.ActorAlign.FILL,
                y_align: Clutter.ActorAlign.END,
                x_expand: true,
                y_expand: true,
                style_class: 'context-menu-thumb-title-bin'
            });

            const controlsBox = new St.BoxLayout({
                opacity: 0,
                reactive: true,
                style_class: 'context-menu-controls-box',
                style: 'spacing: 4px; padding: 6px;'
            });
            setBoxVertical(controlsBox, false);
            
            if (!win.minimized) {
                controlsBox.add_child(createWindowControl('window-minimize-symbolic', '255, 189, 46', () => {
                    hideTooltip(dockActor);
                    animateMinimize(win, btn, Settings.dockPosition || 'BOTTOM');
                }, thumbContainer));
            }

            const isMaximized = isWindowMaximized(win);
            const maxIcon = win.minimized ? 'view-fullscreen-symbolic' : (isMaximized ? 'window-restore-symbolic' : 'window-maximize-symbolic');
            controlsBox.add_child(createWindowControl(maxIcon, '40, 201, 64', () => {
                Main.activateWindow(win);
                hideTooltip(dockActor);
                if (win.minimized) animateRestore(win, btn, Settings.dockPosition || 'BOTTOM');
                else toggleWindowMaximized(win);
            }, thumbContainer));

            let isLeaving = false;
            const removeCard = () => {
                if (isLeaving) return;
                isLeaving = true;
                const parentBox = thumbContainer.get_parent();

                thumbContainer.ease({
                    scale_x: 0,
                    scale_y: 0,
                    opacity: 0,
                    duration: 150,
                    onComplete: () => {
                        if (thumbContainer) thumbContainer.destroy();
                        if (parentBox && parentBox.get_children().length === 0) hideTooltip(dockActor);
                        else dockActor._lastTooltipState = null;
                    }
                });
                if (dockActor._magPeekManager) dockActor._magPeekManager.stopPeek();
            };
            const handleClose = () => {
                win.delete(global.get_current_time());
                removeCard();
            };
            win.connectObject('unmanaged', removeCard, thumbContainer);

            const closeBtn = createWindowControl('window-close-symbolic', '255, 59, 48', handleClose, thumbContainer);
            controlsBox.add_child(closeBtn);

            const controlsBin = new St.Bin({
                child: controlsBox,
                x_align: Clutter.ActorAlign.END,
                y_align: Clutter.ActorAlign.START,
                x_expand: true,
                y_expand: true
            });

            thumbContainer.add_child(thumbBtn);
            if (dotStyle) {
                // Shade the live clone without intercepting clicks or tinting the
                // title and window controls. Hover and keyboard focus are separate.
                const shade = new St.Widget({
                    style_class: 'dhruva-preview-focus',
                    reactive: false,
                    x_expand: true,
                    y_expand: true,
                });
                thumbContainer.add_child(shade);
                const syncFocus = () => {
                    shade.visible = win === global.display.get_focus_window();
                };
                global.display.connectObject('notify::focus-window', syncFocus, shade);
                syncFocus();
            }
            thumbContainer.add_child(labelBin);
            thumbContainer.add_child(controlsBin);

            thumbContainer.connectObject('enter-event', () => {
                thumbBtn.set_style('border-radius: 10px; background-color: rgba(255,255,255,0.15); border: 1px solid rgba(255,255,255,0.6); ' +
                    'transition-duration: 150ms; box-shadow: 0 4px 12px rgba(0,0,0,0.4);');
                controlsBox.ease({ opacity: 255, duration: 200, mode: Clutter.AnimationMode.EASE_OUT_BACK });
                winTitleLbl.ease({ opacity: 0, duration: 150 });
                if (dockActor._magPeekManager) dockActor._magPeekManager.startPeek(win);
                return Clutter.EVENT_PROPAGATE;
            }, thumbContainer);

            thumbContainer.connectObject('leave-event', () => {
                thumbBtn.set_style('border-radius: 8px; background-color: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.08); transition-duration: 150ms;');
                controlsBox.ease({ opacity: 0, duration: 150, mode: Clutter.AnimationMode.EASE_IN_QUAD });
                winTitleLbl.ease({ opacity: 255, duration: 150 });
                if (dockActor._magPeekManager) dockActor._magPeekManager.stopPeek();
                return Clutter.EVENT_PROPAGATE;
            }, thumbContainer);

            thumbBtn.connectObject('clicked', () => {
                if (win.minimized) animateRestore(win, btn, Settings.dockPosition || 'BOTTOM');
                Main.activateWindow(win);
                hideTooltip(dockActor);
            }, thumbBtn);

            thumbBtn.connectObject('button-press-event', (_a, event) => (event.get_button() === 2 ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE), thumbBtn);
            thumbBtn.connectObject('button-release-event', (_a, event) => {
                if (event.get_button() === 2) {
                    handleClose();
                    return Clutter.EVENT_STOP;
                }
                return Clutter.EVENT_PROPAGATE;
            }, thumbBtn);

            thumbBox.add_child(thumbContainer);
        });

        if (windows.length > 2) {
            const scroll = new St.ScrollView({
                vscrollbar_policy: St.PolicyType.NEVER,
                hscrollbar_policy: St.PolicyType.AUTOMATIC,
                enable_mouse_scrolling: true,
                style: `max-width: ${(customSize * 2.5) + 20}px;`
            });
            scroll.connectObject('scroll-event', (_actor, event) => {
                let dx = 0;
                let dy = 0;
                const dir = event.get_scroll_direction();
                if (dir === Clutter.ScrollDirection.SMOOTH) [dx, dy] = event.get_scroll_delta();
                else if (dir === Clutter.ScrollDirection.UP) dy = -1;
                else if (dir === Clutter.ScrollDirection.DOWN) dy = 1;
                else if (dir === Clutter.ScrollDirection.LEFT) dx = -1;
                else if (dir === Clutter.ScrollDirection.RIGHT) dx = 1;
                if (Math.abs(dy) > Math.abs(dx) && dy !== 0) {
                    dx = dy;
                    dy = 0;
                }
                if (dx !== 0) {
                    const adj = scroll.get_hadjustment ? scroll.get_hadjustment() : scroll.get_hscroll_bar().get_adjustment();
                    if (adj) {
                        const step = dir === Clutter.ScrollDirection.SMOOTH ? dx * 40 : dx * 50;
                        const newVal = adj.get_value() + step;
                        const min = adj.get_lower();
                        const max = adj.get_upper() - adj.get_page_size();
                        adj.set_value(Math.max(min, Math.min(newVal, max)));
                        return Clutter.EVENT_STOP;
                    }
                }
                return Clutter.EVENT_PROPAGATE;
            }, scroll);
            scroll.add_child(thumbBox);
            dockActor._magTooltipBox.add_child(scroll);
        } else {
            dockActor._magTooltipBox.add_child(thumbBox);
        }
    }

    dockActor._lastTooltipState = null;

    if (!dockActor._tooltipDestroyHooked && dockActor._magTooltip) {
        dockActor._tooltipDestroyHooked = true;
        dockActor.connectObject('destroy', () => {
            if (dockActor._tooltipLeaveIdleId && dockActor._magTimers) {
                dockActor._magTimers.remove(dockActor._tooltipLeaveIdleId);
                dockActor._tooltipLeaveIdleId = 0;
            }
            if (dockActor._tooltipTicker) {
                dockActor._tooltipTicker.destroy();
                dockActor._tooltipTicker = null;
            }
            if (dockActor._magTooltipBlur) {
                dockActor._magTooltipBlur.destroy();
                dockActor._magTooltipBlur = null;
            }
        }, dockActor._magTooltip);
    }
    
    const trackPos = () => {
        if (!isActorAlive(dockActor) || !isActorAlive(dockActor._magTooltip) || !dockActor._magTooltip.visible) return false;

        if (!isActorAlive(btn) || !btn.get_parent()) {
            if (dockActor.boxActor) {
                const newBtn = dockActor.boxActor.get_children().find(c => c._delegate && c._delegate.app && c._delegate.app.get_name() === appName);
                if (newBtn) {
                    btn = newBtn; 
                } else {
                    hideTooltip(dockActor);
                    return false;
                }
            } else {
                hideTooltip(dockActor);
                return false;
            }
        }

        const [, tw] = dockActor._magTooltipBox.get_preferred_width(-1);
        const [, th] = dockActor._magTooltipBox.get_preferred_height(-1);

        const [bx, by] = btn.get_transformed_position();
        const [bw, bh] = btn.get_transformed_size();

        if (Number.isNaN(bx) || Number.isNaN(by) || bw <= 0 || (bx === 0 && by === 0 && !btn.get_parent())) return true;

        const last = dockActor._lastTooltipState;
        if (last && last.bx === bx && last.by === by && last.bw === bw && last.tw === tw && last.th === th) return true;
        if (last) {
            last.bx = bx;
            last.by = by;
            last.bw = bw;
            last.tw = tw;
            last.th = th;
        } else {
            dockActor._lastTooltipState = { bx, by, bw, tw, th };
        }

        const dockPosStr = Settings.dockPosition || 'BOTTOM';
        const btnClassStr = btn.get_style_class_name ? btn.get_style_class_name() : (btn.style_class || '');
        const gapAmt = (btnClassStr.includes('clock-module') || appName === 'Date & Time' ? 24 : 22) * Settings.uiScale;

        let tx = 0;
        let ty = 0;
        const iconCenterX = bx + bw / 2;
        const iconCenterY = by + bh / 2;

        if (dockPosStr === 'BOTTOM') { tx = iconCenterX - tw / 2; ty = by - th - gapAmt; }
        else if (dockPosStr === 'TOP') { tx = iconCenterX - tw / 2; ty = by + bh + gapAmt; }
        else if (dockPosStr === 'LEFT') { tx = bx + bw + gapAmt; ty = iconCenterY - th / 2; }
        else if (dockPosStr === 'RIGHT') { tx = bx - tw - gapAmt; ty = iconCenterY - th / 2; }

        if (tx < 10) tx = 10;
        if (tx + tw > global.stage.width - 10) tx = global.stage.width - tw - 10;
        if (ty < 10) ty = 10;
        if (ty + th > global.stage.height - 10) ty = global.stage.height - th - 10;

        const arrowPadding = MIN_ARROW_PADDING * Settings.uiScale;
        const arrowCenter = (dockPosStr === 'BOTTOM' || dockPosStr === 'TOP')
            ? Math.round(Math.max(arrowPadding, Math.min(iconCenterX - tx, tw - arrowPadding)))
            : Math.round(Math.max(arrowPadding, Math.min(iconCenterY - ty, th - arrowPadding)));

        if (dockActor._tooltipJustShown) {
            dockActor._tooltipJustShown = false;
            dockActor._magTooltip.set_position(tx, ty);
            dockActor._magTooltip.set_size(tw, th);
        } else {
            dockActor._magTooltip.ease({ x: tx, y: ty, width: tw, height: th, duration: 100, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
        }
        if (dockActor._magTooltipBg._arrowCenter !== arrowCenter) {
            dockActor._magTooltipBg._arrowCenter = arrowCenter;
            dockActor._magTooltipBg.queue_repaint();
        }

        if (dockActor._magTooltipBlur) {
            const blur = dockActor._magTooltipBlur;
            const basePad = blur.basePad;
            blur.setCustomInsets({ top: basePad, bottom: basePad, left: basePad, right: basePad });
            blur.setArrow({ side: dockPosStr, center: dockActor._magTooltipBg._arrowCenter, width: ARROW_WIDTH, height: ARROW_HEIGHT });
            blur.syncGeometry();
        }
        
        return true;
    };

    if (dockActor._tooltipTicker) dockActor._tooltipTicker.setCallback(trackPos);
    else dockActor._tooltipTicker = new StageFrameWatcher(trackPos);
    dockActor._tooltipTicker.start();
}

export function resumeTooltipTracking(dockActor) {
    if (dockActor._tooltipTicker) dockActor._tooltipTicker.start();
}