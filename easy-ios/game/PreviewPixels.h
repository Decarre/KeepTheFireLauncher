#pragma once
#include <stdint.h>
#include <stddef.h>

// Ignore the letterbox edges and reject uniform or nearly black 480 x 270 frames.
static inline int EasyPreviewHasPixels(const void *base, size_t stride) {
    if (!base || stride < 480*4) return 0;
    unsigned lo = 255, hi = 0, lit = 0;
    for (unsigned y=32; y<238; y+=8) {
        const uint8_t *row = (const uint8_t *)base + y*stride;
        for (unsigned x=72; x<408; x+=8) {
            const uint8_t *pixel = row + x*4;
            unsigned light = (pixel[0] + 2*pixel[1] + pixel[2])/4;
            if (light < lo) lo = light;
            if (light > hi) hi = light;
            if (light >= 12) ++lit;
            if (lit >= 10 && hi-lo >= 12) return 1;
        }
    }
    return 0;
}
