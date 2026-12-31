<!--
Thanks for sending a fix to Dhruva.

There is no CI on this repo, and most of the code cannot be unit tested, so the
burden of proof is on the change, not on the reviewer. Keep the headings below.
Delete a section only when it truly cannot apply, and say why in one line.
-->

## What changes

<!-- One or two sentences on what a user now sees that they did not see before.
Behaviour, not implementation. This is the tone used in the changelog. -->

## Linked issue

Closes #

<!-- If no issue exists, describe the symptom here instead and reproduce it
under "Problem" below. Translation updates can skip everything except the last
two sections. -->

## Problem

<!-- What is broken, and how to see it. Numbered steps, plus the GNOME Shell
version and distribution you reproduced it on. -->

## Root cause

<!-- The mechanism, not the patch. Point at the file and the behaviour: which
signal, actor, allocation, geometry or setting is mis-handled, and why it only
shows on some shell versions. If you found a workaround rather than a fix, say
so plainly; that changes how it is reviewed. -->

## Verification

`tests/` run under `gjs` and can only load files that avoid `St`, `Clutter`,
`Meta` and `Shell`, so anything touching actors or the shell cannot be covered
automatically. Evidence in this box is what a reviewer leans on.

Automated - paste the real tail of the run:

```
./manage.sh test
```

Manual, on a live session. Add every shell you actually checked:

| GNOME Shell | Distribution | Session | Steps re-run | Result |
|-|-|-|-|-|
|  |  | Wayland / X11 |  |  |

- [ ] Checked on the oldest supported shell (**45**) **and** the newest (**51**) when the change touches layout, the panel, blur, or anything read from Shell internals
- [ ] Restarted the shell after installing (`./manage.sh install`, then log out and in) rather than trusting a hot reload
- [ ] Attached a screenshot or short recording for any visual change, in **Notes** below

## Risk and side effects

- [ ] Settings a user never touched keep their previous value after this change
- [ ] New setting: added to `schemas/org.gnome.shell.extensions.dhruva.gschema.xml` with a default, and surfaced in the matching preferences page
- [ ] Changed default: handled in `src/core/SettingsMigration.js`, so existing profiles are migrated rather than reset
- [ ] Nothing unrelated to this issue was reformatted, renamed or moved
- [ ] No new runtime dependency, and nothing downloaded at install time
- [ ] New user-facing strings are wrapped in `_()` so `po/` can pick them up
- [ ] No committed build output: `locale/`, `schemas/gschemas.compiled`, `*.zip`

## Release note

Do **not** edit `CHANGELOG.md` in a pull request. `manage.sh release` publishes
whatever sits under the **first** `## [x.y.z]` heading as the GitHub release
notes, so a contributor-added `## [Unreleased]` block becomes the announcement
for the next version by mistake. Write the sentence here and it gets folded in
at release time.

One line for the changelog (past tense, under 80 characters, starting with the
user-visible thing that changed):

## Author notes

<!-- Anything a reviewer would otherwise trip over: a trade-off you accepted, a
related path you deliberately left alone, an alternative you discarded and why.

If most of this diff was written by a coding agent, say so and confirm you read
every line and ran the steps above yourself. -->
