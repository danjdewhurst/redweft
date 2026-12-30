// Find delimiters outside strings, functions and attribute selectors.
static char *css_find(char *s, const char *delims) {
    unsigned nesting=0;
    char quote=0;
    for (;*s;s++) {
        if (*s=='\\' && s[1]) { s++; continue; }
        if (quote) { if (*s==quote) quote=0; continue; }
        if (*s=='\'' || *s=='"') quote=*s;
        else if (!nesting && strchr(delims,*s)) break;
        else if (*s=='(' || *s=='[' || *s=='{') nesting++;
        else if (nesting && (*s==')' || *s==']' || *s=='}')) nesting--;
    }
    return s;
}

static int css_fields(char *body, CssDeclaration *fields, unsigned room, unsigned *count) {
    *count=0;
    while (body && *body) {
        char *next=css_find(body,";");
        if (*next) *next++=0;
        char *value=body, *key=css_take(&value,':');
        body=next;
        if (!value || !*key) continue;
        if (strncmp(key,"--",2))
            for (char *p=key;*p;p++) *p=tolower((unsigned char)*p);
        if (!css_presentation(key) && strncmp(key,"--",2) && strncmp(key,"animation",9)) continue;
        char *bang=css_find(value,"!");
        int important=*bang && !strcasecmp(css_trim(bang+1),"important");
        if (important) *bang=0;
        if (*count==room || strlen(key)>128 || strlen(value)>4096) return 0;
        fields[(*count)++]=(CssDeclaration){key,css_trim(value),important};
    }
    return 1;
}

static unsigned css_layer(CssBook *book, char *name) {
    for (unsigned i=0;i<book->layers_n;i++) if (*name && !strcmp(book->layers[i],name)) return i+1;
    if (book->layers_n==64) return 0;
    book->layers[book->layers_n++]=name;
    return book->layers_n;
}

#include "css_math.h"
#include "css_media.h"

static int css_rules(CssBook *book, char *s, unsigned layer, unsigned depth) {
    if (depth>16) return 0;
    while (*(s+=strspn(s," \t\r\n"))) {
        char *head=s, *body=NULL;
        s=css_find(s,";{");
        if (!*s) return 0;
        int block=*s=='{';
        *s++=0;
        head=css_trim(head);
        if (block) {
            body=s;
            s=css_find(s,"}");
            if (!*s) return 0;
            *s++=0;
        }
        if (block && !strncmp(head,"@media",6) && (head[6]=='(' || isspace((unsigned char)head[6]))) {
            const SvgOptions *opts=book->opts;
            if (css_media(css_trim(head+6),opts->width,opts->height,opts->media) &&
                !css_rules(book,body,layer,depth+1)) return 0;
        } else if (!strncmp(head,"@layer",6) && (!head[6] || isspace((unsigned char)head[6]))) {
            char *names=css_trim(head+6);
            do {
                unsigned id=css_layer(book,css_take(&names,','));
                if (!id || (block && (names || !css_rules(book,body,id,depth+1)))) return 0;
            } while (names);
        } else if (block && !strncmp(head,"@keyframes",10) && isspace((unsigned char)head[10])) {
            if (!css_keyframes(book,css_trim(head+10),body)) return 0;
        } else if (block && *head!='@') {
            if (book->rules_n==256 || strlen(head)>2048) return 0;
            if (strchr(head,'[')) book->attr_selectors=1;
            CssRule *r=&book->rules[book->rules_n++];
            *r=(CssRule){head,layer,book->fields_n,0};
            if (!css_fields(body,book->fields+r->first,2048-r->first,&r->count)) return 0;
            book->fields_n+=r->count;
        }
    }
    return 1;
}

static int css_collect(const SmilXml *api, SmilNode *node, CssBook *book, unsigned depth) {
    if (depth>128) return 0;
    if (strcmp(node->name,"style")) {
        for (SmilNode *p=api->first(node);p;p=api->next(p))
            if (!css_collect(api,p,book,depth+1)) return 0;
        return 1;
    }
    if (book->sheets_n==32) return 0;
    char *sheet=api->content(node);
    if (!sheet) return 1;
    book->sheets[book->sheets_n++]=sheet;
    if (strlen(sheet)>262144-book->bytes) return 0;
    book->bytes+=strlen(sheet);
    for (char *s=sheet;(s=strstr(s,"/*"));) {
        char *end=strstr(s+2,"*/");
        if (!end) return 0;
        memset(s,' ',end+2-s);
        s=end+2;
    }
    api->replace(node,"");
    return css_rules(book,sheet,0,0);
}

