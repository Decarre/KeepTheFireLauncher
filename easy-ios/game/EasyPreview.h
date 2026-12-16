#import <AVKit/AVKit.h>
#import <AVFoundation/AVFoundation.h>

#import "PreviewPixels.h"

// Capture only the AIR content. The launcher and the Tencent login sheet are separate views.
@interface EasyPreview : NSObject <AVPictureInPictureControllerDelegate, AVPictureInPictureSampleBufferPlaybackDelegate>
@property(nonatomic) AVPictureInPictureController *controller;
@property(nonatomic) AVSampleBufferDisplayLayer *video;
@property(nonatomic) NSTimer *clock;
@property(nonatomic) BOOL paused;
@property(nonatomic) BOOL automatic;
@property(nonatomic,copy) NSString *layoutMode;
@property(nonatomic) BOOL pending;
@property(nonatomic) BOOL awaitingFrame;
@property(nonatomic) BOOL hasFrame;
@property(nonatomic,weak) UIView *game;
@property(nonatomic) BOOL ready;
@property(nonatomic) BOOL starting;
@property(nonatomic) NSInteger missed;
@property(nonatomic) NSInteger stale;
@property(nonatomic) BOOL triedAutomatic;
@property(nonatomic) BOOL enteredBackground;
@property(nonatomic) NSInteger attempts;
@property(nonatomic,copy) void (^requestFrame)(void);
@property(nonatomic,copy) void (^status)(NSString *);
@property(nonatomic,copy) NSString *oldCategory;
@property(nonatomic,copy) NSString *oldMode;
@property(nonatomic) AVAudioSessionCategoryOptions oldOptions;
@end

