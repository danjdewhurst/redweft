#include "motion_path.h"

static char *motion_reference(const SmilXml *api, SmilNode *node, const char *id, int depth) {
    if (depth > 128) return NULL;
    for (SmilNode *p=api->first(node); p; p=api->next(p)) {
        if (!strcmp(p->name,"path")) {
            char *name = api->get(p,"id");
            int match = name && !strcmp(id,name);
            if (name) api->release(name);
            if (match) return api->get(p,"d");
        }
        char *path = motion_reference(api,p,id,depth+1);
        if (path) return path;
    }
    return NULL;
}

static int apply_motion(const SmilXml *api, SmilNode *parent, SmilNode *node,
                        double progress, double iterations) {
    char *path = NULL, *rotate = api->get(node,"rotate");
    SmilNode *child = api->first(node);
    if (child && !strcmp(child->name,"mpath")) {
        char *href = api->get(child,"href");
        if (href && *href == '#') path = motion_reference(api,api->root,href+1,0);
        if (href) api->release(href);
    } else path = api->get(node,"path");
    char motion[192], composed[8448];
    char *base = api->get(parent,"transform");
    int ok = motion_transform(path,rotate,progress,iterations,motion,sizeof motion);
    if (ok) {
        int n = snprintf(composed,sizeof composed,"%s %s",base ? base : "",motion);
        ok = n >= 0 && (size_t)n < sizeof composed && smil_set(api,parent,"transform",composed);
    }
    if (base) api->release(base);
    if (path) api->release(path);
    if (rotate) api->release(rotate);
    return ok;
}
