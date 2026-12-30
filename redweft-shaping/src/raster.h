#include "svg_font.h"
#include <pthread.h>

// Cairo can retain a scaled font after the shaping call returns. Attach a
// FreeType library to each Cairo face, and share immutable font bytes
// across cached faces. A large emoji font can otherwise cost 25 MiB per line.
typedef struct FontBytes {
    struct FontBytes *next;
    unsigned size, refs;
    char data[];
} FontBytes;
static FontBytes *live_fonts;
static pthread_mutex_t font_lock = PTHREAD_MUTEX_INITIALIZER;

static FontBytes *retain_bytes(const char *data, unsigned size) {
    pthread_mutex_lock(&font_lock);
    FontBytes *b = live_fonts;
    while (b && (b->size != size || memcmp(b->data,data,size))) b = b->next;
    if (b) b->refs++;
    else {
        b = malloc(sizeof(*b)+size);
        if (b) {
            b->next = live_fonts;
            b->size = size;
            b->refs = 1;
            memcpy(b->data,data,size);
            live_fonts = b;
        }
    }
    pthread_mutex_unlock(&font_lock);
    return b;
}

static void release_bytes(FontBytes *b) {
    pthread_mutex_lock(&font_lock);
    if (!--b->refs) {
        FontBytes **link = &live_fonts;
        while (*link != b) link = &(*link)->next;
        *link = b->next;
        free(b);
    }
    pthread_mutex_unlock(&font_lock);
}

typedef struct {
    void *library, *face;
    int (*close_face)(void *);
    int (*close_library)(void *);
    FontBytes *bytes;
} OwnedFont;

static void free_owned(void *ptr) {
    OwnedFont *f = ptr;
    if (f->face) f->close_face(f->face);
    if (f->library) f->close_library(f->library);
    if (f->bytes) release_bytes(f->bytes);
    free(f);
}

typedef struct {
    const char *data;
    unsigned size, upem, count;
    const int *coords;
    void *cached;
    void (*destroy)(void *);
} RasterFont;

#define LOAD(lib,type,name,args) type (*name) args = dlsym(lib,#name); if (!name) goto done
static int open_color_face(void *lib, RasterFont *font) {
    static const int key = 0;
    if (font->cached) return 1;
    int result = -1;
    LOAD(lib,int,cairo_version,(void));
    if (cairo_version() < 11800) goto done;
    LOAD(lib,int,FT_Init_FreeType,(void **));
    LOAD(lib,int,FT_Done_FreeType,(void *));
    LOAD(lib,int,FT_New_Memory_Face,(void *,const char *,long,long,void **));
    LOAD(lib,int,FT_Done_Face,(void *));
    LOAD(lib,int,FT_Set_Var_Blend_Coordinates,(void *,unsigned,long *));
    LOAD(lib,void *,cairo_ft_font_face_create_for_ft_face,(void *,int));
    LOAD(lib,int,cairo_font_face_set_user_data,(void *,const int *,void *,void (*)(void *)));
    LOAD(lib,void,cairo_font_face_destroy,(void *));
    result = -2;
    OwnedFont *f = calloc(1,sizeof(*f));
    if (!f) goto done;
    f->close_face = FT_Done_Face;
    f->close_library = FT_Done_FreeType;
    f->bytes = retain_bytes(font->data,font->size);
    if (!f->bytes) goto fail;
    if (FT_Init_FreeType(&f->library) ||
        FT_New_Memory_Face(f->library,f->bytes->data,font->size,0,&f->face)) goto fail;
    if (font->count) {
        long coords[64];
        for (unsigned i=0; i<font->count; i++) coords[i] = font->coords[i]*4L;
        if (FT_Set_Var_Blend_Coordinates(f->face,font->count,coords)) goto fail;
    }
    void *face = cairo_ft_font_face_create_for_ft_face(f->face,0);
    if (cairo_font_face_set_user_data(face,&key,f,free_owned)) {
        cairo_font_face_destroy(face);
        goto fail;
    }
    font->cached = face;
    font->destroy = cairo_font_face_destroy;
    return 1;
fail:
    free_owned(f);
done:
    return result;
}

