#ifndef REDWEFT_CSS_SELECTORS_H
#define REDWEFT_CSS_SELECTORS_H

// Read-only selectors. Ordinary chains run right to left from the subject.
// :has() runs its relative chains forwards from the anchor instead.
typedef struct { const char *s; size_t n; } SelText;
typedef struct {
    SelText name, value;
    int next, list, a, b;
    char kind, op;
} SelTest;
typedef struct {
    int tests, next, alternative;
    char edge;
    unsigned score;
} SelPart;
typedef struct {
    const char *p;
    const SmilXml *api;
    unsigned work;
    int tests, parts;
    SelTest test[129];
    SelPart part[65];
} SelParser;

static int sel_equal(SelText a, const char *s) {
    return strlen(s)==a.n && !memcmp(a.s,s,a.n);
}

static int sel_space(SelParser *s) {
    size_t n = strspn(s->p," \t\r\n\f");
    s->p += n;
    return n != 0;
}

static SelText sel_name(SelParser *s) {
    const char *start=s->p;
    while (isalnum((unsigned char)*s->p) || *s->p=='-' || *s->p=='_' ||
           (unsigned char)*s->p>=128) s->p++;
    return (SelText){start,(size_t)(s->p-start)};
}

static int sel_attribute(SelParser *s, SelTest *test) {
    sel_space(s);
    test->name=sel_name(s);
    if (!test->name.n || test->name.n>255) return 0;
    sel_space(s);
    if (*s->p!=']') {
        test->op='=';
        if (*s->p && strchr("~|^$*",*s->p)) test->op=*s->p++;
        if (*s->p!='=') return 0;
        s->p++;
        sel_space(s);
        if (*s->p=='"' || *s->p=='\'') {
            char quote=*s->p++;
            const char *end=strchr(s->p,quote);
            if (!end) return 0;
            test->value=(SelText){s->p,(size_t)(end-s->p)};
            s->p=end+1;
        } else {
            test->value=sel_name(s);
            if (!test->value.n) return 0;
        }
        sel_space(s);
    }
    if (*s->p!=']') return 0;
    s->p++;
    return 1;
}

static int sel_list(SelParser *,int,int,unsigned *);

#include "css_state.h"

// Parse An+B with room for the bounded sibling count when subtracting B.
static int sel_integer(SelParser *s, int *number) {
    if (!isdigit((unsigned char)*s->p)) return 0;
    long value=strtol(s->p,NULL,10);
    if (value>1000000000) return 0;
    s->p+=strspn(s->p,"0123456789");
    *number=(int)value;
    return 1;
}

static int sel_nth(SelParser *s, SelTest *t, int depth, unsigned *score) {
    int type=sel_equal(t->name,"nth-of-type") || sel_equal(t->name,"nth-last-of-type");
    if (!type && !sel_equal(t->name,"nth-child") && !sel_equal(t->name,"nth-last-child")) return 0;
    t->kind='n';
    t->op=(type ? 2 : 0) | (t->name.s[4]=='l');
    s->p++;
    sel_space(s);
    if (!strncasecmp(s->p,"even",4)) { t->a=2; s->p+=4; }
    else if (!strncasecmp(s->p,"odd",3)) { t->a=2; t->b=1; s->p+=3; }
    else {
        int sign=*s->p=='-' ? -1 : 1, magnitude=1;
        if (*s->p=='-' || *s->p=='+') s->p++;
        int number=sel_integer(s,&magnitude);
        if (*s->p=='n' || *s->p=='N') {
            t->a=sign*magnitude;
            const char *end=++s->p;
            sel_space(s);
            if (*s->p=='+' || *s->p=='-') {
                sign=*s->p++=='-' ? -1 : 1;
                sel_space(s);
                if (!sel_integer(s,&magnitude)) return 0;
                t->b=sign*magnitude;
            } else s->p=end;
        } else if (number) t->b=sign*magnitude;
        else return 0;
    }
    *score+=256;
    if (sel_space(s) && !type && !strncasecmp(s->p,"of",2)) {
        s->p+=2;
        unsigned max=0;
        if (!sel_space(s) || !(t->list=sel_list(s,depth+1,0,&max))) return 0;
        *score+=max;
    }
    if (*s->p!=')') return 0;
    s->p++;
    return 1;
}

