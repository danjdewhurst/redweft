// ICU exports C symbols suffixed by its major version. Use UText so every
// boundary is a byte offset in the same UTF-8 string as HarfBuzz clusters.
#include <stdio.h>
enum { UPRIGHT, SIDEWAYS, TRANSFORM_ROTATE };
static int rw_boundaries(const char *text, size_t length, const char *locale,
                         unsigned char *map) {
    char name[80];
    void *lib = NULL;
    int version = 99;
    for (; version >= 63; version--) {
        snprintf(name,sizeof name,"libicuuc.so.%d",version);
        lib = dlopen(name,RTLD_LOCAL | RTLD_NOW);
        if (lib) break;
    }
    if (!lib) return -1;
    int result = -1, error = 0;
#define ICU(type, fn, args) snprintf(name,sizeof name,#fn "_%d",version); \
    type (*fn) args = dlsym(lib,name); if (!fn) goto done
    ICU(void *, utext_openUTF8, (void *,const char *,int64_t,int *));
    ICU(void *, utext_close, (void *));
    ICU(void *, ubrk_open, (int,const char *,const uint16_t *,int,int *));
    ICU(void, ubrk_setUText, (void *,void *,int *));
    ICU(int, ubrk_first, (void *));
    ICU(int, ubrk_next, (void *));
    ICU(void, ubrk_close, (void *));
    ICU(int, u_getPropertyEnum, (const char *));
    ICU(int, u_getPropertyValueEnum, (int,const char *));
    ICU(int, u_getIntPropertyValue, (int,int));
#undef ICU
    int vo = u_getPropertyEnum("Vertical_Orientation");
    int rotated = u_getPropertyValueEnum(vo,"R"), tr = u_getPropertyValueEnum(vo,"Tr");
    if (vo < 0 || rotated < 0 || tr < 0) goto done;
    void *input = utext_openUTF8(NULL,text,length,&error);
    void *it = ubrk_open(locale ? 2 : 0,locale ? locale : "root",NULL,0,&error);
    if (error <= 0) ubrk_setUText(it,input,&error);
    if (error <= 0) {
        int start = ubrk_first(it);
        while (start >= 0 && (size_t)start < length) {
            int end = ubrk_next(it);
            if (end <= start || (size_t)end > length) break;
            if (locale) map[start] = 1;
            else {
                uint32_t cp;
                if (!rw_scalar((const unsigned char *)text+start,length-start,&cp)) break;
                int value = u_getIntPropertyValue(cp,vo);
                memset(map+start,value == rotated ? SIDEWAYS :
                       value == tr ? TRANSFORM_ROTATE : UPRIGHT,end-start);
            }
            start = end;
        }
        if ((size_t)start == length) result = 0;
    }
    if (it) ubrk_close(it);
    if (input) utext_close(input);
done:
    dlclose(lib);
    return result;
}

int rw_breaks(const char *text, size_t length, int language,
              unsigned char *map, size_t capacity) {
    static const char *locales[] = {"ja@lb=strict","zh@lb=strict","ko@lb=strict"};
    if (language < 0 || language > 2 || length > 16384 || length != capacity) return -2;
    memset(map,0,length);
    return rw_boundaries(text,length,locales[language],map);
}
