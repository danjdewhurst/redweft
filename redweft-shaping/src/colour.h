// Paint colour glyphs in font order. Bitmap strikes retain their original
// PNG data and bearings. COLR v0 layers use palette zero and the text fill.
typedef struct { unsigned glyph, color_index; } Layer;
typedef struct {
    void *(*png)(void *, unsigned);
    const char *(*data)(void *,unsigned *);
    void (*destroy)(void *);
    int (*bounds)(void *,unsigned,int32_t *);
    unsigned (*layers)(void *,unsigned,unsigned,unsigned *,Layer *);
    unsigned (*colors)(void *,unsigned,unsigned,unsigned *,uint32_t *);
    int (*outline)(void *, unsigned, void *, void *);
} Painter;

static int paint(const Painter *p, Writer *w, void *draw, void *font, void *face,
                 unsigned glyph, int png, int layers) {
    if (png) {
        void *blob = p->png(font,glyph);
        unsigned len = 0;
        const char *data = p->data(blob,&len);
        if (len) {
            int32_t box[4];
            if (!p->bounds(font,glyph,box) || len > 4194304) w->error = -2;
            else {
                put(w,'P');
                for (int i = 0; i < 4; i++) put(w,box[i]);
                put(w,len);
                if (len > w->capacity-w->used) w->error = -3;
                if (!w->error) {
                    memcpy(w->bytes+w->used,data,len);
                    w->used += len;
                }
            }
        }
        p->destroy(blob);
        if (len) return 1;
    }
    if (layers) {
        Layer records[256];
        unsigned count = 256;
        unsigned total = p->layers(face,glyph,0,&count,records);
        if (total != count) return 0;
        for (unsigned i = 0; i < count && !w->error; i++) {
            unsigned index = records[i].color_index;
            if (index == 0xffff) put(w,'T');
            else {
                uint32_t color;
                unsigned n = 1;
                p->colors(face,0,index,&n,&color);
                if (n != 1) return 0;
                put(w,'F');
                // hb_color_t is 0xBBGGRRAA. The wire format is little endian.
                put(w,color);
            }
            if (!p->outline(font,records[i].glyph,draw,w)) return 0;
        }
        if (count) return 1;
    }
    // Bitmap-only fonts also contain blank glyphs such as spaces.
    if (p->outline(font,glyph,draw,w)) return 1;
    int32_t box[4];
    return png && (!p->bounds(font,glyph,box) || !box[2] || !box[3]);
}
