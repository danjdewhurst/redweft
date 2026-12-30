#ifndef REDWEFT_SHAPING_RUNS_H
#define REDWEFT_SHAPING_RUNS_H

#include <dlfcn.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

struct rw_run { unsigned start, length, script; int rtl, orientation; };

// Decode a scalar without losing its byte position in the original UTF-8.
static int rw_scalar(const unsigned char *s, size_t left, uint32_t *value) {
    unsigned b = s[0];
    if (b < 0x80) { *value = b; return 1; }
    if (b < 0xc2 || b > 0xf4) return 0;
    unsigned n = b < 0xe0 ? 2 : b < 0xf0 ? 3 : 4;
    if (n > left) return 0;
    uint32_t c = b & (0x7f >> n);
    for (unsigned i = 1; i < n; i++) {
        if ((s[i] & 0xc0) != 0x80) return 0;
        c = (c << 6) | (s[i] & 0x3f);
    }
    if ((n == 3 && c < 0x800) || (n == 4 && c < 0x10000) ||
        (c >= 0xd800 && c <= 0xdfff) || c > 0x10ffff) return 0;
    *value = c;
    return (int)n;
}

#include "unicode.h"

// One line, one paragraph. The caller reserves length + 1 entries. FriBidi
// orders the runs, but HarfBuzz must see the original logical text in each.
static int rw_runs(void *hb, const char *text, size_t length, int direction,
                   struct rw_run *out) {
    if (length > 16384 || direction < 0 || direction > 4) return -2;
    if (!length) return 0;
    if (!text || !out) return -2;
    if (!hb) return -1;
    void *(*unicode_default)(void) = dlsym(hb, "hb_unicode_funcs_get_default");
    unsigned (*script)(void *, uint32_t) = dlsym(hb, "hb_unicode_script");
    if (!unicode_default || !script) return -1;
#ifdef __APPLE__
    void *bidi = dlopen("libfribidi.0.dylib", RTLD_NOW | RTLD_LOCAL);
#else
    void *bidi = dlopen("libfribidi.so.0", RTLD_NOW | RTLD_LOCAL);
#endif
    if (!bidi) return -1;
    signed char (*log2vis)(const uint32_t *, int, uint32_t *, uint32_t *,
                           int *, int *, signed char *) = dlsym(bidi, "fribidi_log2vis");
    if (!log2vis) { dlclose(bidi); return -1; }

    int count = -2;
    uint32_t *chars = malloc(length * sizeof(*chars));
    int *logical = malloc(length * sizeof(*logical));
    signed char *levels = malloc(length);
    struct marker { unsigned offset, script, end; };
    struct marker *marks = calloc(length + 1, sizeof(*marks));
    unsigned char *orientation = calloc(length,1);
    if (!orientation || !chars || !logical || !levels || !marks) goto done;
    if (direction == 4 && rw_boundaries(text,length,NULL,orientation)) { count = -1; goto done; }
    void *unicode = unicode_default();
    int n = 0;
    for (size_t byte = 0; byte < length; n++) {
        int size = rw_scalar((const unsigned char *)text + byte, length - byte, &chars[n]);
        if (!size) goto done;
        marks[n].offset = (unsigned)byte;
        marks[n].script = script(unicode, chars[n]);
        byte += size;
    }
    marks[n].offset = (unsigned)length;
    // FriBidiParType constants ON (first strong), LTR and RTL.
    static const uint32_t bases[] = { 0x40, 0x110, 0x111 };
    uint32_t base = bases[direction >= 3 ? 1 : direction];
    if (direction == 3) {
        // Upright vertical columns follow logical order throughout.
        memset(levels, 0, n);
        for (int i = 0; i < n; i++) logical[i] = i;
    } else if (!log2vis(chars, n, &base, NULL, NULL, logical, levels)) goto done;

    // Common, inherited and unknown characters follow the preceding script,
    // or the next strong script at the beginning of an embedding level.
    enum { Zyyy = 0x5a797979, Zinh = 0x5a696e68, Zzzz = 0x5a7a7a7a };
    for (int i = 0; i < n;) {
        int start = i;
        unsigned tag = Zyyy;
        int mode = orientation[marks[start].offset];
        while (i < n && levels[i] == levels[start] && orientation[marks[i].offset] == mode) {
            unsigned current = marks[i].script;
            if (current != Zyyy && current != Zinh && current != Zzzz) {
                if (tag != Zyyy && current != tag) break;
                tag = current;
            }
            i++;
        }
        marks[start].script = tag;
        marks[start].end = marks[i].offset;
    }
    count = 0;
    for (int i = 0; i < n; i++) {
        int j = logical[i];
        if (j < 0 || j >= n) { count = -2; goto done; }
        struct marker m = marks[j];
        if (m.end) out[count++] = (struct rw_run){
            m.offset, m.end - m.offset, m.script, levels[j] & 1, orientation[m.offset]
        };
    }
done:
    free(orientation);
    free(marks);
    free(levels);
    free(logical);
    free(chars);
    dlclose(bidi);
    return count;
}
#endif
