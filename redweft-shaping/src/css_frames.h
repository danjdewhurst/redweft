#ifndef REDWEFT_CSS_FRAMES_H
#define REDWEFT_CSS_FRAMES_H

// Sheets own all parsed strings. An inline style lives until its descendants
// have computed inherited custom properties.
typedef struct { char *name, *property, *value; double offset; } CssStop;
typedef struct { char *key, *value; int important; } CssDeclaration;
typedef struct { char *selector; unsigned layer, first, count; } CssRule;
typedef struct {
    char *sheets[32];
    CssStop stops[1024];
    CssRule rules[256];
    CssDeclaration fields[2048];
    char *layers[64];
    unsigned sheets_n, stops_n, rules_n, bytes, layers_n, fields_n;
    const SvgOptions *opts;
    int has_vars, attr_selectors;
} CssBook;

static char *css_trim(char *s) {
    s += strspn(s," \t\r\n");
    size_t n = strlen(s);
    while (n && isspace((unsigned char)s[n-1])) s[--n] = 0;
    return s;
}

static char *css_take(char **s, char sep) {
    char *head = *s, *end = strchr(head,sep);
    if (end) *end++ = 0;
    *s = end;
    return css_trim(head);
}

#include "timing.h"

static int css_keyframes(CssBook *book, char *name, char *body) {
    // Only active media blocks reach this parser. A later definition replaces
    // the entire previous block, including timing functions and omitted stops.
    unsigned keep=0;
    for (unsigned i=0;i<book->stops_n;i++) {
        if (strcmp(book->stops[i].name,name)) book->stops[keep++]=book->stops[i];
    }
    book->stops_n=keep;
    while (*body) {
        char *list = css_take(&body,'{');
        if (!body) return !*list;
        char *fields = css_take(&body,'}');
        if (!body) return 0;
        double offsets[64];
        unsigned count = 0;
        while (list) {
            char *key = css_take(&list,',');
            size_t n = strlen(key);
            double pct;
            if (!strcmp(key,"from")) pct = 0;
            else if (!strcmp(key,"to")) pct = 100;
            else {
                if (!n || key[n-1] != '%') return 0;
                key[n-1] = 0;
                if (!smil_number(key,&pct,0) || pct < 0 || pct > 100) return 0;
            }
            if (count == 64) return 0;
            offsets[count++] = pct/100;
        }
        while (fields) {
            char *value = css_take(&fields,';');
            if (!*value) continue;
            char *prop = css_take(&value,':');
            if (!value || !*prop || strlen(prop)>64 || strlen(value)>256) return 0;
            for (unsigned i=0; i<count; i++) {
                if (book->stops_n == 1024) return 0;
                book->stops[book->stops_n++] = (CssStop){name,prop,css_trim(value),offsets[i]};
            }
        }
    }
    return 1;
}

// Never turn arbitrary stylesheet keys into XML attributes.
static int css_presentation(const char *key) {
    static const char *names[] = {
        "alignment-baseline","baseline-shift","clip","clip-path","clip-rule","color",
        "color-interpolation","color-interpolation-filters","color-rendering","cursor",
        "direction","display","dominant-baseline","fill","fill-opacity","fill-rule",
        "filter","flood-color","flood-opacity","font-family","font-size","font-stretch",
        "font-style","font-variant","font-weight","image-rendering","letter-spacing",
        "lighting-color","marker-end","marker-mid","marker-start","mask","opacity",
        "overflow","paint-order","pointer-events","shape-rendering","stop-color",
        "stop-opacity","stroke","stroke-dasharray","stroke-dashoffset","stroke-linecap",
        "stroke-linejoin","stroke-miterlimit","stroke-opacity","stroke-width","text-anchor",
        "text-decoration","text-rendering","transform","transform-origin","unicode-bidi",
        "vector-effect","visibility","word-spacing","writing-mode",
        "x","y","cx","cy","r","rx","ry","width","height","d"
    };
    for (size_t i=0;i<sizeof names/sizeof *names;i++) if (!strcmp(key,names[i])) return 1;
    return 0;
}

#include "css_selectors.h"
#include "css_cascade.h"
#endif
