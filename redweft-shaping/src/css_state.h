// The event log is a snapshot of one pointer, focus and fragment target.
// Checked state is independent for each element. Events without an ID target
// the SVG root. Equal timestamps are ordered by the input list.
enum { SEL_HOVER=1, SEL_ACTIVE, SEL_FOCUS, SEL_VISIBLE, SEL_WITHIN, SEL_CHECKED, SEL_TARGET };

static int sel_signal(int state, const char *event) {
    switch (state) {
    case SEL_HOVER:
        if (!strncmp(event,"mouse",5)) event+=5;
        else if (!strncmp(event,"pointer",7)) event+=7;
        else break;
        if (!strcmp(event,"over") || !strcmp(event,"enter")) return 1;
        if (!strcmp(event,"out") || !strcmp(event,"leave")) return -1;
        break;
    case SEL_ACTIVE:
        if (!strcmp(event,"mousedown") || !strcmp(event,"pointerdown")) return 1;
        if (!strcmp(event,"mouseup") || !strcmp(event,"pointerup") ||
            !strcmp(event,"pointercancel")) return -1;
        break;
    case SEL_VISIBLE:
    case SEL_FOCUS:
    case SEL_WITHIN:
        if (!strcmp(event,"focus") || !strcmp(event,"focusin")) return 1;
        if (!strcmp(event,"blur") || !strcmp(event,"focusout")) return -1;
        break;
    case SEL_CHECKED:
        if (!strcmp(event,"check")) return 1;
        if (!strcmp(event,"uncheck")) return -1;
        break;
    case SEL_TARGET:
        if (!strcmp(event,"target")) return 1;
        if (!strcmp(event,"untarget")) return -1;
        break;
    }
    return 0;
}

static int sel_subject(SelParser *s, SmilNode *node, SelText id, int subtree) {
    if (!id.n) return node==s->api->root;
    for (SmilNode *p=node;p && s->work;) {
        s->work--;
        char *value=s->api->get(p,"id");
        if (value) {
            int found=sel_equal(id,value);
            s->api->release(value);
            if (found) return 1;
        }
        if (!subtree) break;
        SmilNode *next=s->api->first(p);
        while (!next && p!=node) {
            next=s->api->next(p);
            p=p->parent;
        }
        p=next;
    }
    return 0;
}

static int sel_state(SelParser *s, SmilNode *node, int state) {
    const EventLog *events=s->api->events;
    SelText subject={0};
    unsigned start=0, modality=0;
    int keyboard=1;
    int selected=-1;
    for (unsigned i=0;events && i<events->count;i++) {
        const SvgInput *e=&events->items[i];
        if (e->ms>s->api->time_ms) continue;
        const char *dot=strchr(e->name,'.'), *event=dot ? dot+1 : e->name;
        if (state==SEL_VISIBLE && e->ms>=modality && (!strcmp(event,"keydown") ||
            !strcmp(event,"mousedown") || !strcmp(event,"pointerdown"))) {
            keyboard=!strcmp(event,"keydown");
            modality=e->ms;
        }
        if (e->ms<start) continue;
        int signal=sel_signal(state,event);
        if (!signal) continue;
        SelText id={e->name,dot ? (size_t)(dot-e->name) : 0};
        if (state==SEL_CHECKED) {
            if (!sel_subject(s,node,id,0)) continue;
        } else if (signal<0) continue;
        selected=(int)i;
        start=e->ms;
        subject=id;
        if (signal<0) selected=-2;
    }
    if (state==SEL_CHECKED) {
        if (selected!=-1) return selected>=0;
        char *attr=s->api->get(node,"checked");
        if (!attr) return 0;
        s->api->release(attr);
        return 1;
    }
    if (selected<0 || !keyboard) return 0;
    // A late blur or leave for a different target cannot clear this state.
    for (unsigned i=0;i<events->count;i++) {
        const SvgInput *e=&events->items[i];
        if (e->ms>s->api->time_ms || e->ms<start || (e->ms==start && (int)i<=selected)) continue;
        const char *dot=strchr(e->name,'.');
        if (sel_signal(state,dot ? dot+1 : e->name)>=0) continue;
        if (state==SEL_ACTIVE || !dot || ((size_t)(dot-e->name)==subject.n &&
            !memcmp(subject.s,e->name,subject.n))) return 0;
    }
    return sel_subject(s,node,subject,state==SEL_HOVER || state==SEL_ACTIVE || state==SEL_WITHIN);
}