static int sel_compound(SelParser *s, int index, int depth, unsigned *score) {
    SelPart *part=&s->part[index];
    for (;;) {
        char c=*s->p;
        int prefix=c && strchr("#.[:*",c);
        if (!prefix && part->tests) break;
        if (s->tests==128 || (c=='*' && part->tests)) return 0;
        SelTest *t=&s->test[++s->tests];
        *t=(SelTest){.kind=prefix ? c : 't', .next=part->tests};
        part->tests=s->tests;
        if (prefix) s->p++;
        if (c=='*') continue;
        if (c=='[') {
            if (!sel_attribute(s,t)) return 0;
            *score+=256;
            continue;
        }
        t->name=sel_name(s);
        if (!t->name.n) return 0;
        if (c!=':') {
            *score+=c=='#' ? 65536 : c=='.' ? 256 : 1;
            continue;
        }
        if (*s->p=='(') {
            if (t->name.n>4 && !memcmp(t->name.s,"nth-",4)) {
                if (!sel_nth(s,t,depth,score)) return 0;
                continue;
            }
            int has=sel_equal(t->name,"has"), where=sel_equal(t->name,"where");
            if (!has && !where && !sel_equal(t->name,"is") && !sel_equal(t->name,"not")) return 0;
            s->p++;
            unsigned max=0;
            t->list=sel_list(s,depth+1,has,&max);
            if (!t->list || *s->p!=')') return 0;
            s->p++;
            if (!where) *score+=max;
        } else {
            static const struct {const char *name; char state;} dynamic[]={
                {"hover",SEL_HOVER},{"active",SEL_ACTIVE},{"focus",SEL_FOCUS},
                {"focus-visible",SEL_VISIBLE},{"focus-within",SEL_WITHIN},
                {"checked",SEL_CHECKED},{"target",SEL_TARGET}
            };
            for (size_t i=0;i<sizeof dynamic/sizeof *dynamic;i++)
                if (sel_equal(t->name,dynamic[i].name)) t->op=dynamic[i].state;
            if (t->op) { t->kind='d'; *score+=256; continue; }
            static const char *names[]={"root","first-child","last-child","only-child",
                                        "first-of-type","last-of-type","only-of-type"};
            size_t k=0;
            while (k<sizeof names/sizeof *names && !sel_equal(t->name,names[k])) k++;
            if (k==sizeof names/sizeof *names) return 0;
            *score+=256;
        }
    }
    return 1;
}

static int sel_list(SelParser *s,int depth,int forward,unsigned *max) {
    if (depth>8) return 0;
    int list=0;
    for (;;) {
        unsigned score=0;
        int head=0, prev=0;
        for (;;) {
            int space=sel_space(s);
            if (prev && (!*s->p || *s->p==',' || *s->p==')')) break;
            char edge=' ';
            if (*s->p && strchr(">+~",*s->p)) {
                if (!prev && !forward) return 0;
                edge=*s->p++;
                sel_space(s);
            } else if (prev && !space) return 0;
            if (s->parts==64) return 0;
            int i=++s->parts;
            s->part[i]=(SelPart){.edge=edge};
            if (!sel_compound(s,i,depth,&score)) return 0;
            if (forward && prev) s->part[prev].next=i;
            else { head=i; s->part[i].next=prev; }
            prev=i;
        }
        s->part[head].score=score;
        if (score>*max) *max=score;
        s->part[head].alternative=list;
        list=head;
        if (*s->p!=',') return list;
        s->p++;
    }
}

static int sel_compare(const char *s, char op, SelText value) {
    if (!op) return 1;
    if (op=='=') return sel_equal(value,s);
    if (!value.n) return 0;
    if (op=='~') {
        while (*s) {
            s+=strspn(s," \t\r\n\f");
            size_t n=strcspn(s," \t\r\n\f");
            if (n==value.n && !memcmp(s,value.s,n)) return 1;
            s+=n;
        }
        return 0;
    }
    size_t n=strlen(s);
    if (n<value.n) return 0;
    if (op=='$') return !memcmp(s+n-value.n,value.s,value.n);
    if (op=='*') {
        for (size_t i=0;i<=n-value.n;i++) if (!memcmp(s+i,value.s,value.n)) return 1;
        return 0;
    }
    return !memcmp(s,value.s,value.n) && (op=='^' || n==value.n || s[value.n]=='-');
}

