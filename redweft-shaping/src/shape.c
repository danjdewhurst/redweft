// This adapter and its private headers isolate the HarfBuzz C ABI. The font and strings are
// borrowed for one call. Paths and positions share a 1/64 design-unit grid.
#include <dlfcn.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "runs.h"

typedef struct { uint32_t id, mask, cluster, var1, var2; } Info;
#include "fallback.h"
typedef struct { int32_t ax, ay, dx, dy, var; } Position;
typedef struct { unsigned char *bytes; size_t used, capacity; int error; } Writer;

static void put(Writer *w, int32_t value) {
    if (w->error) return;
    if (w->used + 4 > w->capacity) { w->error = -3; return; }
    uint32_t u = (uint32_t)value;
    for (int i = 0; i < 4; i++) w->bytes[w->used++] = (unsigned char)(u >> (8*i));
}

static void point(Writer *w, float x, float y) {
    if (!(x >= -1e8f && x <= 1e8f && y >= -1e8f && y <= 1e8f)) { w->error = -2; return; }
    put(w, (int32_t)(x < 0 ? x-0.5 : x+0.5));
    put(w, (int32_t)(y < 0 ? y-0.5 : y+0.5));
}

#define DRAW void *funcs, void *data, void *state
#define START(cmd) (void)funcs; (void)state; (void)user; Writer *w = data; put(w, cmd)
static void move_to(DRAW, float x, float y, void *user) { START('M'); point(w,x,y); }
static void line_to(DRAW, float x, float y, void *user) { START('L'); point(w,x,y); }
static void quadratic_to(DRAW, float a,float b,float x,float y,void *user) {
    START('Q'); point(w,a,b); point(w,x,y);
}
static void cubic_to(DRAW, float a,float b,float c,float d,float x,float y,void *user) {
    START('C'); point(w,a,b); point(w,c,d); point(w,x,y);
}
static void close_path(DRAW, void *user) { START('Z'); }

#include "colour.h"
#include "raster.h"
#include "svg_source.h"

typedef void (*Destroy)(void *);
#define HB(type, name, args) type (*name) args = dlsym(hb, "hb_" #name); if (!name) goto done
#define SET(callback) HB(void, draw_funcs_set_##callback##_func, (void *, __typeof__(&callback), void *, Destroy))

