typedef struct {
    char name[128];
    double duration, delay, count;
    int alternate, reverse, before, after, add, paused;
    char ease[257];
} CssAnimation;

enum { CSS_ANIMATIONS = 16 };

// Parse one shorthand or longhand list item. The shorthand resets all the
// fields it controls, but animation-composition is a separate property.
static int css_item(CssAnimation *a, const char *prop, char *v) {
    int shorthand = !*prop, duration = strcmp(prop,"-delay") != 0;
    if (!strcmp(prop,"-composition")) {
        a->add = !strcmp(v,"add");
        return a->add || !strcmp(v,"replace");
    }
    if (!strcmp(prop,"-name")) {
        if (strlen(v)>=sizeof a->name) return 0;
        strcpy(a->name,v);
        return 1;
    }
    while (*v) {
        char *tok = v;
        // Spaces and commas in functions belong to the timing token.
        v += strcspn(v,"( \t\r\n");
        if (*v=='(') {
            v=strchr(v,')');
            if (!v || (*++v && !isspace((unsigned char)*v))) return 0;
        }
        if (*v) { *v++ = 0; v += strspn(v," \t\r\n"); }
        double n;
        if (!strcmp(prop,"-timing-function") ||
            (shorthand && (strchr(tok,'(') || css_ease(tok,0,0,&n)))) {
            if (!css_ease(tok,0,0,&n) || strlen(tok)>=sizeof a->ease) return 0;
            strcpy(a->ease,tok);
        } else if (!strcmp(tok,"infinite")) a->count = INFINITY;
        else if (!strcmp(tok,"paused") || !strcmp(tok,"running")) a->paused = *tok=='p';
        else if (!strcmp(tok,"alternate") || !strcmp(tok,"alternate-reverse") ||
                 !strcmp(tok,"reverse") || !strcmp(tok,"normal")) {
            a->alternate = strstr(tok,"alternate") != NULL;
            a->reverse = strstr(tok,"reverse") != NULL;
        } else if (!strcmp(tok,"forwards") || !strcmp(tok,"backwards") ||
                   !strcmp(tok,"both") || !strcmp(tok,"none")) {
            a->before = strcmp(tok,"forwards") && strcmp(tok,"none");
            a->after = strcmp(tok,"backwards") && strcmp(tok,"none");
        } else if (smil_number(tok,&n,0)) a->count = n;
        else if (smil_number(tok,&n,1)) {
            if (duration) a->duration = n;
            else a->delay = n;
            duration = 0;
        } else if (shorthand && !*a->name && strlen(tok)<sizeof a->name) {
            strcpy(a->name,tok);
        } else return 0;
    }
    return 1;
}

// A later name list can be longer than the shorthand or a prior longhand.
// Repeat each property's values independently and use only the final names.
static int css_settings(CssAnimation *list, unsigned *count, char *s) {
    while (s) {
        char *v = css_take(&s,';');
        char *prop = css_take(&v,':');
        if (!v || strncmp(prop,"animation",9)) continue;
        prop += 9;
        CssAnimation values[CSS_ANIMATIONS];
        unsigned n = 0;
        while (v) {
            if (n == CSS_ANIMATIONS) return 0;
            char *start = v;
            int depth = 0;
            while (*v && (*v!=',' || depth)) {
                if (*v=='(') depth++;
                if (*v==')' && --depth<0) return 0;
                v++;
            }
            if (*v) *v++=0;
            else v=NULL;
            start = css_trim(start);
            values[n] = (CssAnimation){.count=1,.ease="ease"};
            if (depth || !*start || !css_item(&values[n],prop,start)) return 0;
            n++;
        }
        if (!*prop || !strcmp(prop,"-name")) *count = n;
        for (unsigned i=0;i<CSS_ANIMATIONS;i++) {
            CssAnimation *a=&list[i], *b=&values[i%n];
            if (!*prop) {
                int add = a->add;
                *a = *b;
                a->add = add;
            } else if (!strcmp(prop,"-name")) strcpy(a->name,b->name);
            else if (!strcmp(prop,"-duration")) a->duration=b->duration;
            else if (!strcmp(prop,"-delay")) a->delay=b->delay;
            else if (!strcmp(prop,"-iteration-count")) a->count=b->count;
            else if (!strcmp(prop,"-timing-function")) strcpy(a->ease,b->ease);
            else if (!strcmp(prop,"-direction")) {
                a->alternate=b->alternate;
                a->reverse=b->reverse;
            } else if (!strcmp(prop,"-fill-mode")) {
                a->before=b->before;
                a->after=b->after;
            } else if (!strcmp(prop,"-composition")) a->add=b->add;
            else if (!strcmp(prop,"-play-state")) a->paused=b->paused;
        }
    }
    return 1;
}

