#ifndef REDWEFT_CSS_MATH_H
#define REDWEFT_CSS_MATH_H

#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

// Preserve dimensions while evaluating. A percentage stays a percentage
// unless a length makes the SVG viewport width its reference.
enum { CM_NUMBER, CM_LENGTH, CM_ANGLE, CM_TIME, CM_PERCENT };
typedef struct { double value; int unit; } CssQuantity;
typedef struct { const char *p; double width, height; unsigned budget; } CssMath;
enum { CM_GROUP, CM_CALC, CM_MIN, CM_MAX, CM_CLAMP, CM_ABS, CM_SIGN,
       CM_SIN, CM_COS, CM_TAN, CM_SQRT, CM_HYPOT, CM_POW, CM_MOD, CM_REM };

static int cm_function(const char *name, size_t n) {
    static const char *names[]={"calc","min","max","clamp","abs","sign",
        "sin","cos","tan","sqrt","hypot","pow","mod","rem"};
    for (size_t i=0;i<sizeof names/sizeof *names;i++)
        if (strlen(names[i])==n && !strncasecmp(name,names[i],n)) return (int)i+1;
    return 0;
}

static int cm_ident(unsigned char c) {
    return isalnum(c) || c=='-' || c=='_' || c>=128;
}

static int css_has_math(const char *s) {
    for (const char *p=s;(p=strchr(p,'('));p++) {
        const char *start=p;
        while (start>s && cm_ident(start[-1])) start--;
        if (cm_function(start,p-start)) return 1;
    }
    return 0;
}

static int cm_compatible(CssQuantity *a, CssQuantity *b, double viewport) {
    if (a->unit==b->unit) return 1;
    if (a->unit==CM_LENGTH && b->unit==CM_PERCENT) return cm_compatible(b,a,viewport);
    if (a->unit!=CM_PERCENT || b->unit!=CM_LENGTH) return 0;
    a->value*=viewport/100;
    a->unit=CM_LENGTH;
    return 1;
}

static void cm_space(CssMath *m) {
    m->p+=strspn(m->p," \r\n\t\f");
}

static const double cm_pi=3.141592653589793;

static int cm_literal(CssMath *m, CssQuantity *q) {
    const char *s=m->p;
    if (*s=='+' || *s=='-') s++;
    if ((!isdigit((unsigned char)*s) && *s!='.') || (*s=='0' && (s[1]=='x' || s[1]=='X'))) return 0;
    char *end;
    q->value=strtod(m->p,&end);
    if (end==m->p || end[-1]=='.' || !isfinite(q->value)) return 0;
    m->p=end;
    q->unit=CM_NUMBER;
    if (*end=='%') { q->unit=CM_PERCENT; m->p++; return 1; }
    while (isalpha((unsigned char)*m->p)) m->p++;
    size_t n=m->p-end;
    if (!n) return 1;
    static const struct { const char *name; int dimension; double factor; } units[]={
        {"px",CM_LENGTH,1},{"in",CM_LENGTH,96},{"cm",CM_LENGTH,96/2.54},
        {"mm",CM_LENGTH,96/25.4},{"q",CM_LENGTH,96/101.6},{"pt",CM_LENGTH,96/72.0},
        {"pc",CM_LENGTH,16},{"em",CM_LENGTH,16},{"rem",CM_LENGTH,16},
        {"deg",CM_ANGLE,1},{"turn",CM_ANGLE,360},{"grad",CM_ANGLE,.9},
        {"rad",CM_ANGLE,180/3.141592653589793},{"s",CM_TIME,1000},{"ms",CM_TIME,1}
    };
    for (size_t i=0;i<sizeof units/sizeof *units;i++) {
        if (strlen(units[i].name)==n && !strncasecmp(end,units[i].name,n)) {
            q->unit=units[i].dimension;
            q->value*=units[i].factor;
            return 1;
        }
    }
    if ((n==2 && (!strncasecmp(end,"vw",2) || !strncasecmp(end,"vh",2))) ||
        (n==4 && (!strncasecmp(end,"vmin",4) || !strncasecmp(end,"vmax",4)))) {
        q->unit=CM_LENGTH;
        q->value*=(n==2 ? (tolower((unsigned char)end[1])=='w' ? m->width : m->height) :
                   tolower((unsigned char)end[2])=='i' ? fmin(m->width,m->height) : fmax(m->width,m->height))/100;
        return 1;
    }
    return 0;
}

static int cm_sum(CssMath *, CssQuantity *, unsigned);

