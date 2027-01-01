## [5.4.1] - 31-12-2026

### Improved
* **Music Pill (#130):** A ring around the cover shows how far the song has played, and each line of the lyrics fills with colour as it is sung. The pill has more room inside the same dock height, so Japanese, Hindi and other scripts are no longer cut. If you already used the pill, pick Around the Artwork under Track Progress to get the ring.
* **Lyrics (#129):** Songs played from video sites now find the right lyrics much more often.
* **Sharper Icons (#173):** App icons stay sharp while they are zoomed.

### Fixed
* **Dock Missing After Fullscreen (#185):** The dock could stay hidden after you switched away from a fullscreen window. It comes back now.
* **Tray Pins Lost After a Restart (#157):** Apps you moved between the tray and the panel went back when the app or the session restarted. They stay where you put them.
* **Missing Tray Icons (#192, #195):** Some app icons and the keyboard layout indicator did not show up in panel mode.
* **Favourites Out of Step (#183):** Apps pinned, removed or moved in GNOME now change on the dock right away.
* **Several Monitors (#134):** Minimize effects go to the dock on the window's own monitor, and each dock lists only the apps open on its monitor.
* **Minimize Effects with Other Extensions (#127):** Windows stopped short of their icon when another extension also changed the window. They reach it now.
* **Volume Stuck While Scrolling (#174):** Scrolling on the Music Pill now starts from the real volume of the player.

## [5.4.0] - 31-12-2026

### New
* **New Window Button (#193):** The window previews end with a "+" card that opens another window of the app. You can turn it off in the settings.

new-window-button.gif

* **Tray:** The tray now shows two areas, the tray and the panel. Drag any applet from one to the other, or straight onto the dock, and change the order the same way. Wide applets such as weather or system monitors can be moved too.

tray.gif

### Improved
* **Window Previews:** Page dots replace the scroll bar when an app has many windows, and long window titles fade out instead of being cut.

window-previews.gif

* **Right-click Menu:** The actions are now a compact row of icons below the window previews. Hover an icon to read its full name.

right-click-menu.gif

* **Overflow Menu:** Apps that do not fit on the dock are now sorted into Running and Pinned, with larger icons and names on hover.

overflow-menu.gif

* **Folders:** Folder popups have larger icons and the same row of actions as the right-click menu.
* **Tray Reset:** The reset button moved out of the tray. You can find it in the settings under Panel as Tidy Up Tray.
* **Translations:** All seven languages cover the new menus.

### Fixed
* **Crash When an Applet Disappears:** GNOME Shell could crash when an applet on the panel went away, for example when its extension was turned off or updated.
* **Running Apps in the Overflow Menu:** Apps inside the menu did not show that they were opened or closed until the dock was redrawn.

## [5.3.14] - 31-12-2026

### Fixed
* **Icons and Folders Moving Back (#188):** Folders could jump to the end of the dock after a login, and an app could lose its place while it was being updated. The dock now keeps the order you set.
* **Errors in the Log on Older GNOME Versions (#189):** Redrawing the dock filled the log with "No signal connection found" errors. The log stays clean now.
* **Click Area with Auto-hide on X11 (#190):** The area that takes clicks stayed behind when the dock slid in or out. It now moves together with the dock.

## [5.3.13] - 29-12-2026

### Fixed
* **Dhruva Not Loading:** The source of versions 5.3.8 to 5.3.12 was missing one part of a change, so the extension could not start. It is complete now.
* **Presets Page:** The page now also fits in a small settings window.

## [5.3.12] - 29-12-2026

### Fixed
* **Wrong Album Art:** Online covers with the same file name could show the picture of another album. Quick track changes also no longer mix up covers, colors and lyrics.
* **Settings Window:** The Panel tab has its icon back, the Presets page fits in a small window, and the music pill no longer covers icons in the preset preview.

## [5.3.11] - 29-12-2026

### Improved
* **Dragging Apps to the Dock:** In the dynamic panel, the background, status icons and clock now move together with the dock icons when an app is dragged in from the app grid.

### Fixed
* **Apps Among Modules:** Apps can no longer be dropped between modules such as folders and the trash. They stay in the pinned and running section.
* **Escape While Dragging:** It could remove the app, break up a folder or save the new order. It now puts the icon back.
* **Fast Dragging:** The icon could stop one place too early. It now lands where you drop it.
* **Auto-hide:** The dock now hides when a window is dragged over it, does not flash when the edge is touched briefly, and hides again after a folder or menu closes.

## [5.3.10] - 29-12-2026

### Fixed
* **Fast Minimize and Restore:** A window that was minimized and restored quickly and then closed stayed in memory. It is now released.
* **Turning Dhruva Off During an Effect:** Windows minimized later could stay visible. They now hide as usual.
* **Minimize from a Preview:** The effect was almost invisible. It now plays normally.
* **Window Previews:** The card of a closed window is removed, and moving quickly between previews no longer shows the wrong window.
* **Maximize from a Preview:** The button now supports GNOME 45 to 48.

## [5.3.9] - 29-12-2026

### Improved
* **Calculator:** Percentages such as 50% and 200+10% now work, and dates are no longer treated as sums.

### Fixed
* **Thousands Separators:** 1,000+1 gave 2 in the start menu calculator. It now gives 1,001.
* **Search Results:** The list stayed scrolled down after typing something new, which hid the best match. It now returns to the top.
* **Typing After Arrow Keys:** Letters typed while a result was selected were lost. They now go to the search box.

## [5.3.8] - 29-12-2026

### Improved
* **Start Menu Folders:** Folders open out of their icon, sit in the middle of the menu and make room while you drag an app.
* **Dock Folders in the Start Menu:** They can now be reordered and renamed, and apps can be added by holding Ctrl or removed, just like folders made in the start menu.

### Fixed
* **Dragging an App Out:** The app went back into the folder. It is now pinned right after it.
* **Large Folders:** A folder with many apps pushed the start menu off the screen. It now scrolls.
* **Apps Lost from a Folder:** Reordering a folder removed apps that were missing at that moment, for example during an update. They are now kept.
* **Arrow Keys:** The keyboard focus now stays inside the open folder.

## [5.3.7] - 29-12-2026

### Improved
* **Faster Start Menu:** The start menu opens in less than half the time. It is prepared after login and stays ready, instead of being built again on every click. Only the parts that changed are updated.

## [5.3.6] - 29-12-2026

### Improved
* **Smooth Tray:** The tray opens out of its arrow, makes room while you drag an icon and scrolls when there are many icons. Escape closes it.

### Fixed
* **Show on Panel:** Changing this in Manage closed the tray. It now stays open and the row moves to its new group.
* **Tray Closing by Itself:** The tray no longer disappears when an extension is turned on or off while it is open.
* **Click After a Cancelled Drag:** The next click on that icon was ignored. It works now.
* **Tidy Up Tray:** The button in the settings now updates the tray right away.

## [5.3.5] - 29-12-2026

### Improved
* **Smooth Folders:** Dock folders grow out of their icon, close the same way and change size smoothly when apps are added or removed.
* **Drop Where You Want:** An app dragged from a folder to the dock now lands where you drop it, not always next to the folder.

### Fixed
* **Custom Folder Image:** The folder closed as soon as the file chooser opened, so an image could not be picked. It works now.
* **Dragging Into an Open Folder:** The folder closed when an app was dragged over it. It now stays open and makes room.
* **Folder Order:** Escape cancels a drag without saving the new order, and apps can be reordered even when one in the folder is no longer installed.
* **Large Folders:** A folder with many apps could cover the top bar. It now stays on the screen and scrolls.
* **Reset Style:** The color and the sliders now also return to their defaults.
* **Blur Left Behind:** With blur on, the blurred area could stay in place while a folder or menu moved with the dock. It now follows in every frame.

## [5.3.4] - 29-12-2026

### Improved
* **Drag Extension Icons:** Extension icons in the panel can be moved by simply dragging them, without holding Ctrl. Neighbours slide out of the way and the icon stays inside the panel. A normal click still opens the menu.
* **Icon Order:** An extension that was turned off returns to its old place when it is turned on again.

### Fixed
* **Cut Off Extension Text:** The panel now grows when the text of an extension gets longer.

## [5.3.3] - 29-12-2026

### Improved
* **Smooth Dynamic Panel:** When an extension is turned on or off, its icon now fades in or out while the panel, dock icons, quick settings and clock slide together. Before, the panel jumped to its new size in one step.

### Fixed
* **Dock Blinking:** Turning off an extension could make the whole dock blink. It now stays in place.
* **Open Extension Menus:** A change in one extension no longer rebuilds the icons of all the others, so an open menu stays open.
* **Icons on the Left Side:** A new extension icon on the left side of the panel now gets its own space.

## [5.3.2] - 29-12-2026

### New
* **Five New Languages:** Dhruva is now available in Spanish, German, French, Brazilian Portuguese and Simplified Chinese.

### Improved
* **Hindi and Russian:** Both were only partly translated. Every text is now covered.

## [5.3.1] - 29-12-2026

### Fixed
* **Workspace Dots with Dark Text (#163):** With Dark Text over Maximized Windows turned on, the workspace dots stayed white. They now turn dark together with the clock and panel text.

## [5.3.0] - 28-12-2026

### New
* **Start Menu Outside Panel Mode (#135):** The App Grid button can now open the Dhruva start menu in normal dock mode too. Turn on Dhruva Start Menu under Panel → Start Menu, and choose whether it opens at the Start, Center or End of the dock.
* **Touchscreen Support (#13):** Dock icons now respond to touch. Tap to open an app, hold for its menu, and touch the screen edge to bring back a hidden dock.
* **Drag Files to a Window (#172):** Hold a dragged file over an open app in the dock and its window comes to the front, even from another workspace, so you can drop the file there.
* **One Indicator per App (#156):** A new switch shows a single indicator no matter how many windows an app has open.
* **Highlight on Hover Only (#165):** Turn off Highlight Open Apps to show the box behind an icon only under the pointer. It is available when hover zoom is off.
* **Cycle Windows on Click (#179):** Clicking the app you are using can switch to its next window instead of minimizing it.
* **Wrap Around Workspaces (#160):** Scrolling past the last workspace on the dock can return to the first one, and the other way around.
* **Zoom Out Speed (#143):** Choose how long icons take to shrink when the pointer leaves the dock.
* **Dark Text over Maximized Windows (#163):** The clock and panel text can turn dark while the dock covers a maximized window. Best with a see-through dock.

### Improved
* **Dock on Fullscreen Windows (#181):** The In Fullscreen option now works with every hide mode, so the dock can be brought up over a fullscreen window.
* **Scroll in the Edge Gap (#161):** Scrolling in the empty strip between the dock and the screen edge now switches workspaces, just like scrolling on the dock.
* **Edge Gap for Floating Island (#152):** Floating Island now has the Edge Gap setting.
* **Square Icon Boxes (#166):** The boxes behind icons are now as wide as they are tall, and the same size for every app.

## [5.2.7] - 28-12-2026

### Improved
* **Rounder Tooltips (#155):** The pointer on tooltips and menus has a soft tip that blends into the box, and it stays centred on docks at the side of the screen.

### Fixed
* **Menu and Popup Scaling (#150):** Window previews, menus, the start menu and the music popup now keep the right size on scaled displays.

## [5.2.6] - 28-12-2026

### Improved
* **Music Popup and Pill:** The popup has clean rounded corners and a placeholder when there is no album art. The pill resizes together with the dock and animates when it appears or disappears.

### Fixed
* **Dock Scaling (#150):** The dock could look tiny on a scaled display. Its icons, indicators and margins now follow the scale.
* **Dock Size Changing When Apps Open (#167):** The dock grew a little each time an app opened. Every app now takes the same space.
* **Window Animations from Other Extensions (#153):** Dhruva could block animations from extensions like Burn My Windows even with its own effect set to None. They now play normally.
* **Notification Banner Position (#158):** In panel mode, a banner moved by another extension now stays where it was put.
* **Hot Corner in Panel Mode (#170):** The GNOME hot corner stopped working in panel mode, most often after unlocking the screen. It now stays active.
* **Empty Trash (#153):** The option was missing from the Recycle Bin menu and is back.

## [5.2.5] - 28-12-2026

### Improved
* **Start Menu:** The menu opens from its button with a short animation, and search shows a description for each app without repeating the best match.
* **Genie Effect:** The window now follows a curved path into the dock and its near edge goes first.
* **Lower Idle CPU Use:** Tooltips, previews, menus and the music timer no longer keep working when nothing changes.
* **Close with Escape:** Escape now closes the app menu, folders and the music popup.

### Fixed
* **Window Effects on GNOME 51:** Genie, snake, vortex and other window effects were not drawn on GNOME 51.

## [5.2.4] - 28-12-2026

### New
* **Overview Background (#149):** A new option under Blur → Overview sets how the dock looks while the overview is open.

### Improved
* **Smoother Dock Animations:** Icons, the dock background and tooltips now move together without jumps when apps open, close or get zoomed.

### Fixed
* **Crash When Closing Browser Menus (#177):** Browser menus were listed as windows, and closing one from the dock could crash GNOME Shell. Only real windows are listed now.
* **Black Dock in the Overview (#149):** With dynamic blur on, the dock turned black in the overview. It now stays blurred.
* **Running Apps Stuck as Pinned (#159):** A running app dragged onto the pinned icons can now be dragged back out.
* **Settings Window Cut Off:** The settings window no longer opens too narrow for its pages when blur is on.

## [5.2.3] - 28-12-2026

### New
* **Launch on the Discrete Graphics Card (#145):** On computers with two graphics cards, the right-click menu of an app can now start it on the other card.
* **Tray Icons on the Panel (#121):** Show Tray Icons Inline under Panel → Tray shows every tray icon directly on the panel instead of behind the arrow.

### Improved
* **macOS Preset (#139):** The macOS Dock preset now colours the running indicator to match each app icon.
* **Code Cleanup:** Parts of the code were tidied up to follow the GNOME extension guidelines. The emoji button in folders now uses a regular icon.

### Fixed
* **Screen Recording Indicator (#125, #164):** Panel mode now shows the screen recording and screen sharing indicators while they are active.
* **Hidden Dock Between Monitors (#132):** On an edge shared by two monitors, a hidden dock could appear before the pointer reached the edge and block clicks on the windows below it. It now stays out of the way.
* **Blur While Hiding (#147):** The blur behind the dock switched off while the dock was hiding. It now follows the dock all the way.
* **New Files Window (#137):** New Window in the right-click menu of Files now opens a new window.
* **Settings Cards Cut Off (#136):** Choice cards in the settings now wrap onto a second row instead of being cut off.
* **Icon Removed While Dragging:** The dock now recovers cleanly if an icon disappears while you are dragging it.

## [5.2.2] - 09-11-2026

### New
* **Panel Layout Options (#119):** A new Panel Layout group under Panel. Workspace Indicator hides the workspace pills at the start of the panel, and the icons move up to the edge in their place. Icon Alignment places the app icons and the start menu button at the Start, Center or End of the panel, like the Full Width dock already could. In Dynamic Panel mode the panel also gets shorter when the pills are hidden. Icon Alignment is only for the full panel, since the dynamic panel already has its own Position setting.

### Improved
* **App Launcher Position:** The Far Edge option under Modules → App Launcher → Position is gone. In Full Width and Panel mode it made the App Grid button disappear instead of moving it to the edge. If you had it selected, the button now sits at the Start.

### Fixed
* **Blurry Icons (#124):** With hover zoom on, dock icons looked slightly soft while resting and only became sharp when zoomed. They were drawn at their full zoomed size and squeezed down to fit, which smeared fine details on icons like Chrome or BleachBit. Icons now load at the exact size they are shown at and only switch to a larger copy while hover zoom makes them bigger, so they are as crisp at rest as they are when zoomed. This covers app icons, module icons and the App Grid button.
* **Zoom Not Resetting After Maximizing from a Preview (#120):** Pressing maximize on a window preview, or clicking a preview to switch to that window, left the dock icons zoomed in. The dock now settles back as soon as the preview closes and the pointer is away from it.

## [5.2.0] - 02-11-2026

### New
* **Pick a Window on Click (#110):** A new switch under Behavior → Window Previews, Pick Window on Click, changes what a click does on an app with more than one window. Instead of switching to the last window, Dhruva shows previews of all its windows so you can click the one you want. It is off by default.
* **Wide Applets in the Tray:** Applets with text or graphs, like CPU, network speed or weather, can now be moved into the tray too. They get their own full-width row below the icon grid, so the grid stays tidy, and long text is shortened to fit. Open the tray, press the edit button, and use Move to Tray on any item under On Panel.

### Improved
* **Tray Manager:** The edit view of the tray now lists everything on the panel under On Panel, not just pinned icons, so any item can be moved in either direction. Items in the list now line up neatly on the left, whatever their size.
* **Applet Menus from the Tray:** Menus of applets opened from the tray now appear right above the tray, centred on the item you clicked, instead of sliding off to the side and covering the tray.
* **Tidy Up Tray:** The Reset button under Panel → Tray now also puts wide applets you moved into the tray back on the panel.

### Fixed
* **Scroll on Dock Not Working (#111):** Scrolling over the dock icons with Scroll on Dock turned on now switches workspaces. The scroll action was being switched off as soon as the dock first appeared, and scrolling over an icon was also swallowed when Scroll on Icon was off.
* **Apps Missing from the Tray (#111):** In Panel Mode, apps that add their icon after Dhruva starts, like Discord, Telegram or Steam, now appear in the tray right away instead of only after a restart. Icons that load a moment late are picked up too.
* **Apps Next to the Tray Arrow (#111):** Apps that use the older tray icon style no longer end up next to the arrow. Any item that is a single icon now goes inside the tray, while items with text stay on the panel unless you move them.
* **Show Apps and Super + 1–9 (#110):** The App Grid button is no longer counted by the Super + 1–9 shortcuts, so Super + 1 always opens the first app on the dock.
* **Recycle Bin Missing with Drives (#109):** With USB and other drive icons turned on, the Recycle Bin icon now shows on the dock as it should.

## [5.1.9] - 31-10-2026

### Improved
* **Better Prepared for GNOME Updates:** Dhruva now uses GNOME Shell's official, public ways of doing things wherever GNOME offers them, for example when reserving the dock's space on screen and when playing the minimize and restore effects. The few places where Dhruva has to reach into GNOME's own internals are now gathered in one spot, so supporting a new GNOME version is quicker and less likely to break the dock.
* **Tidier Internals:** The dock's parts no longer reach into each other's private data. The music pill, wallpaper colours, recycle bin state, hovered icon and similar shared details now go through clearly named connections, and pieces that only one part needs, like drag-and-drop from the app grid, are kept inside that part. Nothing changes in how Dhruva looks or works, but future changes are safer.

## [5.1.8] - 31-10-2026

### New
* **Unit Tests:** Dhruva now has 62 automated tests that check its settings, layout modes, auto-hide, hover zoom maths, colours and app launch matching. They run with `./manage.sh test`, without needing a GNOME Shell session, and every pack and release runs them first, so a broken build can't be published.
* **Tab Completion for manage.sh:** `./manage.sh completion zsh` (or `bash`) prints a completion script for your shell. Add it to your shell config and `./manage.sh re` + Tab becomes `./manage.sh release`. After `release`, Tab suggests image files to attach.

### Improved
* **Snappier Hover Zoom:** Hover zoom no longer fights with leftover animations from the last time the icons settled, so icons follow the pointer more directly when you come back to the dock.
* **Lighter Auto-Hide Edge:** The invisible strip at the screen edge that brings the dock back now updates once per frame instead of on every small size change while icons zoom.
* **Cleaner Code Under the Hood:** A large internal cleanup of the dock, auto-hide, overview and settings code. Repeated code was merged, the dock's largest file was split into smaller parts, and a few settings that were never used were removed. Nothing changes in how Dhruva looks or works, but future fixes are safer and easier.

### Fixed
* **Dock Flickering Over Maximized Windows in Panel Mode:** In Panel and Dynamic Panel mode, with any auto-hide mode except Never, moving the pointer to the dock over a maximized window made it flicker for as long as the pointer stayed there, unless another window was open on top. The dock now shows smoothly.
* **Running Indicator Off-Centre:** Opening an app from the start menu could leave its running indicator shifted to the side and stretched under the icon. It now always sits centred under the icon.
* **Zoomed Icons Overlapping Top Bar Items:** In Panel and Dynamic Panel mode, clicking an icon to open an app could make the zoomed icons slide over the tray, Quick Settings and clock for a moment while they settled. The panel and icons now settle back together.
* **Super + Number Shortcuts Doing Nothing:** Right after logging in or coming back from the overview, Super + 1–9 could silently do nothing. It now opens the app every time.
* **Auto-Hide and Windows on Other Workspaces:** Windows that were already open on other workspaces when Dhruva started weren't watched by auto-hide, so moving or resizing them after switching workspaces didn't update the dock. All windows are watched now.

## [5.1.3] - 30-10-2026

### New
* **Keyboard Navigation in the Start Menu:** Press ↓ in the search box to jump to the first pinned app, search result or app in All Apps, then move around with the arrow keys and Tab. The list scrolls along with you, pinned pages turn on their own, and Enter or Space opens the selected item. The Menu key or Shift+F10 opens the right-click menu of the selected item, folders and right-click menus keep the keyboard inside them while open, and focus returns to where you were when they close. The selected item gets a clear outline so you always know where you are.
* **App Shortcuts:** Apps that offer extra actions, like Firefox's New Private Window, now show them on the best match card in search and in their right-click menu.
* **Calculator in Search:** Type a sum like `25*4` or `(2+3)^2` and the answer appears at the top of the results. Press Enter or Copy to copy it.
* **Run Commands:** Start the search with `>` followed by a command, like `> sudo apt update`, and press Enter to run it in your terminal. The terminal stays open afterwards so you can read the output. Press Ctrl+Enter instead to run it in the background, which is handy for opening apps like `> gnome-text-editor`.
* **Web Search:** The last search result offers to search the web for what you typed. DuckDuckGo is used by default, and you can set any other search address in the settings.
* **Results from Your Apps:** Search now also shows results from GNOME apps that support it, like emoji from Characters, events from Calendar and people from Contacts. It follows GNOME's own Search settings, so apps you turned off there stay off.
* **Pinned Pages:** When you pin more than 12 items, the Pinned section splits into pages with dots underneath. Scroll over it, click a dot or move with the arrow keys to turn the page. While dragging an app, hold it at the edge of the section to move to the next page.
* **More Power Options:** The power menu now has Switch User and Hibernate when your system supports them, and only shows options that are actually available.
* **Start Menu Settings:** New switches under Panel → App Grid Button let you hide Recent Apps or Continue Where You Left Off, turn off results from other apps or web search, and change the web search address.

### Improved
* **Tidier Search Results:** Each group of results shows the first four items with a Show More row for the rest, and the part of a name that matches what you typed is shown in bold.
* **Smoother Start Menu:** The start menu now slides in from the dock when it opens, and switching to All Apps, Search or back to Home has a short slide or fade.
* **All Apps Letter Bar:** The letter bar now lights up the letter of the apps at the top of the list. It starts on # or A, ends on the last letter when you reach the bottom, and stays on the letter you clicked. Apps whose names don't start with A–Z are always grouped under # at the top, and the letter bar now sits at the right edge, next to the scrollbar.
* **Scrollbars That Stay Out of the Way:** Home, Search and All Apps all use the same thin scrollbar on the right edge. It only appears while you scroll with the mouse or move the pointer close to it, and fades away again when you stop.
* **Recent Apps:** Apps that aren't running now say "Recently used" instead of "Frequent".
* **Faster Recent Files:** The start menu now only reads your recent files again when they actually change, so it opens faster.
* **Linked Files in Search:** Files that are shortcuts to other files now show the real file's icon and preview, and links that point to nothing no longer show up.
* **Smoother Hover Zoom:** Hover zoom now updates exactly once per screen refresh instead of on every mouse movement. Zooming feels the same with any mouse and on 60, 120 or 144 Hz screens, has no more small stutters, and uses less CPU.
* **Less Work When Windows Open and Close:** The dock no longer rebuilds all of its icons every time a window, dialog or app menu opens or closes. When only the running dots change, just the dots are updated, which removes the short hitch some users noticed.
* **Smoother Tooltips:** Tooltips follow their icon in step with the screen, their background is only redrawn when the arrow actually moves, and they stop working in the background once hidden.
* **Blur Follows the Dock:** The dock, tooltip and menu blur now moves together with the dock while icons zoom instead of trailing a frame behind, and no longer makes the whole screen recalculate its layout or the graphics card create new images on every frame.
* **Smoother Song Titles:** Long song titles on the Music Pill scroll in step with the screen and do no work while paused at either end.
* **Lighter Player Popup:** The wavy slider in the player popup moves in step with the screen at the same speed on any display, and the popup only updates text that has changed. Full lyrics are measured once instead of on every frame while scrolling, and lyrics on the pill are redrawn less often.
* **Auto-Hide While Dragging Windows:** When you drag a window over the dock, auto-hide now reacts while you are still dragging instead of waiting for you to stop.
* **Start Menu Blur:** The start menu now uses Dhruva's own blur, the same as folders, and Blur my Shell no longer blurs it on top.

### Fixed
* **Dynamic Blur flickers the screen, making it unusable (#108):** Fixed Dynamic Blur flickering issue 
* **Flickering and loss of icon animation (#100):** Fixed flickering issue on panel/dynamic panel mode.
* **Clicking the Dock Clock (#107):** With Magnify on Hover on, clicking the clock on the dock no longer opens the app next to it.
* **Zoom Around the Clock:** Hovering the dock clock no longer zooms the icon next to it.
* **Stretched Previews:** Photos, screenshots and icons in Continue Where You Left Off and in search results no longer look stretched. Photos fill their card and logos are shown whole.
* **Scrollbars Not Hiding:** On newer GNOME versions, the start menu scrollbars stayed visible all the time. They now hide as they should.
* **Window Effects with Fractional Scaling (#10, #106):** With display scaling like 125% or 166%, the minimize and restore effects now land exactly on the dock icon instead of stopping short. Thanks to @dsyfb437.
* **Start Menu Error in the Logs:** Fixed an error that could show up in the system log after the start menu was closed.
* **Flicker After Leaving the Overview:** With dynamic blur on, leaving the overview could make the screen flicker from the edges, freeze windows mid-animation and block all input, mostly seen on GNOME 50. Dynamic blur now pauses while the overview is shown and comes back on the desktop.
* **Folders Opening Again on a Second Click:** Clicking a folder on the dock while it is open now closes it instead of opening it again. The same goes for right-clicking an icon whose menu is already open.
* **See-Through Start Menu:** With blur turned on, the start menu no longer shows up without a background.

## [5.1.2] - 30-10-2026

### New
* **Presets:** A new Presets page, the first page in the settings, sets up a whole style in one click. Choose from Fresh Start, GNOME Classic+, macOS Dock, Windows 11 Taskbar, Classic Taskbar, Floating Island, Ubuntu Dock, Minimal and Showcase. A large preview shows the style before you apply it, and Apply sets it up. Presets only change how the dock looks and behaves; your pinned apps, folders and other settings stay as they are. The chosen preset is remembered across restarts, and if you change settings afterwards, the page shows that you have your own changes and offers Reset to Preset.
presets.png
* **Start Menu for Panel Mode:** In Panel and Dynamic Panel mode, the App Grid button now opens Dhruva's own start menu instead of GNOME's app grid. It shows your pinned apps, recent apps as cards, and the files you worked on last with real previews of photos and code. Your profile, Settings, Lock and power options sit at the bottom, and Lock and Power leave Quick Settings while the start menu is on. It follows your Dhruva theme and works with Blur my Shell. Turn it off under Panel → App Grid Button to get GNOME's app grid back.
start_menu.png
* **Search in the Start Menu:** Start typing to search apps, files and Settings panels. Files are found the same way GNOME Files finds them: through GNOME's file index when it is available and by looking through your Home folder, with closer, newer and better-matching files first. The best match gets a large card with Open, New Window, Pin to Start and Pin to Dock or Panel, and files show a preview of their contents.
start_menu_search.png
* **All Apps:** A full A–Z list of your apps with a letter bar on the side. The letter of the apps you are looking at lights up as you scroll, and a button switches between a list and a grid.
start_menu_all_apps.png
* **Pinned Apps and Folders:** Drag pinned apps to rearrange them, and the other icons slide out of the way just like on the dock. Hold Ctrl and drop one app on another to make a folder. Folders open in their own popup in the middle of the menu, where you can rename them, rearrange their apps or take apps out.
* **Right-Click Menus:** Right-click apps and files in the start menu to open them, open a new window, pin or unpin them from the start menu, pin them to the dock or panel, or show a file in Files.
* **Recent Files Setting:** Choose how many recent files the start menu shows, from 1 to 50. The list scrolls sideways.
* **Live Lyrics Switch:** The Music Pill page has a new Live Lyrics switch to turn the lyrics on the pill on or off.

### Improved
* **Music Pill Settings:** The Music Pill page now says that the pill works with browsers and other music players too, and the window click action is called Show or Hide Player.

### Fixed
* **Leftover Copy Song Link Option:** The Music Pill click actions no longer offer Copy Song Link, which was removed in 5.1 and did nothing when picked.

## [5.1.1] - 29-10-2026

### New
* **Music Pill Works with Any Player:** The Music Pill now works with any player that supports media controls, like Spotify, Rhythmbox, VLC or a browser playing YouTube, not just Spotify. When a player starts playing, the pill switches to it on its own. If more than one player is open, their icons appear at the top of the player popup, and clicking one keeps the pill on that player until it closes.
* **Full Lyrics in the Player Popup:** A new lyrics button in the player popup shows the whole song's lyrics over the album art, with the song info tucked away while it's open. The line being sung stays in the middle, larger and brighter, and the list scrolls smoothly as the song goes on. Click any line to jump to that part of the song.
* **Lyrics Timing:** If lyrics run ahead of or behind the song, the − and + buttons above the lyrics move them by half a second. Dhruva remembers this for each song.

### Improved
* **Lyrics in the Pill:** Lyrics in the Music Pill are larger, sit a little higher so they line up with the song title, use your system font and take their colour from the album art. They also scroll more smoothly.
* **Finding Lyrics:** Lyrics are found for more songs. Titles with a hyphen in the name, like "Anti-Hero", no longer get cut short, and Dhruva now also uses the album and the song's length to pick the right version instead of a remix or live recording.
* **Unsynced Lyrics:** When only plain lyrics are available, they now show in the player popup to read along, instead of scrolling through the pill at a guessed pace.
* **Readable Popup Controls:** The lyrics, shuffle and repeat buttons and the player icons in the popup now have the same background as the playback controls, so they stay easy to see on light album art. Player icons are shown in their own colours.
* **Album Art Colours:** Colours taken from very dark album art are brightened just enough to stay readable on the pill.

### Fixed
* **Time and Seeking in Browsers:** When music plays in a browser, the time in the player popup now keeps counting, the total length of the song shows correctly instead of 0:01, and moving the slider no longer sends it back to the start.

## [5.1] - 27-10-2026

### New
* **Magnify on Hover in Panel Mode:** Hover zoom now works in Panel and Dynamic Panel mode too, with the same settings as the dock. Turn it on under Behavior → Hover Zoom → Magnify on Hover. All the zoom options, like Motion, Zoom, Spread, Lift, Make Room and Motion Details, are now available in panel mode as well. Clicks on Quick Settings, the date, the tray and the Show Desktop button still open those items as usual.

### Improved
* **Dynamic Panel Grows with the Zoom:** With Make Room on, the dynamic panel now grows as icons zoom and shrinks back when you move away. The workspace indicator, tray, Quick Settings, date and the separator move together with the panel background, so nothing overlaps the zoomed icons. The panel never grows past the edge of the screen.
* **Zoom Stays Between Panel Items:** In Panel mode, zoomed icons stay in the space between the workspace indicator and the top bar items instead of sliding over them.
* **Overflow Button:** The overflow button now uses the same background as folders and zooms like the other icons. Its three dots stay sharp at any zoom level.
* **Overflow Menu Position:** The overflow menu now stays lined up with its button while the icons settle back after a zoom.

### Changed
* **Copy Link Removed:** The Copy Link click action for the Music Pill and the copy button in the music player popup have been removed, so Dhruva no longer accesses the clipboard at all. If one of your Music Pill clicks was set to Copy Link, it goes back to its default action.

## [5.0] - 23-10-2026

### New
* **Partly Hidden Dock:** Auto-hide can now leave a small part of the dock on screen instead of hiding it completely, under Behavior → Auto-Hide → Stays Visible. Hover that strip to bring the dock back. It is 0 by default, and the dock still hides completely over fullscreen apps.

### Improved
* **Games and Hidden Pointers:** When an app hides the pointer, like most games and video players, Dhruva now ignores the screen edge and fully hides any visible strip of a hidden dock, so it can't be brought up or clicked by accident. Once the pointer is visible again, auto-hide works as you set it up. Some games, often strategy games and MMOs, show their own pointer instead of hiding it; with Smart auto-hide, set In Fullscreen to Hidden (the default) for those.

### Fixed
* **Quick Settings Submenus in Dynamic Panel:** Submenus like Wi-Fi and Bluetooth now open inside the Quick Settings menu instead of shifting to the side.
* **Smooth Hiding Over Fullscreen Apps (#95):** The dock now slides away over fullscreen apps instead of disappearing abruptly.

---

Older versions: [4.x](docs/changelog/4.x.md) · [3.x and older](docs/changelog/3.x-and-older.md)