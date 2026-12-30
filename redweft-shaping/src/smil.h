#ifndef REDWEFT_SMIL_H
#define REDWEFT_SMIL_H

#include <ctype.h>
#include <dlfcn.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// Sample the declarative subset used by SVG glyphs. The first three public
// xmlNode fields are stable across the two supported libxml2 ABIs.
typedef struct { void *user; int type; const char *name; } SmilNode;
typedef struct {
    SmilNode *(*first)(SmilNode *), *(*next)(SmilNode *);
    char *(*get)(SmilNode *,const char *);
    void *(*set)(SmilNode *,const char *,const char *);
    void (*unlink)(SmilNode *), (*destroy)(SmilNode *), (*release)(void *);
} SmilXml;

static int smil_number(const char *s, double *v, int clock) {
    char *end;
    *v = strtod(s,&end);
    if (s == end || !isfinite(*v) || fabs(*v) > 1e10) return 0;
    if (clock) {
        if (!strcmp(end,"ms")) return 1;
        if (!strcmp(end,"s") || !*end) { *v *= 1000; return 1; }
    }
    return !*end;
}

static int smil_rgb(const char *s, unsigned *value) {
    if (*s++ != '#') return 0;
    size_t n = strlen(s);
    if ((n != 3 && n != 6) || strspn(s,"0123456789abcdefABCDEF") != n) return 0;
    unsigned v = strtoul(s,NULL,16);
    if (n == 3) v = ((v&0xf00)<<8 | (v&0xf0)<<4 | (v&15))*17;
    *value = v;
    return 1;
}

// Equal-length numeric tuples include transform parameters. Scalar lengths
// can retain a shared unit, e.g. two percentages.
static int smil_mix(char *dst, size_t cap, const char *a, const char *b, double t) {
    unsigned x, y;
    if (smil_rgb(a,&x) && smil_rgb(b,&y)) {
        unsigned color = 0;
        for (int i=0; i<24; i+=8) {
            double c = ((x>>i)&255)*(1-t) + ((y>>i)&255)*t;
            color |= (unsigned)(c+0.500000001)<<i;
        }
        snprintf(dst,cap,"#%06x",color);
        return 1;
    }
    for (int i=0; i<4; i++) {
        char *p, *q;
        double u = strtod(a,&p), v = strtod(b,&q);
        if (p == a || q == b || !isfinite(u) || !isfinite(v)) return 0;
        int n = snprintf(dst,cap,"%s%.10g",i ? " " : "",u*(1-t)+v*t);
        if (n < 0 || (size_t)n >= cap) return 0;
        dst += n;
        cap -= n;
        a = p+strspn(p," ,\t\r\n");
        b = q+strspn(q," ,\t\r\n");
        if (!*a && !*b) return 1;
        if (a == p || b == q) {
            if (i || strcmp(a,b) || strspn(a,"%abcdefghijklmnopqrstuvwxyz") != strlen(a) || strlen(a) >= cap) return 0;
            strcpy(dst,a);
            return 1;
        }
    }
    return 0;
}

static int smil_values(char *s, char **items) {
    int n = 0;
    while (s) {
        char *next = strchr(s,';');
        if (next) *next++ = 0;
        s += strspn(s," \t\r\n");
        size_t len = strlen(s);
        while (len && isspace((unsigned char)s[len-1])) s[--len] = 0;
        if (!len || n == 256) return 0;
        items[n++] = s;
        s = next;
    }
    return n;
}