static int cm_atom(CssMath *m, CssQuantity *q, unsigned depth) {
    if (depth>32 || !m->budget) return 0;
    m->budget--;
    cm_space(m);
    if (*m->p!='(' && !isalpha((unsigned char)*m->p)) return cm_literal(m,q);
    const char *name=m->p;
    while (isalpha((unsigned char)*m->p)) m->p++;
    size_t n=m->p-name;
    if (n==2 && !strncasecmp(name,"pi",2)) { *q=(CssQuantity){cm_pi,CM_NUMBER}; return 1; }
    if (n==1 && tolower((unsigned char)*name)=='e') { *q=(CssQuantity){2.718281828459045,CM_NUMBER}; return 1; }
    int fn=cm_function(name,n);
    if ((n && !fn) || *m->p!='(') return 0;
    m->p++;
    if (!cm_sum(m,q,depth+1)) return 0;
    unsigned count=1;
    CssQuantity low={0};
    while (*m->p==',') {
        m->p++;
        CssQuantity b;
        if (!cm_sum(m,&b,depth+1) || !cm_compatible(q,&b,m->width)) return 0;
        count++;
        switch (fn) {
        case CM_MIN: q->value=fmin(q->value,b.value); break;
        case CM_MAX: q->value=fmax(q->value,b.value); break;
        case CM_HYPOT: q->value=hypot(q->value,b.value); break;
        case CM_CLAMP:
            if (count==2) { low=*q; *q=b; }
            else if (count==3 && cm_compatible(&low,q,m->width)) q->value=fmax(low.value,fmin(q->value,b.value));
            else return 0;
            break;
        case CM_MOD:
        case CM_REM:
            if (count!=2 || !b.value) return 0;
            q->value=fmod(q->value,b.value);
            if (fn==CM_MOD && q->value*b.value<0) q->value+=b.value;
            break;
        case CM_POW:
            if (count!=2 || q->unit!=CM_NUMBER) return 0;
            q->value=pow(q->value,b.value);
            break;
        default: return 0;
        }
    }
    if (*m->p!=')') return 0;
    m->p++;
    switch (fn) {
    case CM_CLAMP: if (count!=3) return 0; break;
    case CM_POW: case CM_MOD: case CM_REM: if (count!=2) return 0; break;
    case CM_ABS: case CM_HYPOT: q->value=fabs(q->value); break;
    case CM_SIGN: *q=(CssQuantity){(q->value>0)-(q->value<0),CM_NUMBER}; break;
    case CM_SQRT:
        if (q->unit!=CM_NUMBER || q->value<0) return 0;
        q->value=sqrt(q->value);
        break;
    case CM_SIN: case CM_COS: case CM_TAN:
        if (q->unit==CM_ANGLE) q->value*=cm_pi/180;
        else if (q->unit!=CM_NUMBER) return 0;
        q->unit=CM_NUMBER;
        q->value=fn==CM_SIN ? sin(q->value) : fn==CM_COS ? cos(q->value) : tan(q->value);
        break;
    }
    return isfinite(q->value);
}

static int cm_product(CssMath *m, CssQuantity *q, unsigned depth) {
    if (!cm_atom(m,q,depth)) return 0;
    cm_space(m);
    while (*m->p=='*' || *m->p=='/') {
        char op=*m->p++;
        CssQuantity b;
        if (!cm_atom(m,&b,depth)) return 0;
        if (op=='*') {
            if (q->unit && b.unit) return 0;
            if (!q->unit) q->unit=b.unit;
            q->value*=b.value;
        } else {
            if (!b.value || (b.unit && q->unit!=b.unit)) return 0;
            if (b.unit) q->unit=CM_NUMBER;
            q->value/=b.value;
        }
        cm_space(m);
    }
    return isfinite(q->value);
}

static int cm_sum(CssMath *m, CssQuantity *q, unsigned depth) {
    if (!cm_product(m,q,depth)) return 0;
    while (*m->p=='+' || *m->p=='-') {
        if (!isspace((unsigned char)m->p[-1]) || !isspace((unsigned char)m->p[1])) return 0;
        char op=*m->p++;
        CssQuantity b;
        if (!cm_product(m,&b,depth) || !cm_compatible(q,&b,m->width)) return 0;
        q->value+=op=='+' ? b.value : -b.value;
    }
    return isfinite(q->value);
}

// Resolve functions wherever they occur in shorthand and transform values.
// Never expose a partially resolved declaration on syntax or capacity errors.
static int css_math(char *value, size_t cap, double width, double height) {
    if (!css_has_math(value)) return 1;
    if (!cap || cap>65536 || !isfinite(width) || width<=0 || !isfinite(height) || height<=0) return 0;
    char *out=malloc(cap);
    if (!out) return 0;
    CssMath m={value,width,height,512};
    size_t used=0;
    int ok=0;
    while (*m.p) {
        const char *start=m.p;
        if (*start=='\'' || *start=='"') {
            m.p++;
            while (*m.p && *m.p!=*start) {
                if (*m.p=='\\' && m.p[1]) m.p++;
                m.p++;
            }
            if (*m.p) m.p++;
        } else if (cm_ident(*start)) {
            while (cm_ident(*m.p)) m.p++;
            if (*m.p=='(' && cm_function(start,m.p-start)) {
                CssQuantity q;
                m.p=start;
                if (!cm_atom(&m,&q,0) || fabs(q.value)>1e10) goto done;
                static const char *units[]={"","px","deg","ms","%"};
                int n=snprintf(out+used,cap-used,"%.12g%s",q.value,units[q.unit]);
                if (n<0 || (size_t)n>=cap-used) goto done;
                used+=n;
                continue;
            }
        } else m.p++;
        size_t n=m.p-start;
        if (n>=cap-used) goto done;
        memcpy(out+used,start,n);
        used+=n;
    }
    memcpy(value,out,used);
    value[used]=0;
    ok=1;
done:
    free(out);
    return ok;
}

#endif
