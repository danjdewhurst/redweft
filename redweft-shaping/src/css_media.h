#ifndef REDWEFT_CSS_MEDIA_H
#define REDWEFT_CSS_MEDIA_H

#include <ctype.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

// A deterministic CSS environment, independent of the build host's display.
typedef struct { double width, height; unsigned flags; } CssMedia;

static char *mq_trim(char *p) {
    while (isspace((unsigned char)*p)) p++;
    size_t n=strlen(p);
    while (n && isspace((unsigned char)p[n-1])) p[--n]=0;
    return p;
}

static int mq_word(const char *p, const char *word) {
    size_t n=strlen(word);
    return !strncmp(p,word,n) && (!p[n] || isspace((unsigned char)p[n]));
}

enum { MQ_LENGTH=1, MQ_RATIO, MQ_RESOLUTION, MQ_BITS };

static int mq_axis(const CssMedia *m, const char *name, double *value) {
    if (!strcmp(name,"width")) { *value=m->width; return MQ_LENGTH; }
    if (!strcmp(name,"height")) { *value=m->height; return MQ_LENGTH; }
    if (!strcmp(name,"aspect-ratio")) { *value=m->width/m->height; return MQ_RATIO; }
    if (!strcmp(name,"resolution")) { *value=1; return MQ_RESOLUTION; }
    if (!strcmp(name,"color")) { *value=8; return MQ_BITS; }
    if (!strcmp(name,"monochrome") || !strcmp(name,"color-index")) { *value=0; return MQ_BITS; }
    return 0;
}

static int mq_number(const CssMedia *m, const char *p, int kind, double *value) {
    char *end;
    double v=strtod(p,&end);
    if (p==end || !isfinite(v)) return 0;
    if (kind==MQ_RATIO) {
        while (isspace((unsigned char)*end)) end++;
        if (*end=='/') {
            p=end+1;
            double denominator=strtod(p,&end);
            if (p==end || !isfinite(denominator) || denominator<=0) return 0;
            v/=denominator;
        }
        if (*end || v<0) return 0;
    } else if (kind==MQ_RESOLUTION) {
        if (!strcmp(end,"dpi")) v/=96;
        else if (!strcmp(end,"dpcm")) v*=2.54/96;
        else if (strcmp(end,"dppx") && strcmp(end,"x")) return 0;
    } else if (kind==MQ_BITS) {
        if (*end || strspn(p,"0123456789")!=strlen(p)) return 0;
    } else if (*end || v) {
        // Media queries use the initial font size, even inside a styled glyph.
        if (!strcmp(end,"em") || !strcmp(end,"rem")) v*=16;
        else if (!strcmp(end,"vw")) v*=m->width/100;
        else if (!strcmp(end,"vh")) v*=m->height/100;
        else if (!strcmp(end,"in")) v*=96;
        else if (!strcmp(end,"pt")) v*=96.0/72;
        else if (!strcmp(end,"pc")) v*=16;
        else if (!strcmp(end,"cm")) v*=96/2.54;
        else if (!strcmp(end,"mm")) v*=96/25.4;
        else if (strcmp(end,"px")) return 0;
    }
    *value=v;
    return isfinite(v);
}

static int mq_cmp(double a, char op, int equal, double b) {
    if (a==b) return equal;
    return op=='<' ? a<b : op=='>' && a>b;
}

// Range comparisons may put the feature on either side or in the middle.
static int mq_range(const CssMedia *m, char *p) {
    char *term[3], op[2];
    int equal[2], axis=-1, kind=0, n=0;
    double values[3];
    for (;;) {
        char *sep=strpbrk(p,"<>=");
        if (sep) {
            if (n==2) return -1;
            op[n]=*sep;
            *sep++=0;
            equal[n]=op[n]=='=' || *sep=='=';
            if (*sep=='=' && op[n]!='=') sep++;
        }
        term[n]=mq_trim(p);
        int k=mq_axis(m,term[n],&values[n]);
        if (k) {
            if (axis!=-1) return -1;
            axis=n;
            kind=k;
        }
        n++;
        if (!sep) break;
        p=sep;
    }
    if (axis<0 || (n==3 && (axis!=1 || op[0]!=op[1] || op[0]=='='))) return -1;
    for (int j=0;j<n;j++)
        if (axis!=j && !mq_number(m,term[j],kind,&values[j])) return -1;
    for (int j=0;j<n-1;j++)
        if (!mq_cmp(values[j],op[j],equal[j],values[j+1])) return 0;
    return 1;
}

