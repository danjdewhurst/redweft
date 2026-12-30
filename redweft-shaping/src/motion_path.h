#ifndef REDWEFT_MOTION_PATH_H
#define REDWEFT_MOTION_PATH_H

#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct { double x,y; } MotionPoint;
typedef struct {
    MotionPoint start, a, b, end;
    // For an ellipse a is its centre, b its radii, and angle/span are radians.
    double angle, span, co, si;
    int cubic;
} MotionSegment;

static MotionPoint motion_lerp(MotionPoint p, MotionPoint q, double t) {
    return (MotionPoint){p.x+t*(q.x-p.x),p.y+t*(q.y-p.y)};
}

// SVG arc endpoint to centre conversion, in the rotated ellipse's frame.
static int motion_arc(MotionSegment *s, const double *v) {
    double rx=fabs(v[0]), ry=fabs(v[1]);
    double dx=(s->start.x-s->end.x)/2, dy=(s->start.y-s->end.y)/2;
    if ((!dx && !dy) || !rx || !ry) return 1;
    double rot=v[2]*(3.141592653589793/180);
    s->co=cos(rot);
    s->si=sin(rot);
    double x=(s->co*dx+s->si*dy)/rx, y=(s->co*dy-s->si*dx)/ry;
    double r=hypot(x,y);
    if (!isfinite(r) || !r) return 0;
    if (r>1) { rx*=r; ry*=r; x/=r; y/=r; r=1; }
    if (rx>1e10 || ry>1e10) return 0;
    double k=sqrt(1-r*r)*(v[3]==v[4] ? -1 : 1);
    double cx=(y/r)*k, cy=-(x/r)*k;
    s->a=motion_lerp(s->start,s->end,0.5);
    s->a.x+=s->co*rx*cx-s->si*ry*cy;
    s->a.y+=s->si*rx*cx+s->co*ry*cy;
    s->b=(MotionPoint){rx,ry};
    s->angle=atan2(y-cy,x-cx);
    s->span=atan2(-y-cy,-x-cx)-s->angle;
    if (v[4] && s->span<0) s->span+=6.283185307179586;
    if (!v[4] && s->span>0) s->span-=6.283185307179586;
    return 1;
}

static MotionPoint motion_at(const MotionSegment *s, double t) {
    if (t<=0) return s->start;
    if (t>=1) return s->end;
    if (s->span) {
        double a=s->angle+t*s->span, x=s->b.x*cos(a), y=s->b.y*sin(a);
        return (MotionPoint){s->a.x+s->co*x-s->si*y,s->a.y+s->si*x+s->co*y};
    }
    if (!s->cubic) return motion_lerp(s->start,s->end,t);
    MotionPoint ab=motion_lerp(s->a,s->b,t);
    return motion_lerp(motion_lerp(motion_lerp(s->start,s->a,t),ab,t),
                       motion_lerp(ab,motion_lerp(s->b,s->end,t),t),t);
}

typedef struct { double distance, length, degrees; MotionPoint point; } MotionSample;