@implementation EasyPreview
- (void)stop {
    [self.clock invalidate];
    self.clock = nil;
    self.game = nil;
    self.starting = self.ready = self.triedAutomatic = self.enteredBackground = NO;
    self.stale = self.missed = 0;
    self.pending = self.awaitingFrame = self.paused = self.hasFrame = NO;
    self.controller.delegate = nil;
    [self.controller stopPictureInPicture];
    self.controller = nil;
    [self.video flushAndRemoveImage];
    [self.video removeFromSuperlayer];
    self.video = nil;
    AVAudioSession *audio = AVAudioSession.sharedInstance;
    if (self.oldCategory && [audio.category isEqual:AVAudioSessionCategoryPlayback])
        [audio setCategory:self.oldCategory mode:self.oldMode options:self.oldOptions error:nil];
    self.oldCategory = nil;
}
- (void)configure:(UIView *)view automatic:(BOOL)automatic start:(BOOL)start {
    BOOL changed = self.automatic != automatic;
    self.automatic = automatic;
    if (changed) {
        self.ready = NO;
        self.status(automatic ? @"正在准备自动画中画…" : @"自动画中画已关闭");
    }
    if (!automatic && !start && !self.controller.pictureInPictureActive && !self.pending) { [self stop]; return; }
    if (!self.controller) {
        if (!view.window || ![AVPictureInPictureController isPictureInPictureSupported]) {
            self.status(@"当前设备不支持画中画"); return;
        }
        AVAudioSession *audio = AVAudioSession.sharedInstance;
        self.oldCategory = audio.category;
        self.oldOptions = audio.categoryOptions;
        self.oldMode = audio.mode;
        if (![audio setCategory:AVAudioSessionCategoryPlayback mode:AVAudioSessionModeMoviePlayback
            options:0 error:nil] || ![audio setActive:YES error:nil]) {
            [self stop]; self.status(@"无法启动画中画音视频会话"); return;
        }
        self.video = [AVSampleBufferDisplayLayer layer];
        self.game = view;
        self.video.videoGravity = AVLayerVideoGravityResizeAspect;
        [view.superview.layer insertSublayer:self.video below:view.layer];
        [self layoutVideo];
        AVPictureInPictureControllerContentSource *source = [[AVPictureInPictureControllerContentSource alloc]
            initWithSampleBufferDisplayLayer:self.video playbackDelegate:self];
        self.controller = [[AVPictureInPictureController alloc] initWithContentSource:source];
        self.controller.delegate = self;
        self.controller.requiresLinearPlayback = YES;
        __weak EasyPreview *weak = self;
        self.clock = [NSTimer timerWithTimeInterval:0.2 repeats:YES block:^(NSTimer *timer) {
            EasyPreview *preview = weak;
            if (!preview) { [timer invalidate]; return; }
            [preview tick];
        }];
        [NSRunLoop.mainRunLoop addTimer:self.clock forMode:NSRunLoopCommonModes];
    }
    self.controller.canStartPictureInPictureAutomaticallyFromInline = automatic;
    if (start && self.controller.pictureInPictureActive) { [self.controller stopPictureInPicture]; return; }
    if (start && !self.starting) {
        self.pending = YES;
        self.attempts = 0;
        self.status(@"正在准备画中画…");
    }
}
- (void)layoutVideo {
    if (!self.game.superview || !self.video) return;
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    self.video.frame = self.game.frame;
    [CATransaction commit];
}
- (void)leaving {
    if (!self.automatic || !self.controller || self.controller.pictureInPictureActive) return;
    self.triedAutomatic = YES;
    [self.controller invalidatePlaybackState];
}
- (void)returned {
    if (self.enteredBackground && self.triedAutomatic && !self.controller.pictureInPictureActive && !self.starting)
        self.status(self.hasFrame ? @"系统未自动开启，请检查「设置 → 通用 → 画中画」" : @"离开时未收到游戏画面");
    self.triedAutomatic = self.enteredBackground = NO;
    self.awaitingFrame = NO;
}
- (void)tick {
    if (self.video.status == AVQueuedSampleBufferRenderingStatusFailed || self.video.requiresFlushToResumeDecoding) {
        [self.video flush];
        self.ready = self.hasFrame = NO;
    }
    BOOL possible = self.hasFrame && self.controller.pictureInPicturePossible &&
        self.video.status == AVQueuedSampleBufferRenderingStatusRendering;
    if (self.pending && possible) {
        self.pending = NO;
        self.starting = YES;
        [self.controller startPictureInPicture];
    } else if (self.pending && ++self.attempts >= 35) {
        self.pending = NO;
        self.status(self.hasFrame ? @"系统画中画未就绪，请检查系统设置" : @"未取得有效游戏画面，请进入主城再试");
        if (!self.automatic) [self stop];
        return;
    } else if (self.automatic && possible && !self.ready && !self.controller.pictureInPictureActive && !self.starting) {
        self.ready = YES;
        self.status(@"自动画中画已就绪，可上滑回主屏幕");
    }
    if (self.awaitingFrame && ++self.stale >= 5) self.awaitingFrame = NO;
    if (self.paused || self.awaitingFrame || !self.video.readyForMoreMediaData) return;
    if (!self.pending && !self.starting && !self.controller.pictureInPictureActive && ++self.attempts % 2) return;
    self.awaitingFrame = YES;
    self.stale = 0;
    self.requestFrame();
}
// A CPU-rendered AIR view can still be captured if drawing its Flash display list fails.
- (CVPixelBufferRef)copyGamePixels CF_RETURNS_RETAINED {
    UIView *view = self.game;
    if (!view.window || view.hidden || CGRectIsEmpty(view.bounds) ||
        UIApplication.sharedApplication.applicationState != UIApplicationStateActive ||
        view.window.rootViewController.presentedViewController) return NULL;
    CVPixelBufferRef b = NULL;
    if (CVPixelBufferCreate(NULL,480,270,kCVPixelFormatType_32BGRA,
        (__bridge CFDictionaryRef)@{(__bridge id)kCVPixelBufferIOSurfacePropertiesKey:@{}}, &b)) return NULL;
    if (CVPixelBufferLockBaseAddress(b,0)) { CVPixelBufferRelease(b); return NULL; }
    size_t stride = CVPixelBufferGetBytesPerRow(b);
    void *dst = CVPixelBufferGetBaseAddress(b);
    CGColorSpaceRef color = CGColorSpaceCreateDeviceRGB();
    CGContextRef ctx = CGBitmapContextCreate(dst,480,270,8,stride,color,kCGBitmapByteOrder32Little|kCGImageAlphaPremultipliedFirst);
    CGColorSpaceRelease(color);
    BOOL good = NO;
    if (ctx) {
        CGContextSetRGBFillColor(ctx,0,0,0,1);
        CGContextFillRect(ctx,CGRectMake(0,0,480,270));
        CGFloat sx = 480/view.bounds.size.width, sy = 270/view.bounds.size.height;
        CGFloat k = [self.layoutMode isEqualToString:@"fit"] ? MIN(sx,sy) : MAX(sx,sy);
        if ([self.layoutMode isEqualToString:@"focus"]) k *= 1.12;
        CGContextTranslateCTM(ctx,240,135);
        CGContextScaleCTM(ctx,k,-k);
        CGContextTranslateCTM(ctx,-CGRectGetMidX(view.bounds),-CGRectGetMidY(view.bounds));
        CGContextClipToRect(ctx,view.bounds);
        UIGraphicsPushContext(ctx);
        [view drawViewHierarchyInRect:view.bounds afterScreenUpdates:NO];
        UIGraphicsPopContext();
        CGContextRelease(ctx);
        good = EasyPreviewHasPixels(dst,stride);
    }
    CVPixelBufferUnlockBaseAddress(b,0);
    if (!good) { CVPixelBufferRelease(b); return NULL; }
    return b;
}
- (void)submit:(CVPixelBufferRef)buffer {
    self.awaitingFrame = NO;
    if (!self.video) return;
    if (!buffer) {
        if (++self.missed == 5) self.status(@"游戏画面为空，等待有效画面");
        if (self.missed > 5 && self.missed % 5) return;
        CVPixelBufferRef fallback = [self copyGamePixels];
        if (!fallback) return;
        [self submit:fallback];
        CVPixelBufferRelease(fallback);
        return;
    }
    self.missed = 0;
    CMVideoFormatDescriptionRef format = NULL;
    if (CMVideoFormatDescriptionCreateForImageBuffer(NULL,buffer,&format)) return;
    CMSampleTimingInfo timing = {CMTimeMake(1,5),CMClockGetTime(CMClockGetHostTimeClock()),kCMTimeInvalid};
    CMSampleBufferRef sample = NULL;
    if (!CMSampleBufferCreateReadyWithImageBuffer(NULL,buffer,format,&timing,&sample)) {
        CFArrayRef attachments = CMSampleBufferGetSampleAttachmentsArray(sample,true);
        if (attachments && CFArrayGetCount(attachments)) {
            CFMutableDictionaryRef frame = (CFMutableDictionaryRef)CFArrayGetValueAtIndex(attachments,0);
            CFDictionarySetValue(frame,kCMSampleAttachmentKey_DisplayImmediately,kCFBooleanTrue);
        }
        [self.video enqueueSampleBuffer:sample];
        if (!self.hasFrame) [self.controller invalidatePlaybackState];
        self.hasFrame = YES;
        CFRelease(sample);
    }
    CFRelease(format);
}
- (void)pictureInPictureControllerDidStartPictureInPicture:(AVPictureInPictureController *)c {
    self.starting = self.triedAutomatic = NO;
    self.status(@"画中画预览中");
}
- (void)pictureInPictureControllerDidStopPictureInPicture:(AVPictureInPictureController *)c {
    self.paused = self.starting = self.ready = NO;
    self.status(@"已结束小窗预览");
    if (!self.automatic) [self stop];
}
- (void)pictureInPictureController:(AVPictureInPictureController *)c failedToStartPictureInPictureWithError:(NSError *)error {
    self.starting = self.triedAutomatic = NO;
    self.status([NSString stringWithFormat:@"系统未能启动画中画（%ld）",(long)error.code]);
    if (!self.automatic) [self stop];
}
- (void)pictureInPictureController:(AVPictureInPictureController *)c restoreUserInterfaceForPictureInPictureStopWithCompletionHandler:(void (^)(BOOL))done { done(YES); }
- (void)pictureInPictureController:(AVPictureInPictureController *)c setPlaying:(BOOL)playing {
    self.paused = !playing;
    [c invalidatePlaybackState];
}
- (BOOL)pictureInPictureControllerIsPlaybackPaused:(AVPictureInPictureController *)c { return self.paused; }
- (CMTimeRange)pictureInPictureControllerTimeRangeForPlayback:(AVPictureInPictureController *)c {
    return CMTimeRangeMake(kCMTimeZero,kCMTimePositiveInfinity);
}
- (void)pictureInPictureController:(AVPictureInPictureController *)c didTransitionToRenderSize:(CMVideoDimensions)size {}
- (void)pictureInPictureController:(AVPictureInPictureController *)c skipByInterval:(CMTime)step completionHandler:(void (^)(void))done { done(); }
@end
