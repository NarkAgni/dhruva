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


import { test, assertEqual } from './lib/assert.js';
import { findSong, songCandidates } from '../src/ui/modules/music/SongTitle.js';


const read = (title, artist) => songCandidates(title, artist).map(song => `${song.artist}/${song.track}`).join(' | ');

test('songCandidates: video titles name the artist first', () => {
    assertEqual(read('Adele - Hello (Official Video)', 'AdeleVEVO'), 'Adele/Hello | AdeleVEVO/Adele', 'dash');
    assertEqual(read('ヨルシカ - LIVE「レプリカント」', 'ヨルシカ / n-buna'), 'ヨルシカ/レプリカント | ヨルシカ / n-buna/ヨルシカ', 'quoted');
});

test('songCandidates: a version after the dash is not a song', () => {
    assertEqual(read('Heroes - 2017 Remaster', 'David Bowie').split(' | ')[0], 'David Bowie/Heroes', 'remaster');
    assertEqual(read('Kesariya - From "Brahmastra"', 'Arijit Singh, Pritam').split(' | ')[0], 'Arijit Singh/Kesariya', 'film');
    assertEqual(read('तुम ही हो', 'Arijit Singh'), 'Arijit Singh/तुम ही हो', 'plain title');
});

test('findSong: unrelated songs are rejected', () => {
    const other = { trackName: 'Someone Like You', artistName: 'Adele', duration: 200, syncedLyrics: 'x' };
    const cover = { trackName: 'Hello', artistName: 'Lionel Richie', duration: 250, syncedLyrics: 'x' };
    const right = { trackName: 'Hello', artistName: 'Adele', duration: 295, syncedLyrics: 'x' };
    assertEqual(findSong([other, cover], { track: 'Hello', artist: 'Adele' }, 295), null, 'no match');
    assertEqual(findSong([other, cover, right], { track: 'Hello', artist: 'Adele' }, 295), right, 'match');
});
