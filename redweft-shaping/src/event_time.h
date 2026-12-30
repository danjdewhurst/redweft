// The host supplies a finite event history. Sampling never consults a live
// clock. Input order does not affect which interval contains a frame.
typedef struct { char name[64]; unsigned ms; } SvgInput;
struct EventLog { SvgInput items[64]; unsigned count; };

static int read_events(EventLog *log, const char *src, size_t len) {
    while (len) {
        if (log->count == 64) return 0;
        SvgInput *e = &log->items[log->count++];
        size_t i = 0;
        while (i < len && src[i] >= '0' && src[i] <= '9') {
            if (i >= 8) return 0;
            e->ms = e->ms*10+(src[i++]-'0');
        }
        if (!i || i >= len || src[i++] != ':' || e->ms > 86400000) return 0;
        const char *stop = memchr(src+i,';',len-i);
        if (!stop || stop == src+i || stop-(src+i) >= 64) return 0;
        memcpy(e->name,src+i,stop-(src+i));
        len -= stop+1-src;
        src = stop+1;
    }
    return 1;
}

static void consider_time(double time, double now, double start, int ending, double *best) {
    if (time > now) return;
    if (ending) {
        if (time >= start && time < *best) *best = time;
    } else if (time > *best) *best = time;
}

// For begin lists, restart at the last eligible occurrence. For end lists,
// stop at the first occurrence at or after the chosen begin.
static int event_time(const EventLog *log, char *spec, double now, double start,
                      int ending, double *best) {
    char *terms[256];
    int count = smil_values(spec,terms);
    if (!count) return 0;
    *best = ending ? INFINITY : -INFINITY;
    for (int i=0; i<count; i++) {
        const char *s = terms[i];
        double n;
        if (!strcmp(s,"indefinite")) continue;
        if (smil_number(s,&n,1)) {
            consider_time(n,now,start,ending,best);
            continue;
        }
        if (!isalpha((unsigned char)*s)) return 0;
        const char *p = s;
        while (isalnum((unsigned char)*p) || *p == '.' || *p == '_' || *p == '-') {
            if (*p == '-' && smil_number(p,&n,1)) break;
            p++;
        }
        size_t length = p-s;
        while (isspace((unsigned char)*p)) p++;
        double offset = 0;
        if (*p) {
            if (*p != '+' && *p != '-') return 0;
            int sign = *p++ == '-' ? -1 : 1;
            if (!smil_number(p,&offset,1) || offset < 0) return 0;
            offset *= sign;
        }
        for (unsigned j=0; j<log->count; j++) {
            const SvgInput *input = &log->items[j];
            if (input->ms <= now && strlen(input->name) == length && !memcmp(input->name,s,length))
                consider_time(input->ms+offset,now,start,ending,best);
        }
    }
    return 1;
}
