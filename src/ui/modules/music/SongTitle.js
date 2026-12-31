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


const PARENS_RE = /\s*\(.*?\)\s*/g;
const BRACKETS_RE = /\s*(\[.*?\]|【.*?】)\s*/g;
const QUOTED_RE = /[「『](.+?)[」』]/;
const DASH_RE = /\s+[-–—]\s+/;
const VERSION_RE = /^from\b|\b(remaster(ed)?|remix|mix|version|edit|live|acoustic|mono|stereo|feat|ft|instrumental|karaoke|single)\b/i;
const IGNORED_CHARS_RE = /[^\p{L}\p{M}\p{N}]+/gu;


function stripExtras(title) {
    return title.replace(PARENS_RE, ' ').replace(BRACKETS_RE, ' ').trim();
}

export function cleanArtist(artist) {
    return (artist || '').split(',')[0].replace(PARENS_RE, ' ').trim();
}

export function songKey(title, artist) {
    return `${stripExtras(title).toLowerCase()}::${cleanArtist(artist).toLowerCase()}`;
}

function normalize(text) {
    return stripExtras(text || '').normalize('NFKC').toLowerCase().replace(IGNORED_CHARS_RE, '');
}

export function songCandidates(title, artist) {
    const reportedArtist = cleanArtist(artist);
    const text = stripExtras(title);
    const [first, ...rest] = text.split(DASH_RE);
    const asReported = { track: first, artist: reportedArtist };
    const quoted = text.match(QUOTED_RE);

    if (rest.length === 0) {
        return quoted ? [{ track: quoted[1], artist: reportedArtist }, asReported] : [asReported];
    }
    const asVideo = { track: quoted ? quoted[1] : rest[0], artist: first };
    return VERSION_RE.test(rest[0]) && !quoted ? [asReported, asVideo] : [asVideo, asReported];
}

export function findSong(list, wanted, durationSec) {
    const track = normalize(wanted.track);
    const artist = normalize(wanted.artist);
    const isSameLength = item => durationSec > 0 && Math.abs(item.duration - durationSec) < 3;
    const isSameArtist = item => {
        const name = normalize(item.artistName);
        return artist !== '' && name !== '' && (name.includes(artist) || artist.includes(name));
    };
    const matches = list.filter(item =>
        normalize((item.trackName || '').split(DASH_RE)[0]) === track && (isSameArtist(item) || isSameLength(item))
    );
    const score = item => (item.syncedLyrics ? 4 : 0) + (isSameLength(item) ? 2 : 0) + (isSameArtist(item) ? 1 : 0);
    return matches.filter(item => item.syncedLyrics || item.plainLyrics).sort((a, b) => score(b) - score(a))[0] || null;
}
