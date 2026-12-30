// A cluster may contain several glyphs, including combining marks. Record
// missing coverage at its start, then choose only complete shared intervals.
enum { START_CLUSTER = 1, MISSING = 2, WANT_COLOR = 254, UNRESOLVED = 255 };
static int coverage(unsigned char *map, unsigned start, unsigned end,
                    const Info *info, unsigned count) {
    memset(map + start, 0, end - start);
    for (unsigned i = 0; i < count; i++) {
        unsigned p = info[i].cluster;
        if (p < start || p >= end) return 0;
        map[p] |= START_CLUSTER | (info[i].id ? 0 : MISSING);
    }
    return 1;
}

static int select_font(unsigned char *choice, const unsigned char *primary,
                       const unsigned char *candidate, unsigned start, unsigned end,
                       unsigned font, int color) {
    int pending = 0;
    for (unsigned p = start; p < end;) {
        unsigned q = p;
        int complete = 1, needed = 0, claimed = 0;
        do {
            if (candidate[q] & MISSING) complete = 0;
            if (choice[q] == WANT_COLOR) {
                needed = 1;
                if (!color) complete = 0;
            } else if (choice[q] == UNRESOLVED) needed = 1;
            else if (choice[q]) claimed = 1;
            q++;
        } while (q < end && !(primary[q] && candidate[q]));
        if (needed && complete && !claimed) memset(choice+p, font, q-p);
        else if (needed) pending = 1;
        p = q;
    }
    return pending;
}