static int css_transform(char *out, const char *a, const char *b, double t) {
    char fn[2][24], args[2][257], value[256];
    const char *inputs[] = {a,b};
    if (!strcmp(a,"none") && !strcmp(b,"none")) { strcpy(out,"translate(0)"); return 1; }
    for (int i=0;i<2;i++) {
        if (!strcmp(inputs[i],"none")) continue;
        const char *s = inputs[i], *p = strchr(s,'(');
        if (!p || p-s >= 24) return 0;
        memcpy(fn[i],s,p-s);
        fn[i][p-s] = 0;
        char *d = args[i];
        for (p++; *p && *p != ')';) {
            if (!strncmp(p,"px",2)) p += 2;
            else if (!strncmp(p,"deg",3)) p += 3;
            else *d++ = *p++;
        }
        *d = 0;
        if (*p != ')' || p[1]) return 0;
        // Presentations from earlier effects are already SVG two-axis
        // transforms. Put CSS one-axis variants in the same coordinates.
        int scale = !strncmp(fn[i],"scale",5);
        const char *type = scale ? "scale" : "translate";
        size_t n = strlen(type);
        char *arg=css_trim(args[i]);
        if (!strncmp(fn[i],type,n) && !strpbrk(arg," ,")) {
            if (!strcmp(fn[i]+n,"X") || !strcmp(fn[i]+n,"Y") || !fn[i][n]) {
                const char *other = scale ? "1" : "0";
                const char *x = fn[i][n]=='Y' ? other : arg;
                const char *y = fn[i][n]=='Y' || (scale && !fn[i][n]) ? arg : other;
                int written=snprintf(value,sizeof value,"%s %s",x,y);
                if (written<0 || (size_t)written>=sizeof value) return 0;
                strcpy(args[i],value);
                strcpy(fn[i],type);
            }
        }
    }
    // A missing endpoint uses the identity transform of the other end.
    for (int i=0;i<2;i++) if (!strcmp(inputs[i],"none")) {
        strcpy(fn[i],fn[1-i]);
        int pair = strpbrk(args[1-i]," ,") != NULL;
        int scale = !strcmp(fn[i],"scale");
        strcpy(args[i],scale ? (pair ? "1 1" : "1") : (pair ? "0 0" : "0"));
    }
    if (strcmp(fn[0],fn[1]) || !smil_mix(value,sizeof value,args[0],args[1],t)) return 0;
    snprintf(out,320,"%s(%s)",fn[0],value);
    return 1;
}