// Sort weak to strong. Layers precede specificity, with reversed layer
// order for important declarations. Inline wins within each importance.
typedef struct { CssDeclaration *decl; unsigned rank, specificity, order; const char *selector; } CssMatch;
typedef struct CssScope {
    const struct CssScope *parent;
    const SvgOptions *opts;
    CssMatch *matches;
    unsigned count;
} CssScope;

static int css_compare(const void *a, const void *b) {
    const CssMatch *x=a, *y=b;
    if (x->rank!=y->rank) return x->rank<y->rank ? -1 : 1;
    if (x->specificity!=y->specificity) return x->specificity<y->specificity ? -1 : 1;
    return (x->order>y->order)-(x->order<y->order);
}

static void css_add(CssScope *scope, CssDeclaration *d, unsigned layer, unsigned specificity, const char *selector) {
    unsigned rank=layer ? layer : 65;
    if (d->important) rank=132-rank;
    if (!selector) rank=d->important ? 132 : 66;
    unsigned i=scope->count++;
    scope->matches[i]=(CssMatch){d,rank,specificity,i,selector};
}

static CssDeclaration *css_winner(const CssScope *scope, const char *key) {
    for (unsigned i=scope->count;i;i--) {
        CssDeclaration *d=scope->matches[i-1].decl;
        if (!strcmp(d->key,key)) return d;
    }
    return NULL;
}

// Resolve a custom property at the element where it was declared. An
// inherited alias must not rebind to a child's local custom properties.
static int css_expand(const CssScope *scope, char *src, char *out, size_t cap,
                      unsigned depth, unsigned *budget) {
    if (depth>32 || !*budget) return 0;
    (*budget)--;
    while (*src) {
        char *var=strstr(src,"var(");
        size_t n=var ? (size_t)(var-src) : strlen(src);
        if (n>=cap) return 0;
        memcpy(out,src,n);
        out+=n; cap-=n;
        if (!var) break;
        char *end=css_find(var+4,")");
        if (!*end || end-var>4096) return 0;
        char *args=strndup(var+4,end-var-4);
        if (!args) return 0;
        char *fallback=args, *key=css_take(&fallback,',');
        const CssScope *owner=scope;
        CssDeclaration *d=NULL;
        while (owner) {
            d=css_winner(owner,key);
            if (d && strcmp(d->value,"inherit") && strcmp(d->value,"unset")) break;
            owner=owner->parent;
        }
        int ok=0;
        if (owner && strcmp(d->value,"initial"))
            ok=css_expand(owner,d->value,out,cap,depth+1,budget);
        int palette=!strncmp(key,"--color",7) && key[7] &&
                    strspn(key+7,"0123456789")==strlen(key+7);
        if (!owner && palette) {
            unsigned long slot=strtoul(key+7,NULL,10);
            char hex[10]={0};
            if (slot<=65535 && resolve_color(scope->opts,slot,hex)) {
                if (!strcasecmp(hex+7,"ff")) hex[7]=0;
                ok=strlen(hex)<cap;
                if (ok) strcpy(out,hex);
            } else if (!fallback && cap>12) {
                strcpy(out,"currentColor");
                ok=1;
            }
        }
        if (!ok && fallback) ok=css_expand(scope,css_trim(fallback),out,cap,depth+1,budget);
        free(args);
        if (!ok) return 0;
        n=strlen(out);
        out+=n; cap-=n;
        src=end+1;
    }
    *out=0;
    return 1;
}

static int css_value(const CssScope *scope, char *src, char *out, size_t cap) {
    unsigned budget=256;
    return css_expand(scope,src,out,cap,0,&budget) &&
           css_math(out,cap,scope->opts->width,scope->opts->height);
}

// Includes animation endpoints and event times on SMIL child elements.
static int css_attributes(const SmilXml *api, SmilNode *node, const CssScope *scope) {
    static const char *attrs[]={"color","fill","stroke","stop-color","flood-color",
        "lighting-color","opacity","fill-opacity","stroke-opacity","stroke-width",
        "x","y","cx","cy","r","rx","ry","width","height","transform",
        "from","to","by","values","begin","end","dur"};
    for (size_t i=0;i<sizeof attrs/sizeof *attrs;i++) {
        char *value=api->get(node,attrs[i]);
        if (!value) continue;
        int ok=1;
        if (strstr(value,"var(") || css_has_math(value)) {
            char out[8193];
            if (css_value(scope,value,out,sizeof out)) ok=smil_set(api,node,attrs[i],out);
        }
        api->release(value);
        if (!ok) return 0;
    }
    return 1;
}