// Measure once, then walk to the target distance. Bound the work in both
// passes without retaining a flattened path or allocating per-point objects.
static int motion_walk(const char *p, MotionSample *sample) {
    MotionPoint cur={0}, sub={0}, control={0};
    int cmd=0, prev=0, steps=0;
    sample->length=0;
    for (;;) {
        p+=strspn(p," \r\n\t");
        if (!*p) break;
        int explicit_cmd=isalpha((unsigned char)*p);
        if (explicit_cmd) cmd=*p++;
        int c=toupper(cmd);
        if (!cmd || (!prev && c!='M')) return 0;
        int n;
        switch (c) {
            case 'Z': n=0; break;
            case 'H': case 'V': n=1; break;
            case 'M': case 'L': case 'T': n=2; break;
            case 'Q': case 'S': n=4; break;
            case 'C': n=6; break;
            case 'A': n=7; break;
            default: return 0;
        }
        double v[7];
        for (int i=0; i<n; i++) {
            p+=strspn(p," \r\n\t");
            if ((i || !explicit_cmd) && *p==',') {
                p++;
                p+=strspn(p," \r\n\t");
            }
            if (c=='A' && (i==3 || i==4)) {
                if (*p!='0' && *p!='1') return 0;
                v[i]=*p++-'0';
            } else {
                char *end;
                v[i]=strtod(p,&end);
                if (p==end || !isfinite(v[i]) || fabs(v[i])>1e8) return 0;
                p=end;
            }
        }
        MotionPoint base=islower(cmd) ? cur : (MotionPoint){0,0};
        MotionSegment s={.start=cur};
        if (c=='H') s.end=(MotionPoint){base.x+v[0],cur.y};
        else if (c=='V') s.end=(MotionPoint){cur.x,base.y+v[0]};
        else if (c=='Z') { s.end=sub; cmd=0; }
        else s.end=(MotionPoint){base.x+v[n-2],base.y+v[n-1]};
        if (c=='M') {
            cur=sub=s.end;
            cmd=cmd=='M' ? 'L' : 'l';
            prev=c;
            continue;
        }
        if (c=='A' && !motion_arc(&s,v)) return 0;
        if (c=='C' || c=='S' || c=='Q' || c=='T') {
            s.cubic=1;
            if (c=='C' || c=='Q') s.a=(MotionPoint){base.x+v[0],base.y+v[1]};
            else {
                int reflect=c=='S' ? prev=='C'||prev=='S' : prev=='Q'||prev=='T';
                s.a=reflect ? motion_lerp(control,cur,2) : cur;
            }
            if (c=='C' || c=='S') {
                control=s.b=(MotionPoint){base.x+v[n-4],base.y+v[n-3]};
            } else {
                control=s.a;
                s.a=motion_lerp(cur,control,2.0/3);
                s.b=motion_lerp(s.end,control,2.0/3);
            }
        }
        int count=s.span ? 256 : s.cubic ? 128 : 1;
        steps+=count;
        if (steps>65536) return 0;
        for (int i=1; i<=count; i++) {
            MotionPoint next=motion_at(&s,(double)i/count);
            double len=hypot(next.x-cur.x,next.y-cur.y);
            if (len>0 && sample->distance>=sample->length &&
                sample->distance<=sample->length+len) {
                double f=fmin(1,(sample->distance-sample->length)/len);
                double t=(i-1+f)/count;
                sample->point=motion_at(&s,t);
                MotionPoint a=motion_at(&s,t-1e-6), b=motion_at(&s,t+1e-6);
                if (a.x==b.x && a.y==b.y) { a=cur; b=next; }
                sample->degrees=atan2(b.y-a.y,b.x-a.x)*(180/3.141592653589793);
                if (f<1) return 1;
            }
            sample->length+=len;
            cur=next;
        }
        prev=c;
    }
    if (sample->distance<0) sample->point=cur;
    return sample->length>0;
}

static int motion_transform(const char *path, const char *rotate, double progress, double iterations,
                            char *out, size_t cap) {
    if (!path || strlen(path)>8192 || !(progress>=0 && progress<=1)) return 0;
    MotionSample s={.distance=-1};
    if (!motion_walk(path,&s)) return 0;
    MotionPoint end=s.point;
    s.distance=progress*s.length;
    if (!motion_walk(path,&s)) return 0;
    s.point.x+=iterations*end.x;
    s.point.y+=iterations*end.y;
    double angle=0;
    if (rotate) {
        if (!strcmp(rotate,"auto")) angle=s.degrees;
        else if (!strcmp(rotate,"auto-reverse")) angle=s.degrees+180;
        else {
            char *end;
            angle=strtod(rotate,&end);
            if (rotate==end || !isfinite(angle) || (*end && strcmp(end,"deg"))) return 0;
        }
    }
    int n=snprintf(out,cap,"translate(%.10g %.10g) rotate(%.10g)",s.point.x,s.point.y,angle);
    return n>=0 && (size_t)n<cap;
}
#endif
