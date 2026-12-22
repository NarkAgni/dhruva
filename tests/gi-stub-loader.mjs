// Node test hook: stub the GJS `gi://GLib` import so src/core/Utils.js can
// be imported outside GNOME Shell. Only the debounce helpers use GLib; the
// hexToRgba tests never call them.
export async function resolve(specifier, context, nextResolve) {
    if (specifier === 'gi://GLib') {
        return {
            shortCircuit: true,
            url: 'data:text/javascript,export%20default%20{PRIORITY_DEFAULT%3A0%2C%20SOURCE_REMOVE%3A1%2C%20timeout_add()%7B%7D%2C%20source_remove()%7B%7D%7D%3B',
        };
    }
    return nextResolve(specifier, context);
}
