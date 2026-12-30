// Standalone checks for the private SVG sampler. Run from redweft-shaping:
// cc -O2 test_svg.c -o ../build/test-svg -lm -ldl -lz && ../build/test-svg
#include <assert.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "src/svg_palette.h"

static void frames(unsigned width, const char *expected) {
    const char *xml = "<svg><style>"
        "@keyframes fade {from{opacity:0}50%{opacity:0.75}to{opacity:1}}"
        "@media (min-width: 600px) {@keyframes fade {from{opacity:0}to{opacity:1}}}"
        "rect {animation:fade 1s linear}"
        "</style><rect/></svg>";
    SvgOptions options = {.time_ms=500,.width=width,.height=480};
    char *out;
    unsigned len;
    assert(prepare_svg(xml,strlen(xml),&options,&out,&len)==1);
    assert(len==strlen(out) && strstr(out,expected));
    free(out);
}

static void expansion(unsigned elements, char value, int expected) {
    // A small stylesheet can expand into many megabytes of attributes.
    char *xml = malloc(8192+4*elements);
    assert(xml);
    char *p = stpcpy(xml,"<svg><style><![CDATA[g {font-family:");
    memset(p,value,4096);
    p = stpcpy(p+4096,"}]]></style>");
    for (unsigned i=0;i<elements;i++) p = stpcpy(p,"<g/>");
    p = stpcpy(p,"</svg>");
    SvgOptions options = {0};
    char *out;
    unsigned len;
    assert(prepare_svg(xml,p-xml,&options,&out,&len)==expected);
    if (expected==1) assert(len==strlen(out) && len<=MAX_DOCUMENT);
    else assert(!out && !len);
    free(out);
    free(xml);
}

int main(void) {
    frames(320,"opacity=\"0.75\"");
    frames(640,"opacity=\"0.5\"");
    expansion(4,'a',1);
    expansion(100000,'a',-2);
    // Raw attributes fit. Escaping double quotes during serialization exceeds the cap.
    expansion(900,'"',-2);
    return 0;
}
