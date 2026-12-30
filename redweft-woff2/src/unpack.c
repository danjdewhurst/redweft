// Keep the optional FreeType dependency local to WOFF2 builds. Use the
// public memory-face API only. No FreeType objects outlive the input slice.
#include <stddef.h>
#include <dlfcn.h>

typedef struct FT_LibraryRec_ *Library;
typedef struct FT_FaceRec_ *Face;

int rw_unpack_woff2(const unsigned char *data, size_t length,
                    unsigned char *output, size_t capacity) {
#ifdef __APPLE__
    void *handle = dlopen("libfreetype.6.dylib", RTLD_NOW | RTLD_LOCAL);
#else
    void *handle = dlopen("libfreetype.so.6", RTLD_NOW | RTLD_LOCAL);
#endif
    if (!handle) return -1;
    int (*init)(Library *) = dlsym(handle, "FT_Init_FreeType");
    int (*open_face)(Library, const unsigned char *, long, long, Face *) =
        dlsym(handle, "FT_New_Memory_Face");
    int (*read_table)(Face, unsigned long, long, unsigned char *, unsigned long *) =
        dlsym(handle, "FT_Load_Sfnt_Table");
    int (*release)(Face) = dlsym(handle, "FT_Done_Face");
    int (*close_lib)(Library) = dlsym(handle, "FT_Done_FreeType");
    int status = -1;
    Library library;
    if (init && open_face && read_table && release && close_lib && !init(&library)) {
        Face face;
        status = 1;
        if (!open_face(library, data, (long)length, 0, &face)) {
            // Tag zero reads the reconstructed SFNT. Query the real size
            // before copying, even if the WOFF2 header promises a smaller one.
            unsigned long size = 0;
            if (!read_table(face, 0, 0, NULL, &size) && size <= capacity && size > 0 &&
                !read_table(face, 0, 0, output, &size))
                status = (int)size;
            release(face);
        }
        close_lib(library);
    }
    dlclose(handle);
    return status;
}