static int sel_match(SelParser *,SmilNode *,int,int);

static SmilNode *sel_sibling(SelParser *s,SmilNode *node,int forward,int same_type) {
    SmilNode *p=node;
    while (s->work) {
        s->work--;
        p=forward ? p->next : p->prev;
        if (!p || (p->type==1 && (!same_type || !strcmp(p->name,node->name)))) return p;
    }
    return NULL;
}

static int sel_check(SelParser *s,SmilNode *node,const SelTest *t) {
    if (t->kind=='d') return sel_state(s,node,t->op);
    if (t->kind=='n') {
        int position=0;
        for (SmilNode *p=node;p;p=sel_sibling(s,p,t->op&1,t->op&2)) {
            int i=t->list;
            while (i && !sel_match(s,p,i,0)) i=s->part[i].alternative;
            if (!t->list || i) position++;
            else if (p==node) return 0;
        }
        int delta=position-t->b;
        return !delta || (t->a && delta%t->a==0 && delta/t->a>=0);
    }
    if (t->kind=='*') return 1;
    if (t->kind=='t') return sel_equal(t->name,node->name);
    if (t->kind==':') {
        if (t->list) {
            int has=sel_equal(t->name,"has");
            for (int i=t->list;i;i=s->part[i].alternative)
                if (sel_match(s,node,i,has)) return !sel_equal(t->name,"not");
            return sel_equal(t->name,"not");
        }
        if (sel_equal(t->name,"root")) return node==s->api->root;
        int type=t->name.n>=7 && !memcmp(t->name.s+t->name.n-7,"of-type",7);
        return (t->name.s[0]=='l' || !sel_sibling(s,node,0,type)) &&
               (t->name.s[0]=='f' || !sel_sibling(s,node,1,type));
    }
    char key[256];
    int attr=t->kind=='[';
    if (attr) { memcpy(key,t->name.s,t->name.n); key[t->name.n]=0; }
    char *val=s->api->get(node,attr ? key : t->kind=='#' ? "id" : "class");
    if (!val) return 0;
    int ok=sel_compare(val,attr ? t->op : t->kind=='#' ? '=' : '~',attr ? t->value : t->name);
    s->api->release(val);
    return ok;
}

static int sel_match(SelParser *s, SmilNode *node, int i, int forward) {
    if (!s->work) return 0;
    s->work--;
    SelPart *part=&s->part[i];
    char edge=part->edge;
    if (!forward) {
        for (int j=part->tests;j;j=s->test[j].next)
            if (!sel_check(s,node,&s->test[j])) return 0;
        if (!part->next) return 1;
    }
    int sibling=edge=='+' || edge=='~';
    SmilNode *p=node;
    while (s->work) {
        if (sibling) p=sel_sibling(s,p,forward,0);
        else if (!forward) p=p==s->api->root ? NULL : p->parent;
        else if (p==node) p=s->api->first(node);
        else {
            SmilNode *next=edge==' ' ? s->api->first(p) : NULL;
            while (!next && p!=node) {
                next=s->api->next(p);
                p=p->parent;
            }
            p=next;
        }
        if (!p || !s->work) break;
        if (forward) {
            s->work--;
            int j=part->tests;
            while (j && sel_check(s,p,&s->test[j])) j=s->test[j].next;
            if (!j && (!part->next || sel_match(s,p,part->next,1))) return 1;
        } else if (sel_match(s,p,part->next,0)) return 1;
        if (edge=='+' || (edge=='>' && !forward)) break;
    }
    return 0;
}

static int css_selector(const SmilXml *api, SmilNode *node, const char *selector, unsigned *specificity) {
    if (strlen(selector)>4096) return 0;
    SelParser s;
    s.p=selector;
    s.api=api;
    s.tests=s.parts=0;
    s.work=16384;
    unsigned max=0;
    int list=sel_list(&s,0,0,&max), match=0;
    *specificity=0;
    if (*s.p) return 0;
    for (int i=list;i;i=s.part[i].alternative) {
        if (!sel_match(&s,node,i,0)) continue;
        if (s.part[i].score>*specificity) *specificity=s.part[i].score;
        match=1;
    }
    return s.work && match;
}

#endif
