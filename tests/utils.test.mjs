import { register } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

// Stub the GJS `gi://GLib` import (see gi-stub-loader.mjs) before loading
// Utils.js, then import it dynamically so the hook is registered first.
register('./gi-stub-loader.mjs', import.meta.url);
const { hexToRgba } = await import('../src/core/Utils.js');

describe('hexToRgba', () => {
    it('keeps zero channels as zero for #000000 (the default background-color)', () => {
        assert.equal(hexToRgba('#000000', 1), 'rgba(0, 0, 0, 1)');
    });

    it('keeps individual zero channels', () => {
        assert.equal(hexToRgba('#00ff80', 0.5), 'rgba(0, 255, 128, 0.5)');
        assert.equal(hexToRgba('#ff0000', 1), 'rgba(255, 0, 0, 1)');
    });

    it('still parses non-zero and shorthand hex', () => {
        assert.equal(hexToRgba('#241F31', 1), 'rgba(36, 31, 49, 1)');
        assert.equal(hexToRgba('#fff', 1), 'rgba(255, 255, 255, 1)');
    });

    it('still parses rgb() strings', () => {
        assert.equal(hexToRgba('rgb(0, 0, 0)', 1), 'rgba(0, 0, 0, 1)');
        assert.equal(hexToRgba('rgb(12, 34, 56)', 0.25), 'rgba(12, 34, 56, 0.25)');
    });
});
