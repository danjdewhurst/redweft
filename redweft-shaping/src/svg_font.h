#ifndef REDWEFT_SVG_FONT_H
#define REDWEFT_SVG_FONT_H

#include <dlfcn.h>
#include <stdio.h>
#include "svg_palette.h"

// The caller places the Cairo origin at the baseline in y-down font units.
// A shared OpenType document can contain several glyphs. Render just the
// requested layer, preserving its ancestor transforms and shared definitions.
static int rw_svg(void *cr, const char *data, unsigned len, unsigned glyph, unsigned upem, const char *foreground) {
    if (!cr || !data || !len || !upem) return -2;
    // GObject registers types for the lifetime of the process.
    void *lib = dlopen("librsvg-2.so.2", RTLD_LOCAL | RTLD_NOW | RTLD_NODELETE);
    if (!lib) return -1;
    int result = -1;
    struct viewport { double x, y, width, height; };
    void *(*load)(const char *, size_t, void **) = dlsym(lib,"rsvg_handle_new_from_data");
    int (*style)(void *, const char *, size_t, void **) = dlsym(lib,"rsvg_handle_set_stylesheet");
    int (*render)(void *, void *, const char *, const struct viewport *, void **) =
        dlsym(lib,"rsvg_handle_render_layer");
    void (*unref)(void *) = dlsym(lib,"g_object_unref");
    if (load && style && render && unref) {
        result = -2;
        // Accept prepared SVG in memory. No base URI is supplied, so external
        // file and network references cannot be resolved.
        void *doc = load(data,len,NULL);
        if (doc) {
            char id[24];
            snprintf(id,sizeof id,"#glyph%u",glyph);
            const struct viewport em = {0,0,upem,upem};
            // OpenType allows ink outside the em square, e.g. above y=0.
            char css[128];
            snprintf(css,sizeof css,":root { overflow:visible !important; clip:auto !important; color:#%.6s; }",foreground);
            if (style(doc,css,strlen(css),NULL) && render(doc,cr,id,&em,NULL)) result = 1;
            unref(doc);
        }
    }
    dlclose(lib);
    return result;
}

#endif
