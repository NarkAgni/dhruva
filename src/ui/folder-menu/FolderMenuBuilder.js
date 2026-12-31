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
import cairo from 'gi://cairo';
import Pango from 'gi://Pango';
import Clutter from 'gi://Clutter';
import PangoCairo from 'gi://PangoCairo';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Slider } from 'resource:///org/gnome/shell/ui/slider.js';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

import { FolderGrid } from './FolderGrid.js';
import { EmojiPicker } from './EmojiPicker.js';
import { CrispLabel } from '../modules/music/CrispLabel.js';
import { setBoxVertical } from '../../core/Utils.js';
import { addSeparator } from '../context-menu/ContextMenuItems.js';
import { POPUP_COLUMNS } from '../shared/GridMotion.js';
import { ActionBar, setTileOpen } from '../shared/ActionBar.js';
import { iconConfigDir, setFolderIcon, pickIconImage } from './FolderIconFiles.js';


const EMOJI_TEXTURE_DIM = 256;
const SECTION_FADE_MS = 160;
const SLIDER_SAVE_DELAY_MS = 150;

const HEADER_ICON_SIZE = 16;
const SWATCH_SIZE = 22;

const DEFAULT_PLATE_COLOR = 'rgba(255, 255, 255, 0.65)';
const DEFAULT_PLATE_OPACITY = 130;
const MIN_PLATE_OPACITY = 0.1;
const DEFAULT_LETTER_SCALE = 0.44;
const MIN_LETTER_SCALE = 0.28;
const MAX_LETTER_SCALE = 0.54;

const ACCENT_COLORS = [
    { name: 'Default', hex: DEFAULT_PLATE_COLOR },
    { name: 'Blue', hex: '#3584e4' },
    { name: 'Green', hex: '#3a944a' },
    { name: 'Yellow', hex: '#e5a50a' },
    { name: 'Orange', hex: '#ed5b00' },
    { name: 'Red', hex: '#e01b24' },
    { name: 'Pink', hex: '#d56199' },
    { name: 'Teal', hex: '#2190a4' },
    { name: 'Purple', hex: '#9141ac' },
    { name: 'Slate', hex: '#627889' },
];

const LETTER_COLORS = [
    { name: 'White', hex: '#ffffff' },
    { name: 'Black', hex: '#111111' },
    { name: 'Yellow', hex: '#f6d32d' },
    { name: 'Green', hex: '#33d17a' },
    { name: 'Red', hex: '#e01b24' },
];


function symbolicIcon(iconName) {
    return new St.Icon({
        icon_name: iconName,
        icon_size: HEADER_ICON_SIZE,
        x_align: Clutter.ActorAlign.CENTER,
        y_align: Clutter.ActorAlign.CENTER,
        style: 'color: rgba(255,255,255,0.95);'
    });
}

function swatchStyle(color, isSelected) {
    const ring = isSelected ? '2px solid rgba(255,255,255,0.95)' : '1px solid rgba(255,255,255,0.18)';
    return `width: ${SWATCH_SIZE}px; height: ${SWATCH_SIZE}px; border-radius: ${SWATCH_SIZE / 2}px; ` +
        `background-color: ${color}; border: ${ring}; transition-duration: 120ms;`;
}

function renderEmojiToPng(emoji, destPath) {
    const surface = new cairo.ImageSurface(cairo.Format.ARGB32, EMOJI_TEXTURE_DIM, EMOJI_TEXTURE_DIM);
    const cr = new cairo.Context(surface);

    const layout = PangoCairo.create_layout(cr);
    layout.set_text(emoji, -1);
    layout.set_font_description(Pango.FontDescription.from_string('Noto Color Emoji 160'));

    const [width, height] = layout.get_pixel_size();
    cr.moveTo((EMOJI_TEXTURE_DIM - width) / 2, (EMOJI_TEXTURE_DIM - height) / 2);
    PangoCairo.show_layout(cr, layout);

    surface.writeToPNG(destPath);
    cr.$dispose();
}

export class FolderMenuBuilder {
    constructor(folderMenu) {
        this.folderMenu = folderMenu;
        this.dockUI = folderMenu.dockUI;
        this.folderData = folderMenu.folderData;
        this.panel = folderMenu.panel;
        this.timers = folderMenu.timers;
        this._saveSoonId = 0;
        this._connectedWidgets = [];
        this._sectionControls = [];
    }

    buildMenu() {
        this.panel.add_child(this._buildHeader());
        this.grid = new FolderGrid(this.folderMenu);
        this.panel.add_child(this.grid.actor);
        this._buildSections();
        addSeparator(this.panel);
        this._buildActions();
        this._syncActions();
    }