static int mq_feature(const CssMedia *m, char *p) {
    if (strpbrk(p,"<>=")) return mq_range(m,p);
    char *val=strchr(p,':');
    if (val) { *val++=0; val=mq_trim(val); }
    p=mq_trim(p);
    int min=!strncmp(p,"min-",4), max=!strncmp(p,"max-",4);
    if (min || max) p+=4;
    double a,b;
    int kind=mq_axis(m,p,&a);
    if (kind) {
        if (!val) return min || max ? -1 : a!=0;
        if (!mq_number(m,val,kind,&b)) return -1;
        return min ? a>=b : max ? a<=b : a==b;
    }
    if (min || max) return -1;
    const char *actual;
    if (!strcmp(p,"orientation")) actual=m->width>m->height ? "landscape" : "portrait";
    else if (!strcmp(p,"prefers-color-scheme")) actual=m->flags&1 ? "dark" : "light";
    else if (!strcmp(p,"prefers-reduced-motion")) actual=m->flags&2 ? "reduce" : "no-preference";
    else if (!strcmp(p,"pointer") || !strcmp(p,"any-pointer"))
        actual=m->flags&4 ? "none" : m->flags&8 ? "coarse" : "fine";
    else if (!strcmp(p,"hover") || !strcmp(p,"any-hover")) actual=m->flags&12 ? "none" : "hover";
    else if (!strcmp(p,"forced-colors")) actual="none";
    else if (!strcmp(p,"prefers-contrast")) actual="no-preference";
    else return -1;
    return val ? !strcmp(actual,val) : strcmp(actual,"none") && strcmp(actual,"no-preference");
}

// Unknown features stay unknown under negation. A comma starts a fresh
// query and a leading "not screen and ..." negates the complete query.
static int mq_condition(const CssMedia *m, char *p, unsigned depth) {
    if (depth>16) return -1;
    p=mq_trim(p);
    int negate=mq_word(p,"not"), only=!depth && mq_word(p,"only");
    if (negate || only) p=mq_trim(p+(negate ? 3 : 4));
    int typed=!depth && *p!='(';
    if (only && !typed) return -1;
    int result=-1, mode=0;
    for (unsigned i=0;;i++) {
        int match;
        if (!i && typed) {
            if (!isalpha((unsigned char)*p)) return -1;
            match=mq_word(p,"all") || mq_word(p,m->flags&4 ? "print" : "screen");
            while (isalnum((unsigned char)*p) || *p=='-') p++;
        } else {
            if (*p!='(') return -1;
            char *sub=++p;
            unsigned level=1;
            while (*p && level) {
                if (*p=='(') level++;
                if (*p==')') level--;
                p++;
            }
            if (level) return -1;
            p[-1]=0;
            sub=mq_trim(sub);
            match=*sub=='(' || mq_word(sub,"not") ? mq_condition(m,sub,depth+1) : mq_feature(m,sub);
        }
        if (!i) result=match;
        else if (mode==1) result=!result || !match ? 0 : result<0 || match<0 ? -1 : 1;
        else result=result==1 || match==1 ? 1 : result<0 || match<0 ? -1 : 0;
        if (!*p) break;
        if (!isspace((unsigned char)*p)) return -1;
        p=mq_trim(p);
        if (!*p) break;
        int next=mq_word(p,"and") ? 1 : mq_word(p,"or") ? 2 : 0;
        if (!next || (mode && mode!=next) || (typed && next==2) || (negate && !typed)) return -1;
        mode=next;
        p=mq_trim(p+(mode==1 ? 3 : 2));
    }
    return result<0 ? -1 : result!=negate;
}

static int css_media(const char *query, double width, double height, unsigned flags) {
    char buf[4097];
    size_t n=strlen(query);
    if (n>=sizeof buf || !(width>0 && height>0)) return 0;
    for (size_t i=0;i<=n;i++) buf[i]=tolower((unsigned char)query[i]);
    if (!css_math(buf,sizeof buf,width,height)) return 0;
    CssMedia m={width,height,flags};
    char *p=buf;
    while (p) {
        char *next=strchr(p,',');
        if (next) *next++=0;
        if (mq_condition(&m,p,0)==1) return 1;
        p=next;
    }
    return 0;
}
#endif