static int css_paint(const SmilXml *api, SmilNode *node, CssBook *book,
                     CssAnimation a, unsigned ms, const CssScope *scope) {
    if (!*a.name || !strcmp(a.name,"none") || a.duration <= 0 || a.count <= 0) return 1;
    if (a.paused) ms = 0;
    double cycles = (ms-a.delay)/a.duration;
    if ((cycles < 0 && !a.before) || (cycles >= a.count && !a.after)) return 1;
    int early = cycles < 0, late = cycles >= a.count;
    if (cycles < 0) cycles = 0;
    if (cycles >= a.count) cycles = a.count;
    if (cycles >= 1e18) return 0;
    unsigned long long iteration = (unsigned long long)cycles;
    double t = cycles-iteration;
    if (t == 0 && cycles == a.count) { iteration--; t = 1; }
    int reverse = a.reverse != (a.alternate && (iteration&1));
    if (reverse) t = 1-t;
    struct { const char *key; CssStop *left,*right; } tracks[32] = {0};
    unsigned count = 0;
    for (unsigned i=0;i<book->stops_n;i++) {
        CssStop *stop = &book->stops[i];
        if (strcmp(stop->name,a.name) || !css_presentation(stop->property)) continue;
        unsigned j = 0;
        while (j<count && strcmp(stop->property,tracks[j].key)) j++;
        if (j == 32) return 0;
        if (j == count) tracks[count++].key = stop->property;
        if ((stop->offset<t || (stop->offset==t && t!=1)) && (!tracks[j].left || stop->offset>=tracks[j].left->offset)) tracks[j].left=stop;
        if ((stop->offset>t || (stop->offset==1 && t==1)) && (!tracks[j].right || stop->offset<=tracks[j].right->offset)) tracks[j].right=stop;
    }
    for (unsigned i=0;i<count;i++) {
        const char *key = tracks[i].key;
        CssStop *l = tracks[i].left, *r = tracks[i].right;
        char left[257], right[257], timing[257];
        if (l && !css_value(scope,l->value,left,sizeof left)) continue;
        if (r && !css_value(scope,r->value,right,sizeof right)) continue;
        char *base = (a.add || !l || !r) ? api->get(node,key) : NULL;
        const char *fallback = base;
        if (!base && !strcmp(key,"opacity")) fallback = "1";
        if (!base && !strcmp(key,"transform")) fallback = "none";
        // An omitted endpoint has the neutral value in an additive
        // animation. Add the underlying value once after interpolation.
        const char *neutral = fallback;
        char zero[257];
        if (a.add && (!l || !r)) {
            if (!strcmp(key,"transform")) neutral="none";
            else {
                const char *end = l ? left : right;
                if (!smil_weighted(zero,sizeof zero,end,end,0,0)) {
                    if (base) api->release(base);
                    return 0;
                }
                neutral=zero;
            }
        }
        const char *from = l ? left : neutral, *to = r ? right : neutral;
        double begin = l ? l->offset : 0, end = r ? r->offset : 1;
        const char *ease = a.ease;
        for (unsigned j=0;j<book->stops_n;j++) {
            CssStop *stop = &book->stops[j];
            if (stop->offset==begin && !strcmp(stop->name,a.name) &&
                !strcmp(stop->property,"animation-timing-function") &&
                css_value(scope,stop->value,timing,sizeof timing)) ease=timing;
        }
        double progress;
        char value[320], composed[4096];
        const char *result=value;
        int transform = !strcmp(key,"transform"), ok = 0;
        if (from && to && strlen(from)<=256 && strlen(to)<=256 && end>begin &&
            css_ease(ease,(t-begin)/(end-begin),reverse ? late : early,&progress)) {
            if (transform) ok = css_transform(value,from,to,progress);
            else if (!progress || !strcmp(from,to)) { strcpy(value,from); ok = 1; }
            else ok = smil_mix(value,sizeof value,from,to,progress);
        }
        // Later animations use earlier effects as the presentation value.
        // A transform list composes by concatenation, not tuple addition.
        if (ok && a.add && fallback && strcmp(fallback,"none")) {
            if (transform) {
                int n = snprintf(composed,sizeof composed,"%s %s",fallback,value);
                ok = n >= 0 && (size_t)n < sizeof composed;
            } else ok = smil_sum(composed,sizeof composed,fallback,value,1);
            result=composed;
        }
        if (base) api->release(base);
        if (!ok) return 0;
        if (!smil_set(api,node,key,result)) return 0;
    }
    return 1;
}

static int css_animations(const SmilXml *api, SmilNode *node, CssBook *book,
                          unsigned ms, const char *style, const CssScope *scope) {
    if (!style || !strstr(style,"animation")) return 1;
    size_t len = strlen(style);
    if (len>65536) return 0;
    char *copy = malloc(len+1);
    if (!copy) return 0;
    CssAnimation list[CSS_ANIMATIONS];
    for (unsigned i=0;i<CSS_ANIMATIONS;i++)
        list[i] = (CssAnimation){.count=1,.ease="ease"};
    unsigned count = 0;
    int ok = css_settings(list,&count,memcpy(copy,style,len+1));
    free(copy);
    for (unsigned i=0;i<count && ok;i++)
        ok = css_paint(api,node,book,list[i],ms,scope);
    return ok;
}
