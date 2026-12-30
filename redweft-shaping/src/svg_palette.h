// Resolve the OpenType var(--colorN, fallback) convention before passing
// presentation attributes or style declarations to librsvg.
#include <zlib.h>
#include <stdio.h>

typedef struct {
    int time_ms, palette;
    const char *colors; // six foreground digits, then fixed-width RGBA entries
    size_t length;
    const char *events;
    size_t event_len;
    void *face;
    unsigned (*lookup)(void *,unsigned,unsigned,unsigned *,uint32_t *);
    unsigned width, height, media;
} SvgOptions;

enum { MAX_DOCUMENT = 16777216 };

static int resolve_color(const SvgOptions *opts, unsigned slot, char *out) {
    size_t offset = 6+8*slot;
    out[0] = '#';
    if (offset+8 <= opts->length && opts->colors[offset] != '-') {
        memcpy(out+1,opts->colors+offset,8);
        return 1;
    }
    uint32_t value;
    unsigned count = 1;
    opts->lookup(opts->face,opts->palette,slot,&count,&value);
    if (count != 1) return 0;
    // HarfBuzz packs colours as BBGGRRAA.
    snprintf(out+1,9,"%02x%02x%02x%02x",(value>>8)&255,(value>>16)&255,value>>24,value&255);
    return 1;
}

static int css_space(char c) {
    return c == ' ' || c == '\t' || c == '\r' || c == '\n';
}

static void resolve_palette(char *xml, const SvgOptions *opts) {
    // Every supported reference is longer than the replacement. Compact in
    // place, preserving unrecognised CSS and balanced function fallbacks.
    char *dst = xml;
    const char *p = xml;
    while (*p) {
        if (strncmp(p,"var(",4)) { *dst++ = *p++; continue; }
        const char *s = p+4;
        while (css_space(*s)) s++;
        if (strncmp(s,"--color",7)) { *dst++ = *p++; continue; }
        s += 7;
        const char *digits = s;
        unsigned slot = 0;
        while (*s >= '0' && *s <= '9' && slot <= 65535) slot = slot*10+(*s++-'0');
        if (digits == s || slot > 65535) { *dst++ = *p++; continue; }
        while (css_space(*s)) s++;
        const char *fallback = NULL;
        if (*s == ',') {
            fallback = ++s;
            int depth = 0;
            while (*s && (*s != ')' || depth)) {
                if (*s == '(') depth++;
                if (*s == ')') depth--;
                s++;
            }
        }
        if (*s != ')') { *dst++ = *p++; continue; }
        char hex[10];
        if (resolve_color(opts,slot,hex)) {
            unsigned n = (hex[7] == 'f' || hex[7] == 'F') &&
                         (hex[8] == 'f' || hex[8] == 'F') ? 7 : 9;
            memcpy(dst,hex,n);
            dst += n;
        } else if (fallback) {
            memmove(dst,fallback,s-fallback);
            dst += s-fallback;
        } else {
            memcpy(dst,"currentColor",12);
            dst += 12;
        }
        p = s+1;
    }
    *dst = 0;
}

#include "smil.h"

static int prepare_svg(const char *src, unsigned len, const SvgOptions *opts,
                       char **out, unsigned *size) {
    int gzip = len >= 2 && (unsigned char)src[0] == 31 && (unsigned char)src[1] == 139;
    if (len > MAX_DOCUMENT) return -2;
    char *xml = malloc((gzip ? MAX_DOCUMENT : len)+1);
    if (!xml) return -2;
    if (gzip) {
        z_stream z = {0};
        z.next_in = (Bytef *)src;
        z.avail_in = len;
        z.next_out = (Bytef *)xml;
        z.avail_out = MAX_DOCUMENT;
        if (inflateInit2(&z,31) != Z_OK) { free(xml); return -2; }
        int status = inflate(&z,Z_FINISH);
        len = z.total_out;
        inflateEnd(&z);
        if (status != Z_STREAM_END) { free(xml); return -2; }
    } else memcpy(xml,src,len);
    if (memchr(xml,0,len)) { free(xml); return -2; }
    xml[len] = 0;
    // Plain OpenType palette values keep the lightweight non-XML path.
    int cascade = css_has_math(xml) || strstr(xml,"<style") || strstr(xml,":style") || strstr(xml,"@keyframes") ||
                  (strstr(xml,"--") && strstr(xml,"style="));
    if (!cascade && strstr(xml,"var(")) resolve_palette(xml,opts);
    if (cascade || strstr(xml,"<animate") || strstr(xml,"<set") || strstr(xml,":animate") || strstr(xml,":set")) {
        int status = rw_sample_svg(xml,strlen(xml),opts,cascade,out,size);
        free(xml);
        return status;
    }
    *out = xml;
    *size = strlen(xml);
    return 1;
}