    _buildActions() {
        const bar = new ActionBar(this.panel, this.folderMenu.actor, { columns: POPUP_COLUMNS + 1, tileWidth: this.grid.cellWidth });
        bar.add(_('Rename'), _('Rename folder'), 'document-edit-symbolic', () => this._beginRename());
        this._plateTile = bar.add(_('Color'), _('Background color'), 'color-select-symbolic', () => this._toggleSection(this._plateSection));
        this._resetTile = bar.add(_('Reset'), _('Reset style'), 'edit-undo-symbolic', () => this._resetStyle());
        bar.add(_('Emoji'), _('Emoji icon'), 'face-smile-symbolic', () => this._pickEmojiIcon());
        bar.add(_('Image'), _('Custom image'), 'insert-image-symbolic', () => this._pickImageIcon());
        this._letterTile = bar.add(_('Letter'), _('Letter style'), 'folder-symbolic', () => this._openLetterStyle());
        bar.layout();
    }

    refresh() {
        this.folderData = this.folderMenu.folderData;
        this._nameLabel.text = this.folderData.name;
        this.grid.refresh();
    }

    _buildSections() {
        this._sections = [];
        this._plateSection = this._buildPlateSection();
        this._letterSection = this._buildLetterSection();
        this.panel.insert_child_at_index(this._plateSection, 2);
        this.panel.insert_child_at_index(this._letterSection, 3);
    }

    _clearSections() {
        this._sectionControls.forEach(control => control.disconnectObject(this));
        this._sectionControls = [];
        this._sections.forEach(section => section.destroy());
        this._sections = [];
    }

    _fadeIn(actor) {
        actor.opacity = 0;
        actor.visible = true;
        actor.ease({ opacity: 255, duration: SECTION_FADE_MS, mode: Clutter.AnimationMode.EASE_OUT_QUAD });
    }

    _buildHeader() {
        const header = new St.BoxLayout({
            x_align: Clutter.ActorAlign.CENTER,
            style: 'margin-bottom: 8px;'
        });
        setBoxVertical(header, true);

        const titleStack = new St.Widget({
            layout_manager: new Clutter.BinLayout(),
            x_align: Clutter.ActorAlign.CENTER,
            style: 'min-height: 32px;'
        });

        this._nameLabel = new CrispLabel({
            font_desc: 'Sans Bold 12',
            color: '#ffffff',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER
        });
        this._nameLabel.text = this.folderData.name;

        titleStack.add_child(this._nameLabel);
        titleStack.add_child(this._buildRenameRow());

        header.add_child(titleStack);
        return header;
    }

    _syncActions() {
        const icon = this.folderData.icon || 'folder';
        const isPlateHidden = icon === 'system-folder' || icon.startsWith('/') || icon.startsWith('file://');
        const { plateColor = DEFAULT_PLATE_COLOR, plateOpacity = DEFAULT_PLATE_OPACITY } = this.folderData;

        this._plateTile.visible = !isPlateHidden;
        this._resetTile.visible = isPlateHidden;
        this._plateResetBtn.visible = plateColor !== DEFAULT_PLATE_COLOR || plateOpacity !== DEFAULT_PLATE_OPACITY;
        setTileOpen(this._plateTile, this._plateSection.visible);
        setTileOpen(this._letterTile, this._letterSection.visible);
    }

    _buildRenameRow() {
        this._renameRow = new St.BoxLayout({ style: 'spacing: 6px;', visible: false, y_align: Clutter.ActorAlign.CENTER });
        setBoxVertical(this._renameRow, false);

        this._nameEntry = new St.Entry({
            hint_text: _('Folder name'),
            can_focus: true,
            style: 'font-size: 10.5pt; border-radius: 8px; padding: 4px 10px; color: white; ' +
                'background-color: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.25); width: 160px;'
        });

        this._saveBtn = new St.Button({
            child: symbolicIcon('object-select-symbolic'),
            style: 'background-color: rgba(46, 139, 87, 0.9); color: white; border-radius: 8px; padding: 6px;',
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: _('Save')
        });
        this._cancelBtn = new St.Button({
            child: symbolicIcon('window-close-symbolic'),
            style: 'background-color: rgba(255,255,255,0.08); border-radius: 8px; padding: 6px;',
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: _('Cancel')
        });

        this._saveBtn.connectObject('clicked', () => this._commitRename(), this);
        this._cancelBtn.connectObject('clicked', () => this._endRename(), this);
        this._connectedWidgets.push(this._saveBtn, this._cancelBtn);
        this._nameEntry.clutter_text.connectObject(
            'activate', () => this._commitRename(),
            'key-press-event', (_actor, event) => {
                if (event.get_key_symbol() !== Clutter.KEY_Escape) return Clutter.EVENT_PROPAGATE;
                this._endRename();
                return Clutter.EVENT_STOP;
            },
            this
        );

        this._renameRow.add_child(this._nameEntry);
        this._renameRow.add_child(this._saveBtn);
        this._renameRow.add_child(this._cancelBtn);
        return this._renameRow;
    }

