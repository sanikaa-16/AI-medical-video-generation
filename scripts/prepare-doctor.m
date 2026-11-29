// Cuts the doctor out of the portrait and places them on solid green, so the video
// assembler can put animations behind them. Runs entirely on this Mac (macOS 14+).
// Run with: npm run doctor:prepare
#import <CoreImage/CoreImage.h>
#import <Foundation/Foundation.h>
#import <Vision/Vision.h>

static int fail(NSString *message) {
    fprintf(stderr, "%s\n", message.UTF8String);
    return 1;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 3) return fail(@"Usage: prepare-doctor <input> <output.png>");
        NSURL *input = [NSURL fileURLWithPath:@(argv[1])];
        CIImage *source = [CIImage imageWithContentsOfURL:input options:@{kCIImageApplyOrientationProperty : @YES}];
        if (!source) return fail([NSString stringWithFormat:@"Could not read %s", argv[1]]);

        NSError *error = nil;
        VNGenerateForegroundInstanceMaskRequest *request = [VNGenerateForegroundInstanceMaskRequest new];
        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCIImage:source options:@{}];
        if (![handler performRequests:@[ request ] error:&error])
            return fail([NSString stringWithFormat:@"Person detection failed: %@", error.localizedDescription]);
        VNInstanceMaskObservation *result = request.results.firstObject;
        if (!result || result.allInstances.count == 0) return fail(@"No person was found in the image.");

        CVPixelBufferRef mask = [result generateScaledMaskForImageForInstances:result.allInstances
                                                            fromRequestHandler:handler
                                                                         error:&error];
        if (!mask) return fail([NSString stringWithFormat:@"Could not build the mask: %@", error.localizedDescription]);

        CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        // Chroma green, #00B140.
        CIColor *colour = [CIColor colorWithRed:0 green:177.0 / 255 blue:64.0 / 255 colorSpace:space];
        CIImage *green = [[CIImage imageWithColor:colour] imageByCroppingToRect:source.extent];
        CIImage *output = [source imageByApplyingFilter:@"CIBlendWithMask"
                                    withInputParameters:@{
                                        kCIInputBackgroundImageKey : green,
                                        kCIInputMaskImageKey : [CIImage imageWithCVPixelBuffer:mask],
                                    }];
        BOOL written = [[CIContext context] writePNGRepresentationOfImage:output
                                                                    toURL:[NSURL fileURLWithPath:@(argv[2])]
                                                                   format:kCIFormatRGBA8
                                                               colorSpace:space
                                                                  options:@{}
                                                                    error:&error];
        CVPixelBufferRelease(mask);
        CGColorSpaceRelease(space);
        if (!written) return fail([NSString stringWithFormat:@"Could not write the image: %@", error.localizedDescription]);
        printf("Wrote %s\n", argv[2]);
    }
    return 0;
}