int rw_shape(const char *font_data, size_t font_len, const char *text, size_t length,
             const char *lang, size_t lang_len, const int *metadata, size_t remaining,
             int direction, int outlines, int time_ms, int palette, int viewport_width, int viewport_height,
             int media, const char *colors,
             size_t color_len, const char *events, size_t event_len, unsigned char *bytes, size_t capacity) {
    if (event_len > 4672) return -2;
    if (color_len < 6 || color_len > 2054 || (color_len-6)%8) return -2;
    if (!length || length > 16384 || remaining > 594 || lang_len > 64 || font_len > 134217728) return -2;
    // Keep baked playback until a runtime override or event takes effect.
    int live = viewport_width || viewport_height || media || palette || memcmp(colors,"000000",6);
    for (size_t i=6; i<color_len; i+=8) live |= colors[i] != '-';
    if (event_len) {
        EventLog log = {0};
        if (!read_events(&log,events,event_len)) return -2;
        for (unsigned i=0; i<log.count; i++) live |= (int)log.items[i].ms <= time_ms;
    }
    void *hb = dlopen("libharfbuzz.so.0", RTLD_LOCAL | RTLD_NOW);
    if (!hb) return -1;
    int status = -1;
    HB(void *, blob_create, (const char *, unsigned, int, void *, Destroy));
    HB(void, blob_destroy, (void *));
    HB(void *, face_create, (void *, unsigned));
    HB(void *, face_reference_table, (void *, unsigned));
    HB(void, face_destroy, (void *));
    HB(unsigned, face_get_upem, (void *));
    HB(unsigned, face_get_glyph_count, (void *));
    HB(void *, font_create, (void *));
    HB(void, font_destroy, (void *));
    HB(void, font_set_scale, (void *, int, int));
    HB(void, font_set_var_coords_normalized, (void *, const int *, unsigned));
    HB(void, ot_font_set_funcs, (void *));
    HB(void *, draw_funcs_create, (void));
    HB(void, draw_funcs_destroy, (void *));
    SET(move_to); SET(line_to); SET(quadratic_to); SET(cubic_to); SET(close_path);
    HB(int, font_draw_glyph_or_fail, (void *, unsigned, void *, void *));
    HB(void *, ot_color_glyph_reference_png, (void *,unsigned));
    HB(const char *, blob_get_data, (void *,unsigned *));
    HB(int, font_get_glyph_extents, (void *,unsigned,int32_t *));
    HB(int, ot_color_glyph_has_paint, (void *,unsigned));
    HB(int, ot_color_has_paint, (void *));
    HB(int, ot_color_has_svg, (void *));
    HB(void *, ot_color_glyph_reference_svg, (void *,unsigned));
    HB(int, ot_color_has_png, (void *));
    HB(int, ot_color_has_layers, (void *));
    HB(unsigned, ot_color_glyph_get_layers, (void *,unsigned,unsigned,unsigned *,Layer *));
    HB(unsigned, ot_color_palette_get_colors, (void *,unsigned,unsigned,unsigned *,uint32_t *));
    Painter painter = {ot_color_glyph_reference_png,blob_get_data,blob_destroy,
        font_get_glyph_extents,ot_color_glyph_get_layers,ot_color_palette_get_colors,
        font_draw_glyph_or_fail};
    HB(int, font_get_glyph_h_advance, (void *, unsigned));
    HB(int, font_get_nominal_glyph, (void *, unsigned, unsigned *));
    HB(int, font_get_h_extents, (void *, int32_t *));
    HB(void *, buffer_create, (void));
    HB(void, buffer_destroy, (void *));
    HB(void, buffer_reset, (void *));
    HB(void, buffer_set_direction, (void *, int));
    HB(void, buffer_set_script, (void *, unsigned));
    HB(void, buffer_set_language, (void *, const void *));
    HB(const void *, language_from_string, (const char *, int));
    HB(void, buffer_add_utf8, (void *, const char *, int, unsigned, int));
    HB(int, buffer_allocation_successful, (void *));
    HB(int, shape_full, (void *, void *, const void *, unsigned, const char * const *));
    HB(const Info *, buffer_get_glyph_infos, (void *, unsigned *));
    HB(const Position *, buffer_get_glyph_positions, (void *, unsigned *));

    struct rw_run *runs = calloc(length+1, sizeof *runs);
    if (!runs) goto done;
    int n = rw_runs(hb, text, length, direction, runs);
    if (n <= 0) { free(runs); status = n < 0 ? n : -2; goto done; }
    void *fonts[9] = {0}, *faces[9];
    int png[9], layers[9], svg[9], graph[9], color[9];
    RasterFont raster[9] = {0};
    SvgSource sources[9] = {0};
    unsigned nf = 0, units = 0;
    void *draw = draw_funcs_create();
    void *buffer = buffer_create();
    unsigned char *choice = calloc(length, 3);
    status = -2;
    if (!choice) goto release;
    unsigned char *primary = choice+length, *candidate = primary+length;
    // All faces share the primary grid, regardless of their original UPEM.
    while (remaining) {
        if (nf >= 9 || remaining < 2 || metadata[0] <= 0 || metadata[1] < 0) goto release;
        unsigned size = metadata[0], count = metadata[1];
        if (size > font_len || count > 64 || count+2 > remaining) goto release;
        void *blob = blob_create(font_data, size, 1, NULL, NULL);
        void *face = face_create(blob, 0);
        blob_destroy(blob);
        unsigned upem = face_get_upem(face);
        if (!face_get_glyph_count(face) || upem < 16 || upem > 16384) {
            face_destroy(face);
            goto release;
        }
        if (!nf) units = upem;
        faces[nf] = face; // retained by the font
        raster[nf] = (RasterFont){font_data,size,upem,count,metadata+2,NULL,NULL};
        svg[nf] = ot_color_has_svg(face);
        graph[nf] = ot_color_has_paint(face);
        png[nf] = ot_color_has_png(face);
        layers[nf] = ot_color_has_layers(face);
        color[nf] = svg[nf] || graph[nf] || png[nf] || layers[nf];
        void *font = fonts[nf++] = font_create(face);
        face_destroy(face);
        ot_font_set_funcs(font);
        font_set_scale(font, 64*units, 64*units);
        if (count) font_set_var_coords_normalized(font,metadata+2,count);
        metadata += count+2;
        remaining -= count+2;
        font_data += size;
        font_len -= size;
    }
    if (!nf || font_len) goto release;
    if (outlines && live) for (unsigned i=0; i<nf; i++) {
        if (!svg[i]) continue;
        sources[i].blob = face_reference_table(faces[i],RW_SVG_SOURCE);
        unsigned len = 0;
        const char *data = blob_get_data(sources[i].blob,&len);
        if (len && !svg_source_index(&sources[i],data,len)) goto release;
    }
    draw_funcs_set_move_to_func(draw,move_to,NULL,NULL);
    draw_funcs_set_line_to_func(draw,line_to,NULL,NULL);
    draw_funcs_set_quadratic_to_func(draw,quadratic_to,NULL,NULL);
    draw_funcs_set_cubic_to_func(draw,cubic_to,NULL,NULL);
    draw_funcs_set_close_path_func(draw,close_path,NULL,NULL);
    Writer w = {bytes,0,capacity,0};
    put(&w,units*64);
    for (int i=0; i<n; i++) {
        struct rw_run r = runs[i];
        int vertical = direction >= 3 && r.orientation != SIDEWAYS;
        unsigned end = r.start+r.length;
        unsigned cursor = r.rtl ? end : r.start;
        // Probe full runs for coverage, then reshape contiguous spans with
        // surrounding UTF-8 context. Single-face calls skip the probes.
        int probing = nf > 1;
        unsigned probe = 0;
        while (cursor != (r.rtl ? r.start : end)) {
            unsigned first = r.start, last = end, index = probe;
            if (!probing) {
                if (r.rtl) {
                    last = first = cursor;
                    index = choice[first-1];
                    while (first > r.start && choice[first-1] == index) first--;
                    cursor = first;
                } else {
                    first = last = cursor;
                    index = choice[last];
                    while (last < end && choice[last] == index) last++;
                    cursor = last;
                }
                if (index >= WANT_COLOR) index = 0;
            }
            void *font = fonts[index];
            buffer_reset(buffer);
            buffer_set_direction(buffer,vertical ? 6 : r.rtl ? 5 : 4);
            buffer_set_script(buffer,r.script);
            buffer_set_language(buffer,language_from_string(lang,lang_len));
            buffer_add_utf8(buffer,text,length,first,last-first);
            if (!shape_full(font,buffer,NULL,0,NULL) || !buffer_allocation_successful(buffer)) goto release;
            unsigned count, positions;
            const Info *info = buffer_get_glyph_infos(buffer,&count);
            if (count > 65536) goto release;
            if (probing) {
                if (!coverage(index ? candidate : primary, first,last,info,count)) goto release;
                if (!index) {
                    probing = 0;
                    for (unsigned k=first; k<last;) {
                        unsigned end_cluster = k+1;
                        while (end_cluster < last && !primary[end_cluster]) end_cluster++;
                        unsigned selected = primary[k] & MISSING ? UNRESOLVED : 0;
                        // VS16 requests emoji presentation even when the
                        // primary font has a plain text glyph for the base.
                        if (!selected && !color[0]) {
                            for (unsigned b=k; b+3<=end_cluster; b++) {
                                if (!memcmp(text+b,"\xef\xb8\x8f",3)) selected = WANT_COLOR;
                            }
                        }
                        memset(choice+k,selected,end_cluster-k);
                        if (selected) probing = 1;
                        k = end_cluster;
                    }
                } else {
                    probing = select_font(choice,primary,candidate,first,last,index,color[index]);
                }
                if (++probe == nf) probing = 0;
                continue;
            }
            const Position *pos = buffer_get_glyph_positions(buffer,&positions);
            if (count != positions) goto release;
            int32_t extents[12] = {0};
            if (r.orientation) font_get_h_extents(font,extents);
            for (unsigned j=0; j<count; j++) {
                int rotate = r.orientation == SIDEWAYS;
                // Tr uses the font's vertical alternate when it exists.
                if (r.orientation == TRANSFORM_ROTATE) {
                    uint32_t cp, nominal;
                    unsigned k = info[j].cluster;
                    if (k >= length || !rw_scalar((const unsigned char *)text+k,length-k,&cp)) goto release;
                    rotate = font_get_nominal_glyph(font,cp,&nominal) && nominal == info[j].id;
                }
                put(&w,rotate);
                put(&w,rotate ? ((int64_t)extents[0]+extents[1])/2 : 0);
                put(&w,index); put(&w,info[j].id); put(&w,info[j].cluster);
                if (vertical && pos[j].ay == INT32_MIN) goto release;
                put(&w,vertical ? -pos[j].ay : pos[j].ax);
                if (vertical && rotate) {
                    // Centre an untransformed Tr glyph in its vertical cell.
                    int width = font_get_glyph_h_advance(font,info[j].id);
                    put(&w,(-(int64_t)pos[j].ay-width)/2);
                    put(&w,0);
                } else {
                    put(&w,pos[j].dx); put(&w,pos[j].dy);
                }
                int painted = 0;
                unsigned gid = info[j].id;
                if (outlines && graph[index] && ot_color_glyph_has_paint(faces[index],gid)) {
                    painted = raster_glyph(&w,&raster[index],gid,units*64,NULL,0,NULL);
                } else if (outlines && svg[index]) {
                    void *doc = NULL;
                    unsigned len = 0;
                    const char *data = svg_source_document(&sources[index],gid,&len);
                    if (!data) {
                        doc = ot_color_glyph_reference_svg(faces[index],gid);
                        data = blob_get_data(doc,&len);
                    }
                    if (len) {
                        SvgOptions opts = {time_ms,palette,colors,color_len,events,event_len,faces[index],ot_color_palette_get_colors,
                            viewport_width ? (unsigned)viewport_width : raster[index].upem,
                            viewport_height ? (unsigned)viewport_height : raster[index].upem, (unsigned)media};
                        char *xml = NULL;
                        unsigned size = 0;
                        painted = prepare_svg(data,len,&opts,&xml,&size);
                        if (painted == 1) painted = raster_glyph(&w,&raster[index],gid,units*64,xml,size,colors);
                        free(xml);
                    }
                    if (doc) blob_destroy(doc);
                }
                if (painted < 0) { status = w.error ? w.error : painted; goto release; }
                if (outlines && !painted && !paint(&painter,&w,draw,font,faces[index],info[j].id,
                                       png[index],layers[index])) goto release;
                put(&w,0);
                if (w.error) { status = w.error; goto release; }
            }
        }
    }
    status = (int)w.used;
release:
    buffer_destroy(buffer); draw_funcs_destroy(draw);
    for (unsigned i=0; i<nf; i++) {
        if (sources[i].blob) blob_destroy(sources[i].blob);
        if (raster[i].cached) raster[i].destroy(raster[i].cached);
        font_destroy(fonts[i]);
    }
    free(choice); free(runs);
done:
    dlclose(hb);
    return status;
}