    _beginRename() {
        this._nameEntry.text = this.folderData.name;
        this._nameLabel.visible = false;
        this._renameRow.visible = true;
        this._nameEntry.grab_key_focus();
        this._nameEntry.clutter_text.set_selection(0, -1);
    }

    _endRename() {
        this._renameRow.visible = false;
        this._nameLabel.visible = true;
        global.stage.set_key_focus(this.folderMenu.actor);
    }

    _commitRename() {
        const newName = this._nameEntry.get_text().trim();
        if (newName && newName !== this.folderData.name) {
            this.folderData.name = newName;
            this._nameLabel.text = newName;
            this.dockUI.folderManager.updateFolder(this.folderData.id, newName);
        }
        this._endRename();
    }

    _makeSection() {
        const section = new St.BoxLayout({
            x_align: Clutter.ActorAlign.CENTER,
            style: 'margin: 12px 0 4px 0; spacing: 10px;',
            visible: false
        });
        setBoxVertical(section, true);
        this._sections.push(section);
        return section;
    }

    _toggleSection(section) {
        const willOpen = !section.visible;
        this._sections.forEach(other => { other.visible = false; });
        if (willOpen) this._fadeIn(section);
        this._syncActions();
    }

    _buildSwatchRow(colors, selectedColor, onPick) {
        const row = new St.BoxLayout({ x_align: Clutter.ActorAlign.CENTER, style: 'spacing: 8px; padding: 4px 2px;' });
        setBoxVertical(row, false);

        const swatches = colors.map(color => {
            const swatch = new St.Button({
                style: swatchStyle(color.hex, color.hex === selectedColor),
                y_align: Clutter.ActorAlign.CENTER,
                accessible_name: color.name
            });
            swatch.connectObject('clicked', () => {
                swatches.forEach((other, i) => other.set_style(swatchStyle(colors[i].hex, other === swatch)));
                onPick(color.hex);
            }, this);
            this._sectionControls.push(swatch);
            row.add_child(swatch);
            return swatch;
        });
        return row;
    }

    _buildSlider(value, onChange) {
        const slider = new Slider(Math.max(0, Math.min(1, value)));
        slider.x_expand = true;
        slider.x_align = Clutter.ActorAlign.FILL;
        slider.y_align = Clutter.ActorAlign.CENTER;
        slider.connectObject('notify::value', () => onChange(slider.value), this);
        this._sectionControls.push(slider);
        return slider;
    }

    _buildPlateSection() {
        const section = this._makeSection();

        section.add_child(this._buildSwatchRow(ACCENT_COLORS, this.folderData.plateColor || DEFAULT_PLATE_COLOR, hex => {
            this.folderData.plateColor = hex;
            this._saveStyle();
        }));

        const opacity = this.folderData.plateOpacity !== undefined ? this.folderData.plateOpacity : DEFAULT_PLATE_OPACITY;
        const sliderRow = new St.BoxLayout({ x_expand: true, style: 'margin-top: 6px; padding: 0 2px; spacing: 8px;' });
        setBoxVertical(sliderRow, false);
        sliderRow.add_child(symbolicIcon('display-brightness-symbolic'));
        sliderRow.add_child(this._buildSlider(opacity / 255, value => {
            this.folderData.plateOpacity = Math.round(Math.max(MIN_PLATE_OPACITY, value) * 255);
            this._saveStyleSoon();
        }));
        this._plateResetBtn = new St.Button({
            child: symbolicIcon('edit-undo-symbolic'),
            style_class: 'dhruva-folder-reset',
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: _('Reset style')
        });
        this._plateResetBtn.connectObject('clicked', () => this._resetStyle(), this);
        this._sectionControls.push(this._plateResetBtn);
        sliderRow.add_child(this._plateResetBtn);
        section.add_child(sliderRow);

        return section;
    }