static int smil_apply(const SmilXml *api, SmilNode *parent, SmilNode *node, double ms) {
    enum { NAME, BEGIN, DUR, REPEAT, FILL, FROM, TO, VALUES, MODE, TYPE, TIMES, HREF, COUNT };
    static const char *keys[COUNT] = {"attributeName","begin","dur","repeatCount","fill",
                                     "from","to","values","calcMode","type","keyTimes","href"};
    int set = !strcmp(node->name,"set"), transform = !strcmp(node->name,"animateTransform");
    char *a[COUNT] = {0};
    int ok = 0;
    for (int i=0; i<COUNT; i++) {
        a[i] = api->get(node,keys[i]);
        if (a[i] && strlen(a[i]) > 8192) goto done;
    }
    if (!a[NAME] || !*a[NAME] || a[HREF] || strspn(a[NAME],"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-") != strlen(a[NAME])) goto done;
    double begin = 0, dur = 0, repeat = 1;
    if (a[BEGIN] && !smil_number(a[BEGIN],&begin,1)) goto done;
    if (ms < begin) { ok = 1; goto done; }
    if (a[DUR] && strcmp(a[DUR],"indefinite")) {
        if (!smil_number(a[DUR],&dur,1) || dur < 0.001) goto done;
    }
    if (a[REPEAT]) {
        if (!strcmp(a[REPEAT],"indefinite")) repeat = INFINITY;
        else if (!smil_number(a[REPEAT],&repeat,0) || repeat <= 0) goto done;
    }
    double cycles = dur ? (ms-begin)/dur : 0;
    int ended = cycles >= repeat;
    if (ended && (!a[FILL] || strcmp(a[FILL],"freeze"))) { ok = 1; goto done; }
    if (ended) cycles = repeat;
    double t = cycles-(unsigned long long)cycles;
    if (ended && !t) t = 1;
    char *items[256] = {a[FROM],a[TO]};
    int n = 2;
    if (set) { items[0] = a[TO]; n = 1; }
    else if (a[VALUES]) n = smil_values(a[VALUES],items);
    else if (!a[FROM]) items[0] = a[FROM] = api->get(parent,a[NAME]);
    if (!n || !items[0] || !items[n-1]) goto done;
    int discrete = a[MODE] && !strcmp(a[MODE],"discrete");
    if (a[MODE] && !discrete && strcmp(a[MODE],"linear")) goto done;
    int at = 0;
    if (n > 1 && a[TIMES]) {
        char *times[256];
        if (smil_values(a[TIMES],times) != n) goto done;
        double prev = 0, local = 0;
        for (int i=0; i<n; i++) {
            double key;
            if (!smil_number(times[i],&key,0) || key < prev || key > 1 || (!i && key)) goto done;
            if (key <= t) at = i;
            else if (i == at+1) local = (t-prev)/(key-prev);
            prev = key;
        }
        if (!discrete && prev != 1) goto done;
        t = local;
    } else {
        t *= discrete ? n : n-1;
        at = (int)t;
        if (at >= n) at = n-1;
        t -= at;
    }
    char value[256], wrapped[320];
    const char *result = items[at];
    if (t && !discrete && at+1 < n) {
        if (!smil_mix(value,sizeof value,items[at],items[at+1],t)) goto done;
        result = value;
    }
    if (transform) {
        const char *type = a[TYPE];
        if (!type || (strcmp(type,"rotate") && strcmp(type,"scale") && strcmp(type,"translate") &&
                      strcmp(type,"skewX") && strcmp(type,"skewY"))) goto done;
        if (strlen(result) > 256) goto done;
        snprintf(wrapped,sizeof wrapped,"%s(%s)",type,result);
        result = wrapped;
    }
    ok = api->set(parent,a[NAME],result) != NULL;
done:
    for (int i=0; i<COUNT; i++) if (a[i]) api->release(a[i]);
    return ok;
}

static int smil_walk(const SmilXml *api, SmilNode *node, unsigned ms, unsigned depth) {
    if (depth > 128) return 0;
    for (SmilNode *p=api->first(node), *next; p; p=next) {
        next = api->next(p);
        if (!strcmp(p->name,"animate") || !strcmp(p->name,"animateTransform") ||
            !strcmp(p->name,"animateColor") || !strcmp(p->name,"set")) {
            if (!smil_apply(api,node,p,ms)) return 0;
            api->unlink(p);
            api->destroy(p);
        } else if (!smil_walk(api,p,ms,depth+1)) return 0;
    }
    return 1;
}

static int rw_sample_svg(const char *xml, unsigned len, unsigned time_ms, char **out, unsigned *out_len) {
    *out = NULL;
    *out_len = 0;
    if (!xml || !len || len > 16777216 || memchr(xml,0,len)) return -2;
    for (unsigned i=0; i+9<=len; i++)
        if (xml[i] == '<' && !memcmp(xml+i,"<!DOCTYPE",9)) return -2;
    void *lib = dlopen("libxml2.so.16",RTLD_NOW | RTLD_LOCAL | RTLD_NODELETE);
    if (!lib) lib = dlopen("libxml2.so.2",RTLD_NOW | RTLD_LOCAL | RTLD_NODELETE);
    if (!lib) return -1;
    int status = -1;
    SmilXml api;
#define SMIL_LOAD(field,name) if (!(api.field = dlsym(lib,name))) goto done
    SMIL_LOAD(first,"xmlFirstElementChild");
    SMIL_LOAD(next,"xmlNextElementSibling");
    SMIL_LOAD(get,"xmlGetProp");
    SMIL_LOAD(set,"xmlSetProp");
    SMIL_LOAD(unlink,"xmlUnlinkNode");
    SMIL_LOAD(destroy,"xmlFreeNode");
#undef SMIL_LOAD
    void (**release)(void *) = dlsym(lib,"xmlFree");
    void *(*read)(const char *,int,const char *,const char *,int) = dlsym(lib,"xmlReadMemory");
    SmilNode *(*root)(void *) = dlsym(lib,"xmlDocGetRootElement");
    void (*dump)(void *,char **,int *) = dlsym(lib,"xmlDocDumpMemory");
    void (*destroy)(void *) = dlsym(lib,"xmlFreeDoc");
    if (!release || !*release || !read || !root || !dump || !destroy) goto done;
    api.release = *release;
    status = -2;
    // XML_PARSE_NONET | XML_PARSE_NOERROR | XML_PARSE_NOWARNING. No DTD
    // loading or entity expansion. Explicit UTF-8 prevents encoding switches.
    void *doc = read(xml,(int)len,NULL,"UTF-8",2048|32|64);
    if (doc) {
        SmilNode *svg = root(doc);
        if (svg && !strcmp(svg->name,"svg") && smil_walk(&api,svg,time_ms,0)) {
            char *data = NULL;
            int n = 0;
            dump(doc,&data,&n);
            if (data && n > 0 && n <= 16777216) {
                *out = malloc(n+1);
                if (*out) {
                    memcpy(*out,data,n);
                    (*out)[n] = 0;
                    *out_len = n;
                    status = 1;
                }
            }
            if (data) api.release(data);
        }
        destroy(doc);
    }
done:
    dlclose(lib);
    return status;
}
#endif
