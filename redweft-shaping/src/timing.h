#ifndef REDWEFT_TIMING_H
#define REDWEFT_TIMING_H

#include <float.h>

// The x controls lie in [0,1], so bisection also handles flat tangents.
// CSS y controls can overshoot. SMIL validates the tighter range itself.
static double rw_bezier(double t, double x1, double y1, double x2, double y2) {
    if (t<=0 || t>=1) return t;
    double lo=0, hi=1, u=0, v=0;
    for (int i=0;i<40;i++) {
        u=(lo+hi)/2;
        v=1-u;
        double x=3*v*v*u*x1+3*v*u*u*x2+u*u*u;
        if (x==t) break;
        if (x<t) lo=u;
        else hi=u;
    }
    return 3*v*v*u*y1+3*v*u*u*y2+u*u*u;
}

static int css_steps(char *args, double t, int before, double *out) {
    char *number=css_take(&args,',');
    const char *digits=number+(*number=='+');
    if (!*digits || strspn(digits,"0123456789")!=strlen(digits)) return 0;
    long steps=strtol(number,NULL,10);
    if (steps<1 || steps>1000000) return 0;
    const char *where=args ? css_trim(args) : "end";
    int start=!strcmp(where,"start") || !strcmp(where,"jump-start");
    int end=!strcmp(where,"end") || !strcmp(where,"jump-end");
    int both=!strcmp(where,"jump-both"), none=!strcmp(where,"jump-none");
    if (!(start || end || both || none) || (none && steps==1)) return 0;
    long jumps=steps+both-none;
    // Boundary times such as 29% can multiply to just below a step.
    double scaled=t*steps;
    long nearest=(long)(scaled+.5);
    int boundary=fabs(scaled-nearest)<=4*DBL_EPSILON*steps;
    long part=(boundary ? nearest : (long)scaled)+start+both;
    if (before && boundary) part--;
    *out=part<=0 ? 0 : part>=jumps ? 1 : (double)part/jumps;
    return 1;
}

// A second percentage duplicates a stop. Distribute omitted positions only
// after clamping explicit ones to a nondecreasing sequence.
static int css_linear(char *args, double t, double *out) {
    double x[64],y[64],last=-INFINITY;
    int n=0;
    while (args) {
        char *field=css_take(&args,','), *p;
        double value=strtod(field,&p);
        if (p==field || !isfinite(value) || fabs(value)>1e10) return 0;
        for (int k=0;k<2;k++) {
            if (n==64) return 0;
            y[n]=value;
            x[n]=NAN;
            if (*p) {
                if (!isspace((unsigned char)*p)) return 0;
                char *end;
                double pct=strtod(p,&end);
                if (p==end || *end!='%' || !isfinite(pct) || fabs(pct)>1e10) return 0;
                p=end+1;
                x[n]=last=pct/100<last ? last : pct/100;
            } else if (!n) x[n]=last=0;
            n++;
            if (!*p) break;
        }
        if (*p) return 0;
    }
    if (n<2) return 0;
    if (isnan(x[n-1])) x[n-1]=last>1 ? last : 1;
    int a=0;
    for (int b=1;b<n;b++) if (!isnan(x[b])) {
        for (int k=a+1;k<b;k++) x[k]=x[a]+(x[b]-x[a])*(k-a)/(b-a);
        a=b;
    }
    int i=0;
    while (i+1<n && x[i+1]<=t) i++;
    if (i==n-1 && t==x[i]) { *out=y[i]; return 1; }
    if (i==n-1) i--;
    *out=x[i+1]==x[i] ? (t<x[i] ? y[i] : y[i+1]) :
        y[i]+(y[i+1]-y[i])*(t-x[i])/(x[i+1]-x[i]);
    return isfinite(*out);
}

static int css_ease(const char *input, double t, int before, double *out) {
    size_t n=strlen(input);
    if (n<3 || n>256) return 0;
    char name[257];
    for (size_t i=0;i<=n;i++) name[i]=tolower((unsigned char)input[i]);
    if (!strcmp(name,"linear")) { *out=t; return 1; }
    if (!strcmp(name,"step-start") || !strcmp(name,"step-end")) {
        *out=!strcmp(name,"step-start") ? !(before && !t) : t==1 && !before;
        return 1;
    }
    static const struct {const char *name; double x1,y1,x2,y2;} curves[]={
        {"ease",.25,.1,.25,1}, {"ease-in",.42,0,1,1},
        {"ease-out",0,0,.58,1}, {"ease-in-out",.42,0,.58,1}
    };
    for (int i=0;i<4;i++) if (!strcmp(name,curves[i].name)) {
        *out=rw_bezier(t,curves[i].x1,curves[i].y1,curves[i].x2,curves[i].y2);
        return 1;
    }
    if (name[n-1]!=')') return 0;
    name[n-1]=0;
    if (!strncmp(name,"steps(",6)) return css_steps(name+6,t,before,out);
    if (!strncmp(name,"linear(",7)) return css_linear(name+7,t,out);
    if (strncmp(name,"cubic-bezier(",13)) return 0;
    char *args=name+13;
    double v[4];
    for (int i=0;i<4;i++) {
        if (!args || !smil_number(css_take(&args,','),&v[i],0)) return 0;
    }
    if (args || v[0]<0 || v[0]>1 || v[2]<0 || v[2]>1) return 0;
    *out=rw_bezier(t,v[0],v[1],v[2],v[3]);
    return 1;
}
#endif