    _buildLetterSection() {
        const section = this._makeSection();

        section.add_child(this._buildSwatchRow(ACCENT_COLORS, this.folderData.folderTintColor || DEFAULT_PLATE_COLOR, hex => {
            this.folderData.folderTintColor = hex;
            this._saveStyle(true);
        }));

        const scale = this.folderData.letterScale !== undefined ? this.folderData.letterScale : DEFAULT_LETTER_SCALE;
        const sliderRow = new St.BoxLayout({ x_expand: true, style: 'margin-top: 6px; padding: 0 4px; spacing: 8px;' });
        setBoxVertical(sliderRow, false);
        sliderRow.add_child(new St.Label({
            text: 'A',
            style: 'font-weight: 800; font-size: 9.75pt; color: rgba(255,255,255,0.7);',
            y_align: Clutter.ActorAlign.CENTER
        }));
        sliderRow.add_child(this._buildSlider((scale - MIN_LETTER_SCALE) / (MAX_LETTER_SCALE - MIN_LETTER_SCALE), value => {
            this.folderData.letterScale = parseFloat((MIN_LETTER_SCALE + value * (MAX_LETTER_SCALE - MIN_LETTER_SCALE)).toFixed(2));
            this._saveStyleSoon();
        }));
        section.add_child(sliderRow);

        section.add_child(this._buildSwatchRow(LETTER_COLORS, this.folderData.letterColor || LETTER_COLORS[0].hex, hex => {
            this.folderData.letterColor = hex;
            this._saveStyle();
        }));

        return section;
    }

    _saveStyle(fullRender = false) {
        if (this._saveSoonId) {
            this.timers.remove(this._saveSoonId);
            this._saveSoonId = 0;
        }
        this.folderMenu.saveFolderState();
        if (fullRender) this.dockUI.queueRender('full', true);
        if (this.folderMenu.actor) this._syncActions();
    }

    savePending() {
        if (this._saveSoonId) this._saveStyle();
    }

    _saveStyleSoon() {
        if (this._saveSoonId) {
            this.timers.remove(this._saveSoonId);
            this._saveSoonId = 0;
        }
        this._saveSoonId = this.timers.addTimeout(GLib.PRIORITY_DEFAULT, SLIDER_SAVE_DELAY_MS, () => {
            this._saveSoonId = 0;
            this._saveStyle();
            return GLib.SOURCE_REMOVE;
        });
    }

    _setFolderIcon(icon) {
        setFolderIcon(this.dockUI, this.folderData.id, icon);
        this._syncActions();
    }

    _openLetterStyle() {
        this._toggleSection(this._letterSection);
        if (this._letterSection.visible && this.folderData.icon !== 'system-folder') this._setFolderIcon('system-folder');
    }

    _resetStyle() {
        delete this.folderData.folderTintColor;
        delete this.folderData.letterColor;
        delete this.folderData.letterScale;
        delete this.folderData.plateColor;
        delete this.folderData.plateOpacity;

        if (this._saveSoonId) {
            this.timers.remove(this._saveSoonId);
            this._saveSoonId = 0;
        }
        this._clearSections();
        this._buildSections();
        this._setFolderIcon('folder');
    }

    _pickImageIcon() {
        this.folderMenu.hide();
        if (!GLib.find_program_in_path('zenity')) {
            Main.notifyError('Dhruva', _('zenity is required for file selection dialogs.'));
            return;
        }

        const { dockUI, folderData } = this;
        pickIconImage(_('Select Custom Folder Icon'), (pickedPath, cancellable) => {
            const ext = pickedPath.split('.').pop().toLowerCase();
            const destPath = GLib.build_filenamev([iconConfigDir(dockUI), `folder_icon_${folderData.id}_${Date.now()}.${ext}`]);

            Gio.File.new_for_path(pickedPath).copy_async(Gio.File.new_for_path(destPath), Gio.FileCopyFlags.OVERWRITE, GLib.PRIORITY_DEFAULT, cancellable, null, (f, copyRes) => {
                try {
                    f.copy_finish(copyRes);
                } catch (err) {
                    if (!cancellable.is_cancelled()) console.error('[Dhruva] Folder icon copy failed:', err);
                    return;
                }
                setFolderIcon(dockUI, folderData.id, destPath);
            });
        });
    }

    _pickEmojiIcon() {
        this.showEmojiPicker(selectedEmoji => {
            const destPath = GLib.build_filenamev([iconConfigDir(this.dockUI), `emoji_${this.folderData.id}_${Date.now()}.png`]);
            renderEmojiToPng(selectedEmoji, destPath);
            this._setFolderIcon(destPath);
            this.folderMenu.hide();
        });
    }

    showEmojiPicker(onSelect) {
        if (this.folderMenu._emojiPicker) {
            this.folderMenu._emojiPicker.destroy();
            this.folderMenu._emojiPicker = null;
        }
        const picker = new EmojiPicker(this.folderMenu, onSelect);
        picker.show();
    }

    destroy() {
        if (this._saveSoonId) {
            this.timers.remove(this._saveSoonId);
            this._saveSoonId = 0;
        }

        this.grid.destroy();
        [...this._connectedWidgets, ...this._sectionControls].forEach(widget => widget.disconnectObject(this));
        this._connectedWidgets = [];
        this._sectionControls = [];
        this._nameEntry.clutter_text.disconnectObject(this);
    }
}