static int write_png(void *ptr, const unsigned char *data, unsigned len) {
    Writer *w = ptr;
    if (len > w->capacity-w->used) { w->error = -3; return 11; }
    memcpy(w->bytes+w->used,data,len);
    w->used += len;
    return 0;
}

// Render in a bounded three-em square, crop transparent margins, then send
// the existing PNG strike record with bearings on the shared shaping grid.
static int raster_glyph(Writer *w, RasterFont *font, unsigned glyph, int grid,
                        const char *svg, unsigned len, const char *foreground) {
    enum { EM = 192, SIDE = EM*3 };
    typedef struct { unsigned long index; double x,y; } CairoGlyph;
    void *lib = dlopen("libcairo.so.2",RTLD_NOW | RTLD_LOCAL | RTLD_NODELETE);
    if (!lib) return -1;
    int result = -1;
    LOAD(lib,void *,cairo_image_surface_create_for_data,(unsigned char *,int,int,int,int));
    LOAD(lib,void,cairo_surface_destroy,(void *));
    LOAD(lib,void,cairo_surface_flush,(void *));
    LOAD(lib,void *,cairo_create,(void *));
    LOAD(lib,void,cairo_destroy,(void *));
    LOAD(lib,int,cairo_status,(void *));
    LOAD(lib,void,cairo_translate,(void *,double,double));
    LOAD(lib,void,cairo_scale,(void *,double,double));
    LOAD(lib,void,cairo_set_font_face,(void *,void *));
    LOAD(lib,void,cairo_set_font_size,(void *,double));
    LOAD(lib,void,cairo_show_glyphs,(void *,const CairoGlyph *,int));
    LOAD(lib,int,cairo_surface_write_to_png_stream,(void *,int (*)(void *,const unsigned char *,unsigned),void *));
    if (!svg && (result = open_color_face(lib,font)) != 1) goto done;
    result = -2;
    uint32_t *pixels = calloc(SIDE*SIDE,sizeof(*pixels));
    if (!pixels) goto done;
    void *surface = cairo_image_surface_create_for_data((unsigned char *)pixels,0,SIDE,SIDE,SIDE*4);
    void *cr = cairo_create(surface);
    if (svg) {
        cairo_translate(cr,EM,2*EM);
        cairo_scale(cr,(double)EM/font->upem,(double)EM/font->upem);
        result = rw_svg(cr,svg,len,glyph,font->upem,foreground);
    } else {
        CairoGlyph g = {glyph,EM,2*EM};
        cairo_set_font_face(cr,font->cached);
        cairo_set_font_size(cr,EM);
        cairo_show_glyphs(cr,&g,1);
        result = 1;
    }
    if (cairo_status(cr)) result = -2;
    cairo_destroy(cr);
    cairo_surface_flush(surface);
    cairo_surface_destroy(surface);
    if (result == 1) {
        int left=SIDE, top=SIDE, right=0, bottom=0;
        for (int y=0; y<SIDE; y++) for (int x=0; x<SIDE; x++) {
            if (!(pixels[y*SIDE+x] >> 24)) continue;
            if (x < left) left=x;
            if (y < top) top=y;
            if (x >= right) right=x+1;
            if (y >= bottom) bottom=y+1;
        }
        if (right) {
            put(w,'P');
            put(w,(left-EM)*grid/EM); put(w,(2*EM-top)*grid/EM);
            put(w,(right-left)*grid/EM); put(w,(top-bottom)*grid/EM);
            size_t offset = w->used;
            put(w,0);
            if (!w->error) {
                void *crop = cairo_image_surface_create_for_data((unsigned char *)(pixels+top*SIDE+left),
                    0,right-left,bottom-top,SIDE*4);
                if (cairo_surface_write_to_png_stream(crop,write_png,w)) result = -2;
                cairo_surface_destroy(crop);
                size_t end = w->used;
                w->used = offset;
                put(w,end-offset-4);
                w->used = end;
            }
        }
    }
    free(pixels);
done:
    dlclose(lib);
    return result;
}
#undef LOAD