#include "css_animation.h"

// A rule such as :hover { animation: ... } starts when it starts
// matching. Replay only the winning name selector at event boundaries.
static unsigned css_clock(const SmilXml *api, SmilNode *original, const char *selector) {
    if (!selector || !strchr(selector,':')) return api->time_ms;
    SmilXml view=*api;
    unsigned start=0;
    for (unsigned i=0;i<api->events->count;i++) {
        unsigned ms=api->events->items[i].ms, score;
        if (ms<=start || ms>api->time_ms) continue;
        view.time_ms=ms-1;
        if (!css_selector(&view,original,selector,&score)) start=ms;
    }
    return api->time_ms-start;
}

static int css_apply(const SmilXml *api, SmilNode *node, SmilNode *original, CssScope *scope, CssBook *book) {
    if (book->has_vars && !css_attributes(api,node,scope)) return 0;
    if (!scope->count) return 1;
    char effects[16384]={0}, value[4097];
    size_t used=0;
    const char *selector=NULL;
    for (int pass=0;pass<2;pass++) {
        for (unsigned i=0;i<scope->count;i++) {
            CssDeclaration *d=scope->matches[i].decl;
            if (!strncmp(d->key,"--",2)) continue;
            int animation=!strncmp(d->key,"animation",9);
            if (animation ? pass : (pass!=d->important || d!=css_winner(scope,d->key))) continue;
            if (!css_value(scope,d->value,value,sizeof value)) continue;
            if (animation) {
                if (!strcmp(d->key,"animation") || !strcmp(d->key,"animation-name"))
                    selector=scope->matches[i].selector;
                int n=snprintf(effects+used,sizeof effects-used,"%s:%s;",d->key,value);
                if (n<0 || (size_t)n>=sizeof effects-used) return 0;
                used+=n;
            } else if (!smil_set(api,node,d->key,value)) return 0;
        }
        if (!pass && used && !css_animations(api,node,book,css_clock(api,original,selector),effects,scope)) return 0;
    }
    return 1;
}

static int css_walk(const SmilXml *api, SmilNode *node, SmilNode *original, CssBook *book, const CssScope *parent) {
    int ok=0;
    CssDeclaration local[128];
    unsigned count=0;
    char *style=api->get(node,"style");
    CssScope scope={parent,book->opts,NULL,0};
    if (style && (strlen(style)>16384 || !css_fields(style,local,128,&count))) goto done;
    scope.matches=calloc(book->fields_n+count+1,sizeof(CssMatch));
    if (!scope.matches) goto done;
    for (unsigned i=0;i<book->rules_n;i++) {
        const CssRule *rule=&book->rules[i];
        unsigned score=0;
        if (!css_selector(api,original,rule->selector,&score)) continue;
        for (unsigned j=0;j<rule->count;j++)
            css_add(&scope,&book->fields[rule->first+j],rule->layer,score,rule->selector);
    }
    for (unsigned i=0;i<count;i++) css_add(&scope,&local[i],0,0,NULL);
    qsort(scope.matches,scope.count,sizeof(CssMatch),css_compare);
    if (style && !smil_set(api,node,"style","")) goto done;
    if (!css_apply(api,node,original,&scope,book)) goto done;
    SmilNode *q=api->first(original);
    for (SmilNode *p=api->first(node);p;p=api->next(p)) {
        if (!q || !css_walk(api,p,q,book,&scope)) goto done;
        q=api->next(q);
    }
    ok=1;
done:
    if (style) api->release(style);
    free(scope.matches);
    return ok;
}

static int css_sample(const SmilXml *api, SmilNode *root, const SvgOptions *opts, int has_vars) {
    CssBook *book=calloc(1,sizeof(*book));
    if (!book) return 0;
    book->opts=opts;
    book->has_vars=has_vars;
    int ok=css_collect(api,root,book,0);
    // Painting mutates attributes. Descendant and sibling selectors must
    // continue matching the original attributes throughout the pass.
    SmilNode *original=ok && book->attr_selectors ? api->copy(root,1) : root;
    if (ok && original) {
        SmilXml view=*api;
        view.root=original;
        ok=css_walk(&view,root,original,book,NULL);
    } else ok=0;
    if (original && original!=root) api->destroy(original);
    for (unsigned i=0;i<book->sheets_n;i++) api->release(book->sheets[i]);
    free(book);
    return ok;
}
