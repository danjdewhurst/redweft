#ifndef REDWEFT_SVG_SOURCE_H
#define REDWEFT_SVG_SOURCE_H

// cascade.py stores the unmodified OpenType SVG table under this private tag.
// Keep the HarfBuzz blob alive while the record offsets borrow its bytes.
enum { RW_SVG_SOURCE = 0x52577376 }; // RWsv
typedef struct {
    void *blob;
    const unsigned char *list;
    unsigned count;
} SvgSource;

static unsigned svg_u16(const unsigned char *p) {
    return (unsigned)p[0]<<8 | p[1];
}

static unsigned svg_u32(const unsigned char *p) {
    return svg_u16(p)<<16 | svg_u16(p+2);
}

static int svg_source_index(SvgSource *source, const char *data, unsigned len) {
    const unsigned char *p = (const unsigned char *)data;
    if (len < 12 || svg_u16(p) || svg_u32(p+6)) return 0;
    unsigned offset = svg_u32(p+2);
    if (offset < 10 || offset > len-2) return 0;
    p += offset;
    len -= offset;
    unsigned count = svg_u16(p), end = 2+12*count;
    if (!count || end > len) return 0;
    unsigned previous = 0;
    for (unsigned i=0; i<count; i++) {
        const unsigned char *entry = p+2+12*i;
        unsigned first = svg_u16(entry), last = svg_u16(entry+2);
        unsigned start = svg_u32(entry+4), size = svg_u32(entry+8);
        if (first > last || (i && first <= previous) || start < end ||
            start > len || !size || size > len-start || size > MAX_DOCUMENT) return 0;
        previous = last;
    }
    source->list = p;
    source->count = count;
    return 1;
}

static const char *svg_source_document(const SvgSource *source, unsigned gid, unsigned *len) {
    unsigned lo = 0, hi = source->count;
    while (lo < hi) {
        unsigned mid = (lo+hi)/2;
        const unsigned char *entry = source->list+2+12*mid;
        if (gid < svg_u16(entry)) hi = mid;
        else if (gid > svg_u16(entry+2)) lo = mid+1;
        else {
            *len = svg_u32(entry+8);
            return (const char *)source->list+svg_u32(entry+4);
        }
    }
    *len = 0;
    return NULL;
}

#endif
