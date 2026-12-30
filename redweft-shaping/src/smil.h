#ifndef REDWEFT_SMIL_H
#define REDWEFT_SMIL_H

#include <ctype.h>
#include <dlfcn.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// Public xmlNode prefix, shared by the supported libxml2 ABIs.
typedef struct SmilNode {
    void *user;
    int type;
    const char *name;
    struct SmilNode *children, *last, *parent, *next, *prev;
} SmilNode;
typedef struct EventLog EventLog;
typedef struct {
    const EventLog *events;
    size_t *attribute_budget;
    unsigned time_ms;
    SmilNode *root;
    SmilNode *(*copy)(SmilNode *,int);
    char *(*content)(SmilNode *);
    void (*replace)(SmilNode *,const char *);
    SmilNode *(*first)(SmilNode *), *(*next)(SmilNode *);
    char *(*get)(SmilNode *,const char *);
    void *(*set)(SmilNode *,const char *,const char *);
    void (*unlink)(SmilNode *), (*destroy)(SmilNode *), (*release)(void *);
} SmilXml;

// All selector views share the same per-document expansion allowance. Charge
// even temporary values before libxml allocates or replaces an attribute.
static int smil_set(const SmilXml *api, SmilNode *node, const char *name, const char *value) {
    size_t bytes = strlen(name) + strlen(value) + 4;
    if (bytes > *api->attribute_budget) return 0;
    *api->attribute_budget -= bytes;
    return api->set(node,name,value) != NULL;
}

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
    if ((n!=3 && n!=4 && n!=6 && n!=8) || strspn(s,"0123456789abcdefABCDEF")!=n) return 0;
    unsigned v = strtoul(s,NULL,16);
    if (n<=4) {
        unsigned expanded=0;
        for (size_t i=0;i<n;i++) expanded |= ((v>>(4*i))&15)*17u<<(8*i);
        v=expanded;
    }
    *value = n==3 || n==6 ? (v<<8)|255 : v;
    return 1;
}

// Equal-length numeric tuples include transform parameters. Scalar lengths
// can retain a shared unit, e.g. two percentages.
static int smil_weighted(char *dst, size_t cap, const char *a, const char *b, double wa, double wb) {
    unsigned x, y;
    if (smil_rgb(a,&x) && smil_rgb(b,&y)) {
        unsigned color = 0;
        for (int i=0; i<32; i+=8) {
            double c = ((x>>i)&255)*wa + ((y>>i)&255)*wb;
            c = fmax(0,fmin(255,c));
            color |= (unsigned)(c+0.500000001)<<i;
        }
        if ((color&255)==255) return snprintf(dst,cap,"#%06x",color>>8)==7 && cap>=8;
        return snprintf(dst,cap,"#%08x",color)==9 && cap>=10;
    }
    for (int i=0; i<4; i++) {
        char *p, *q;
        double u = strtod(a,&p), v = strtod(b,&q);
        if (p == a || q == b || !isfinite(u) || !isfinite(v)) return 0;
        double result = u*wa+v*wb;
        if (!isfinite(result)) return 0;
        int n = snprintf(dst,cap,"%s%.10g",i ? " " : "",result);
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

static int smil_mix(char *dst, size_t cap, const char *a, const char *b, double t) {
    return smil_weighted(dst,cap,a,b,1-t,t);
}

static int smil_sum(char *dst, size_t cap, const char *a, const char *b, double k) {
    return smil_weighted(dst,cap,a,b,1,k);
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

#include "event_time.h"
#include "motion.h"
#include "css_frames.h"

// Check all intervals, including those after the sampled time.
static int smil_spline(char *list, int intervals, int at, double *t) {
    char *splines[256];
    if (!list || smil_values(list,splines) != intervals) return 0;
    for (int i=0; i<intervals; i++) {
        char *p = splines[i];
        double c[4];
        for (int j=0; j<4; j++) {
            char *end;
            c[j] = strtod(p,&end);
            if (p == end || !(c[j] >= 0 && c[j] <= 1)) return 0;
            p = end + strspn(end," \t\r\n");
            if (j < 3 && *p == ',') p++;
            else if (j < 3 && p == end) return 0;
        }
        if (*p) return 0;
        if (i == at) *t = rw_bezier(*t,c[0],c[1],c[2],c[3]);
    }
    return 1;
}

static int smil_apply(const EventLog *events, const SmilXml *api, SmilNode *parent, SmilNode *node, double ms) {
    enum { NAME, BEGIN, DUR, REPEAT, FILL, FROM, TO, VALUES, MODE, TYPE, TIMES, HREF, END, BY, ADD, ACC, SPLINES, COUNT };
    static const char *keys[COUNT] = {"attributeName","begin","dur","repeatCount","fill",
                                     "from","to","values","calcMode","type","keyTimes","href","end",
                                     "by","additive","accumulate","keySplines"};
    int motion = !strcmp(node->name,"animateMotion");
    int set = !strcmp(node->name,"set"), transform = !strcmp(node->name,"animateTransform");
    char *a[COUNT] = {0}, *base = NULL;
    int ok = 0;
    for (int i=0; i<COUNT; i++) {
        a[i] = api->get(node,keys[i]);
        if (a[i] && strlen(a[i]) > 8192) goto done;
    }
    if (a[HREF] || (!motion && (!a[NAME] || !*a[NAME] || strspn(a[NAME],"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-") != strlen(a[NAME])))) goto done;
    double begin = 0, dur = 0, repeat = 1;
    if (a[BEGIN] && !event_time(events,a[BEGIN],ms,0,0,&begin)) goto done;
    if (!isfinite(begin) || ms < begin) { ok = 1; goto done; }
    if (a[DUR] && strcmp(a[DUR],"indefinite")) {
        if (!smil_number(a[DUR],&dur,1) || dur < 0.001) goto done;
    }
    if (a[REPEAT]) {
        if (!strcmp(a[REPEAT],"indefinite")) repeat = INFINITY;
        else if (!smil_number(a[REPEAT],&repeat,0) || repeat <= 0) goto done;
    }
    double end = INFINITY;
    if (a[END] && !event_time(events,a[END],ms,begin,1,&end)) goto done;
    double cycles = dur ? ((ms < end ? ms : end)-begin)/dur : 0;
    int ended = cycles >= repeat || ms >= end;
    if (ended && (!a[FILL] || strcmp(a[FILL],"freeze"))) { ok = 1; goto done; }
    if (cycles > repeat) cycles = repeat;
    double iterations = floor(cycles), t = cycles-iterations;
    if (ended && cycles > 0 && !t) { t = 1; iterations--; }
    int add = a[ADD] && !strcmp(a[ADD],"sum");
    int accumulate = a[ACC] && !strcmp(a[ACC],"sum");
    if ((a[ADD] && !add && strcmp(a[ADD],"replace")) ||
        (a[ACC] && !accumulate && strcmp(a[ACC],"none"))) goto done;
    int spline = a[MODE] && !strcmp(a[MODE],"spline");
    if (motion) {
        if (spline && !smil_spline(a[SPLINES],1,0,&t)) goto done;
        ok = apply_motion(api,parent,node,t,accumulate ? iterations : 0);
        goto done;
    }
    char zero[256], endpoint[256];
    char *items[256] = {a[FROM],a[TO]};
    int n = 2;
    if (set) { items[0] = a[TO]; n = 1; add = accumulate = 0; }
    else if (a[VALUES]) n = smil_values(a[VALUES],items);
    else if (!a[TO] && a[BY]) {
        if (!a[FROM]) {
            // A by-only animation always adds its delta to the current value.
            if (!smil_weighted(zero,sizeof zero,a[BY],a[BY],0,0)) goto done;
            items[0] = zero;
            items[1] = a[BY];
            add = 1;
        } else {
            if (!smil_sum(endpoint,sizeof endpoint,a[FROM],a[BY],1)) goto done;
            items[1] = endpoint;
        }
    } else if (!a[FROM]) {
        // A to-only animation already interpolates from the underlying value.
        add = accumulate = 0;
        items[0] = base = api->get(parent,a[NAME]);
    }
    if (add) base = api->get(parent,a[NAME]);
    if (base && strlen(base) > 8192) goto done;
    if (transform && !a[FROM] && a[TO] && !a[VALUES] && a[TYPE]) {
        // A matching transform supplies parameters, not the function name.
        // Other transform types start from a zero tuple.
        size_t len = strlen(a[TYPE]);
        if (base && !strncmp(base,a[TYPE],len) && base[len] == '(') {
            items[0] = base+len+1;
            char *close = strchr(items[0],')');
            if (!close || close[1]) goto done;
            *close = 0;
        } else {
            if (!smil_weighted(zero,sizeof zero,a[TO],a[TO],0,0)) goto done;
            items[0] = zero;
        }
    }
    if (!n || !items[0] || !items[n-1]) goto done;
    int discrete = a[MODE] && !strcmp(a[MODE],"discrete");
    if (a[MODE] && !discrete && !spline && strcmp(a[MODE],"linear")) goto done;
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
    if (spline && !smil_spline(a[SPLINES],n-1,at,&t)) goto done;
    char value[256], repeated[256], composed[256], wrapped[8512];
    const char *result = items[at];
    if (t && !discrete && at+1 < n) {
        if (!smil_mix(value,sizeof value,items[at],items[at+1],t)) goto done;
        result = value;
    }
    if (accumulate && iterations) {
        if (!smil_sum(repeated,sizeof repeated,result,items[n-1],iterations)) goto done;
        result = repeated;
    }
    if (transform) {
        const char *type = a[TYPE];
        if (!type || (strcmp(type,"rotate") && strcmp(type,"scale") && strcmp(type,"translate") &&
                      strcmp(type,"skewX") && strcmp(type,"skewY"))) goto done;
        if (strlen(result) > 256) goto done;
        const char *prefix = add && base && strcmp(base,"none") ? base : "";
        snprintf(wrapped,sizeof wrapped,"%s%s%s(%s)",prefix,*prefix ? " " : "",type,result);
        result = wrapped;
    } else if (add) {
        const char *underlying = base;
        if (!underlying && (!strcmp(a[NAME],"opacity") || !strcmp(a[NAME],"fill-opacity") ||
                            !strcmp(a[NAME],"stroke-opacity") || !strcmp(a[NAME],"stroke-width")))
            underlying = "1";
        if (underlying) {
            if (!smil_sum(composed,sizeof composed,underlying,result,1)) goto done;
            result = composed;
        }
    }
    ok = smil_set(api,parent,a[NAME],result);
done:
    if (base) api->release(base);
    for (int i=0; i<COUNT; i++) if (a[i]) api->release(a[i]);
    return ok;
}

static int smil_walk(const EventLog *events, const SmilXml *api, SmilNode *node, unsigned ms, unsigned depth) {
    if (depth > 128) return 0;
    for (SmilNode *p=api->first(node), *next; p; p=next) {
        next = api->next(p);
        if (!strcmp(p->name,"animateMotion") || !strcmp(p->name,"animate") || !strcmp(p->name,"animateTransform") ||
            !strcmp(p->name,"animateColor") || !strcmp(p->name,"set")) {
            if (!smil_apply(events,api,node,p,ms)) return 0;
            api->unlink(p);
            api->destroy(p);
        } else if (!smil_walk(events,api,p,ms,depth+1)) return 0;
    }
    return 1;
}

// XML escaping can increase the size again. Stream into a bounded buffer
// instead of asking libxml to allocate a complete unbounded second copy.
typedef struct { char *data; size_t used, capacity; int failed; } SmilOutput;

static int smil_write(void *user, const char *data, int len) {
    SmilOutput *out=user;
    if (len<=0) return len;
    if (out->failed || (size_t)len > MAX_DOCUMENT-out->used) {
        out->failed=1;
        return len; // Discard the remaining chunks without reporting an I/O error.
    }
    size_t needed=out->used+len;
    if (needed>out->capacity) {
        size_t capacity=out->capacity ? out->capacity : 4096;
        while (capacity<needed) capacity*=2;
        char *next=realloc(out->data,capacity+1);
        if (!next) { out->failed=1; return len; }
        out->data=next;
        out->capacity=capacity;
    }
    memcpy(out->data+out->used,data,len);
    out->used=needed;
    return len;
}

static int rw_sample_svg(const char *xml, unsigned len, const SvgOptions *opts, int cascade, char **out, unsigned *out_len) {
    EventLog events = {0};
    if (!read_events(&events,opts->events,opts->event_len)) return -2;
    *out = NULL;
    *out_len = 0;
    if (!xml || !len || len > MAX_DOCUMENT || memchr(xml,0,len)) return -2;
    for (unsigned i=0; i+9<=len; i++)
        if (xml[i] == '<' && !memcmp(xml+i,"<!DOCTYPE",9)) return -2;
    void *lib = dlopen("libxml2.so.16",RTLD_NOW | RTLD_LOCAL | RTLD_NODELETE);
    if (!lib) lib = dlopen("libxml2.so.2",RTLD_NOW | RTLD_LOCAL | RTLD_NODELETE);
    if (!lib) return -1;
    int status = -1;
    size_t budget=MAX_DOCUMENT;
    SmilXml api={.attribute_budget=&budget};
#define SMIL_LOAD(field,name) if (!(api.field = dlsym(lib,name))) goto done
    SMIL_LOAD(copy,"xmlCopyNode");
    SMIL_LOAD(content,"xmlNodeGetContent");
    SMIL_LOAD(replace,"xmlNodeSetContent");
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
    void *(*save_io)(int (*)(void *,const char *,int),int (*)(void *),void *,const char *,int) =
        dlsym(lib,"xmlSaveToIO");
    long (*save_doc)(void *,void *) = dlsym(lib,"xmlSaveDoc");
    int (*save_close)(void *) = dlsym(lib,"xmlSaveClose");
    void (*destroy)(void *) = dlsym(lib,"xmlFreeDoc");
    if (!release || !*release || !read || !root || !save_io || !save_doc || !save_close || !destroy) goto done;
    api.release = *release;
    status = -2;
    // XML_PARSE_NONET | XML_PARSE_NOERROR | XML_PARSE_NOWARNING. No DTD
    // loading or entity expansion. Explicit UTF-8 prevents encoding switches.
    void *doc = read(xml,(int)len,NULL,"UTF-8",2048|32|64);
    if (doc) {
        SmilNode *svg = root(doc);
        api.root = svg;
        api.events = &events;
        api.time_ms = opts->time_ms;
        if (svg && !strcmp(svg->name,"svg") &&
            (!cascade || css_sample(&api,svg,opts,strstr(xml,"var(")!=NULL || css_has_math(xml))) &&
            smil_walk(&events,&api,svg,opts->time_ms,0)) {
            SmilOutput output={0};
            void *writer=save_io(smil_write,NULL,&output,NULL,0);
            if (writer) {
                long saved=save_doc(writer,doc);
                int closed=save_close(writer);
                if (saved>=0 && closed>=0 && !output.failed && output.used) {
                    output.data[output.used]=0;
                    *out=output.data;
                    *out_len=output.used;
                    status=1;
                } else free(output.data);
            }
        }
        destroy(doc);
    }
done:
    dlclose(lib);
    return status;
}
#endif
