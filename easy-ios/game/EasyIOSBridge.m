#import <UIKit/UIKit.h>
#import <Security/Security.h>
#import <CommonCrypto/CommonDigest.h>
#import <WebKit/WebKit.h>
#import "FlashRuntimeExtensions.h"
#import "EasyPreview.h"

static NSString *const AppKeys[] = {@"easy.accounts", @"easy.startup-target", @"easy.daily-plans", @"easy.display"};
static NSString *const AppChannel = @"easyMobile";
static NSString *const SelectorURL = @"https://huoying.qq.com/server/website/";

static BOOL Match(NSString *value, NSString *pattern) {
    return [value isKindOfClass:NSString.class] && [value rangeOfString:pattern
        options:NSRegularExpressionSearch].location != NSNotFound;
}

static BOOL IsOfficialPortal(NSURL *url) {
    NSString *host = url.host.lowercaseString;
    return [url.scheme isEqualToString:@"https"] && !url.user && !url.password &&
        (!url.port || url.port.integerValue == 443) &&
        ([host isEqualToString:@"qq.com"] || [host hasSuffix:@".qq.com"]);
}

// Keep ordinary web navigation HTTPS-only. A login iframe may ask iOS to open QQ.
static BOOL IsQQLoginAction(WKNavigationAction *action) {
    WKSecurityOrigin *origin = action.sourceFrame.securityOrigin;
    NSString *host = origin.host.lowercaseString;
    if (![origin.protocol isEqual:@"https"] || (origin.port && origin.port != 443) ||
        !([host isEqual:@"huoying.qq.com"] || [host isEqual:@"graph.qq.com"] ||
          [host isEqual:@"connect.qq.com"] || [host isEqual:@"ptlogin2.qq.com"] ||
          [host hasSuffix:@".ptlogin2.qq.com"] || [host hasSuffix:@".connect.qq.com"])) return NO;
    NSURL *url = action.request.URL;
    if (url.user || url.password || url.port || !url.host.length) return NO;
    NSString *scheme = url.scheme.lowercaseString;
    if (![@[@"mqq", @"mqqapi", @"wtloginmqq", @"mqqopensdkapi", @"mqqopensdkapiv2",
            @"mqqopensdkssologin"] containsObject:scheme]) return NO;
    NSString *route = [url.host.lowercaseString stringByAppendingString:url.path.lowercaseString ?: @""];
    return Match(route,@"^(ptlogin|wtlogin|openmobile|oauth|login|sso|qlogin|opensdk|open_login)(/|$)");
}

static BOOL IsGameEntry(NSURL *url) {
    return IsOfficialPortal(url) && [url.host isEqualToString:@"game.huoying.qq.com"] &&
        [url.path isEqualToString:@"/main.html"];
}

static NSString *JSON(id value) {
    if (![NSJSONSerialization isValidJSONObject:value]) return nil;
    NSData *bytes = [NSJSONSerialization dataWithJSONObject:value options:0 error:NULL];
    return bytes ? [[NSString alloc] initWithData:bytes encoding:NSUTF8StringEncoding] : nil;
}

// Keep each QQ in a separate device-only Keychain item. Migrate the old recent slot on read.
static NSString *const AutoRole = @"easy.autoRole";
static NSDictionary *SessionQuery(NSString *account) {
    NSMutableDictionary *query = [@{(__bridge id)kSecClass:(__bridge id)kSecClassGenericPassword,
        (__bridge id)kSecAttrService:@"local.easyios.game.session.v1"} mutableCopy];
    if (account) query[(__bridge id)kSecAttrAccount] = account;
    return query;
}
static BOOL ForgetSession(NSString *account) {
    OSStatus result = SecItemDelete((__bridge CFDictionaryRef)SessionQuery(account));
    return result == errSecSuccess || result == errSecItemNotFound;
}
static BOOL WriteSession(NSDictionary *value) {
    NSData *data = [NSJSONSerialization dataWithJSONObject:value options:0 error:nil];
    if (!data) return NO;
    NSMutableDictionary *query = SessionQuery(value[@"qq"]).mutableCopy;
    NSDictionary *attrs = @{(__bridge id)kSecValueData:data,
        (__bridge id)kSecAttrAccessible:(__bridge id)kSecAttrAccessibleWhenUnlockedThisDeviceOnly};
    OSStatus result = SecItemUpdate((__bridge CFDictionaryRef)query, (__bridge CFDictionaryRef)attrs);
    if (result != errSecItemNotFound) return result == errSecSuccess;
    [query addEntriesFromDictionary:attrs];
    return SecItemAdd((__bridge CFDictionaryRef)query, NULL) == errSecSuccess;
}
static NSArray *SavedSessions(void) {
    NSMutableDictionary *query = SessionQuery(nil).mutableCopy;
    query[(__bridge id)kSecReturnData] = @YES;
    query[(__bridge id)kSecReturnAttributes] = @YES;
    query[(__bridge id)kSecMatchLimit] = (__bridge id)kSecMatchLimitAll;
    CFTypeRef items = NULL;
    if (SecItemCopyMatching((__bridge CFDictionaryRef)query, &items) != errSecSuccess) return @[];
    NSArray *results = CFBridgingRelease(items);
    NSMutableDictionary *records = [NSMutableDictionary dictionary];
    NSDictionary *legacy = nil;
    for (NSDictionary *item in results) {
        NSString *key = item[(__bridge id)kSecAttrAccount];
        NSData *data = item[(__bridge id)kSecValueData];
        if (!key.length || !data.length) continue;
        NSDictionary *value = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        if (![value isKindOfClass:NSDictionary.class] || !Match(value[@"qq"], @"^[0-9]{5,12}$") ||
            !Match(value[@"zone"], @"^[0-9]{1,8}$") || ![value[@"cookies"] isKindOfClass:NSArray.class]) continue;
        NSTimeInterval until = [value[@"until"] doubleValue];
        if (until > 0 && until <= NSDate.date.timeIntervalSince1970) { ForgetSession(key); continue; }
        if ([key isEqual:@"recent"]) legacy = value;
        else if ([key isEqual:value[@"qq"]]) records[key] = value;
    }
    if (legacy) {
        NSString *qq = legacy[@"qq"];
        if (records[qq] || WriteSession(legacy)) ForgetSession(@"recent");
        if (!records[qq]) records[qq] = legacy;
    }
    return [records.allValues sortedArrayUsingComparator:^NSComparisonResult(NSDictionary *a, NSDictionary *b) {
        return [(b[@"used"] ?: @0) compare:(a[@"used"] ?: @0)];
    }];
}

static UIViewController *Presenter(void) {
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
        if (![scene isKindOfClass:UIWindowScene.class]) continue;
        for (UIWindow *window in ((UIWindowScene *)scene).windows) {
            if (window.isKeyWindow && window.rootViewController.viewIfLoaded.window)
                return window.rootViewController;
        }
    }
    return nil;
}

@interface EasyWorkspace : UIView
@property(nonatomic, copy) void (^onLayout)(void);
@end

@implementation EasyWorkspace
- (void)layoutSubviews {
    [super layoutSubviews];
    if (self.onLayout) self.onLayout();
}
- (void)safeAreaInsetsDidChange {
    [super safeAreaInsetsDidChange];
    [self setNeedsLayout];
}
- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event {
    UIView *hit = [super hitTest:point withEvent:event];
    return hit == self ? nil : hit;
}
@end

@interface EasyIOSBridge : NSObject <WKNavigationDelegate, WKScriptMessageHandler, WKUIDelegate, UIGestureRecognizerDelegate>
@property FREContext context;
@property(nonatomic) EasyPreview *preview;
@property(nonatomic) BOOL ownsIdleTimer;
@property(nonatomic) NSURL *homeURL;
@property(nonatomic) WKWebView *home;
@property(nonatomic) EasyWorkspace *workspace;
@property(nonatomic) UIButton *expand;
@property(nonatomic) UIScreenEdgePanGestureRecognizer *openGesture;
@property(nonatomic) UIPanGestureRecognizer *closeGesture;
@property(nonatomic, weak) UIWindow *gestureWindow;
@property(nonatomic) CGFloat drawerWidth;
@property(nonatomic) NSInteger renderWidth;
@property(nonatomic) CGFloat drawerProgress;
@property(nonatomic) BOOL drawerMoving;
@property(nonatomic, weak) UIView *gameView;
@property(nonatomic) UIViewAutoresizing originalAutoresizing;
@property(nonatomic) BOOL originalClipping;
@property(nonatomic) BOOL playing;
@property(nonatomic) BOOL topBar;
@property(nonatomic) BOOL panelOpen;
@property(nonatomic) BOOL dockPending;
@property(nonatomic) BOOL collapsed;
@property(nonatomic) BOOL floating;
@property(nonatomic) BOOL testingSidebar;
@property(nonatomic, copy) NSString *gameStatus;
@property(nonatomic, copy) NSString *profileKey;
@property(nonatomic, copy) NSString *runID;
@property(nonatomic, strong) NSMutableDictionary *settings;
@property(nonatomic) WKWebView *portal;
@property(nonatomic) BOOL desktopPortal;
@property(nonatomic) UIBarButtonItem *loginMode;
@property(nonatomic) UIBarButtonItem *reloadItem;
@property(nonatomic) UIViewController *portalPage;
@property(nonatomic, copy) NSString *ticket;
@property(nonatomic, copy) NSString *expectedQQ;
@property(nonatomic, copy) NSString *expectedZone;
@property(nonatomic, copy) NSString *captureScript;
@property(nonatomic) NSUInteger navigation;
@property(nonatomic) BOOL handedOff;
@property(nonatomic) BOOL remember;
@property(nonatomic) BOOL startupChecked;
@property(nonatomic) BOOL resuming;
@property(nonatomic,copy) NSString *saveNotice;
@property(nonatomic) BOOL smoke;
- (void)show;
- (void)dock;
- (void)restoreGameView;
- (void)layoutWorkspace;
- (void)updateHome;
- (void)testSidebar;
- (void)collapseSidebar;
- (void)setDrawerClosed:(BOOL)closed animated:(BOOL)animated;
- (void)syncDrawerGestures;
- (void)close;
- (void)openPortal:(NSDictionary *)target;
@end

@implementation EasyIOSBridge

- (void)applyPower:(BOOL)start {
    UIApplication *app = UIApplication.sharedApplication;
    NSData *raw = [self.settings[@"easy.display"] dataUsingEncoding:NSUTF8StringEncoding];
    id prefs = raw ? [NSJSONSerialization JSONObjectWithData:raw options:0 error:nil] : nil;
    if (![prefs isKindOfClass:NSDictionary.class]) prefs = nil;
    NSInteger width = [prefs[@"renderWidth"] isKindOfClass:NSNumber.class] ? [prefs[@"renderWidth"] integerValue] : 0;
    if (width != 1600 && width != 1920) width = 0;
    if (self.renderWidth != width) {
        self.renderWidth = width;
        if (self.playing) [self layoutWorkspace];
    }
    BOOL awake = self.playing && !self.smoke && [prefs[@"keepAwake"] isEqual:@YES] &&
        app.applicationState == UIApplicationStateActive;
    if (awake && !app.idleTimerDisabled) {
        self.ownsIdleTimer = YES;
        app.idleTimerDisabled = YES;
    } else if (!awake && self.ownsIdleTimer) {
        app.idleTimerDisabled = NO;
        self.ownsIdleTimer = NO;
    }
    if (!self.playing || self.smoke) { [self.preview stop]; return; }
    BOOL automatic = [prefs[@"autoPiP"] isEqual:@YES];
    if (!self.preview && !automatic && !start) return;
    if (!self.preview) {
        self.preview = [EasyPreview new];
        __weak EasyIOSBridge *weak = self;
        self.preview.requestFrame = ^{
            EasyIOSBridge *owner = weak;
            if (!owner.context || !owner.playing || FREDispatchStatusEventAsync(owner.context,
                (const uint8_t *)"previewFrame",(const uint8_t *)"") != FRE_OK)
                owner.preview.awaitingFrame = NO;
        };
        self.preview.status = ^(NSString *text) {
            [weak.home evaluateJavaScript:[NSString stringWithFormat:@"window.easyPiPStatus?.(%@)",JSON(@[text])] completionHandler:nil];
        };
    }
    self.preview.layoutMode = [prefs[@"pipLayout"] isKindOfClass:NSString.class] ? prefs[@"pipLayout"] : @"fill";
    [self.preview configure:self.gameView automatic:automatic start:start];
}
- (void)activityChanged:(NSNotification *)note {
    BOOL foreground = [note.name isEqual:UIApplicationDidBecomeActiveNotification];
    [self.home evaluateJavaScript:foreground ? @"window.activityFocus?.(true)" : @"window.activityFocus?.(false)" completionHandler:nil];
    if ([note.name isEqual:UIApplicationWillResignActiveNotification]) {
        [self.preview leaving];
        if (self.ownsIdleTimer) UIApplication.sharedApplication.idleTimerDisabled = NO;
        self.ownsIdleTimer = NO;
    } else if ([note.name isEqual:UIApplicationDidEnterBackgroundNotification]) {
        self.preview.enteredBackground = YES;
    } else {
        [self applyPower:NO];
        [self.preview returned];
    }
}
- (void)prepareHome {
    if (self.home) return;
    for (NSString *name in @[UIApplicationDidBecomeActiveNotification, UIApplicationWillResignActiveNotification, UIApplicationDidEnterBackgroundNotification])
        [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(activityChanged:) name:name object:nil];
    NSBundle *bundle = NSBundle.mainBundle;
    self.homeURL = [bundle URLForResource:@"index" withExtension:@"html" subdirectory:@"launcher"];
    NSURL *captureURL = [bundle URLForResource:@"entry" withExtension:@"js" subdirectory:@"session"];
    self.captureScript = [NSString stringWithContentsOfURL:captureURL encoding:NSUTF8StringEncoding error:NULL];
#if TARGET_OS_SIMULATOR
    self.smoke = [NSProcessInfo.processInfo.arguments containsObject:@"--easy-game-smoke"];
#endif
    NSMutableDictionary *stored = [NSMutableDictionary dictionary];
    for (NSUInteger i = 0; i < sizeof(AppKeys) / sizeof(*AppKeys); i++) {
        NSString *key = AppKeys[i];
        NSString *value = [NSUserDefaults.standardUserDefaults stringForKey:key];
        if (value) stored[key] = value;
    }
    NSDictionary *snapshot = [NSUserDefaults.standardUserDefaults dictionaryForKey:@"easy.snapshot"];
    self.settings = snapshot ? snapshot.mutableCopy : stored;
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    [config.userContentController addScriptMessageHandler:self name:AppChannel];
    NSString *source = [NSString stringWithFormat:
        @"globalThis.easyIOSInitialStorage=%@;globalThis.easyIOSGameHost=true;globalThis.easyKeychainSupported=true;globalThis.easyTimedSettings=%@;", JSON(self.settings),
        JSON([NSUserDefaults.standardUserDefaults dictionaryForKey:@"easy.timed"] ?: @{})];
    [config.userContentController addUserScript:[[WKUserScript alloc] initWithSource:source
        injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
    self.home = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    self.home.navigationDelegate = self;
    self.home.UIDelegate = self;
    self.home.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    self.workspace = [EasyWorkspace new];
    self.workspace.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.home.autoresizingMask = UIViewAutoresizingNone;
    self.home.clipsToBounds = YES;
    [self.workspace addSubview:self.home];
    self.expand = [UIButton buttonWithType:UIButtonTypeSystem];
    [self.expand setTitle:@"续火" forState:UIControlStateNormal];
    [self.expand setTitleColor:[UIColor colorWithRed:1 green:0.70 blue:0.43 alpha:1] forState:UIControlStateNormal];
    self.expand.backgroundColor = [UIColor colorWithRed:.13 green:.14 blue:.19 alpha:1];
    self.expand.layer.cornerRadius = 8;
    self.expand.accessibilityLabel = @"展开续火侧栏";
    self.expand.hidden = YES;
    [self.expand addTarget:self action:@selector(expandSidebar) forControlEvents:UIControlEventTouchUpInside];
    self.openGesture = [[UIScreenEdgePanGestureRecognizer alloc] initWithTarget:self action:@selector(dragDrawer:)];
    self.openGesture.edges = UIRectEdgeLeft;
    self.openGesture.delegate = self;
    self.closeGesture = [[UIPanGestureRecognizer alloc] initWithTarget:self action:@selector(dragDrawer:)];
    self.closeGesture.delegate = self;
    [self.home addGestureRecognizer:self.closeGesture];
    [self.workspace addSubview:self.expand];
    __weak EasyIOSBridge *weakSelf = self;
    self.workspace.onLayout = ^{ [weakSelf layoutWorkspace]; };
    [self.home loadFileURL:self.homeURL allowingReadAccessToURL:[self.homeURL URLByDeletingLastPathComponent]];
}

- (void)layoutWorkspace {
    UIWindow *window = self.workspace.window;
    UIView *game = window.rootViewController.viewIfLoaded;
    if (!window || !self.playing) {
        self.home.frame = self.workspace.bounds;
        return;
    }
    if (!game.superview || game == self.workspace || game.window != window) return;
    const CGRect safe = UIEdgeInsetsInsetRect(window.bounds, window.safeAreaInsets);
    if (CGRectGetWidth(safe) < 2 || CGRectGetHeight(safe) < 2) return;
    const CGFloat toolbar = self.topBar && !self.collapsed ? 52 : 0;
    const CGFloat sidebarWidth = MIN(340, MIN(CGRectGetWidth(safe) * .55, MAX(228, CGRectGetWidth(safe) * .27)));
    const CGFloat gap = self.floating ? 8 : 0;
    const CGFloat leading = CGRectGetMinX(safe) + gap;
    self.drawerWidth = sidebarWidth + leading;
    const CGFloat offset = self.floating ? self.drawerWidth * (1 - self.drawerProgress) : 0;
    self.home.hidden = self.floating ? self.collapsed && !self.drawerMoving : self.collapsed;
    self.expand.hidden = !self.collapsed || self.drawerMoving;
    if (!self.topBar && !self.panelOpen) self.home.layer.cornerRadius = self.floating ? 12 : 0;
    if (!self.topBar && !self.panelOpen) self.home.frame = CGRectMake(leading - offset, CGRectGetMinY(safe) + gap,
        sidebarWidth, MAX(0, CGRectGetHeight(safe) - 2 * gap));
    self.expand.frame = self.floating ? CGRectMake(CGRectGetMinX(safe), CGRectGetMidY(safe) - 27, 44, 54) :
        CGRectMake(CGRectGetMinX(safe) + 4, CGRectGetMinY(safe) + 8, 48, 44);

    if (self.topBar && !self.panelOpen) {
        self.home.frame = CGRectMake(CGRectGetMinX(safe), CGRectGetMinY(safe), CGRectGetWidth(safe), toolbar);
        self.home.layer.cornerRadius = 0;
    }
    if (self.panelOpen) {
        const CGFloat w = MIN(1100, CGRectGetWidth(safe) - 16);
        const CGFloat h = MIN(720, CGRectGetHeight(safe) - 16);
        self.home.frame = CGRectMake(round(CGRectGetMidX(safe)-w/2), round(CGRectGetMidY(safe)-h/2), w, h);
        self.home.layer.cornerRadius = 14;
    }
    // Set the AIR drawable's logical dimensions as well as its position. The
    // game's HUD reads Stage dimensions and must live inside the right pane.
    const CGFloat reserved = self.topBar || self.floating ? 0 : self.collapsed ? MIN(56, sidebarWidth) : sidebarWidth;
    const CGRect pane = CGRectMake(CGRectGetMinX(safe) + reserved, CGRectGetMinY(safe) + toolbar,
        CGRectGetWidth(safe) - reserved, CGRectGetHeight(safe) - toolbar);
    const CGFloat aspect = CGRectGetWidth(pane) / CGRectGetHeight(pane);
    CGFloat height = MIN(1080, MAX(600, round(1920 / aspect)));
    CGFloat width = MIN(1920, MAX(1020, round(height * aspect)));
    if (self.renderWidth && !self.smoke) {
        width = self.renderWidth;
        height = width * 9 / 16;
    }
    const CGFloat density = MAX(1, window.windowScene.screen.scale);
    const CGSize logical = CGSizeMake(width / density, height / density);
    const CGFloat scale = MIN(CGRectGetWidth(pane) / logical.width, CGRectGetHeight(pane) / logical.height);
    const CGPoint midpoint = CGPointMake(CGRectGetMidX(pane), CGRectGetMidY(pane));
    const CGPoint center = [game.superview convertPoint:midpoint fromView:window];
    const CGAffineTransform transform = CGAffineTransformMakeScale(scale, scale);
    if (self.gameView != game) {
        [self restoreGameView];
        self.gameView = game;
        self.originalAutoresizing = game.autoresizingMask;
        self.originalClipping = game.clipsToBounds;
    }
    if (!CGSizeEqualToSize(game.bounds.size, logical) || !CGPointEqualToPoint(game.center, center) ||
        !CGAffineTransformEqualToTransform(game.transform, transform)) {
        game.autoresizingMask = UIViewAutoresizingNone;
        game.clipsToBounds = YES;
        game.bounds = (CGRect){game.bounds.origin, logical};
        game.center = center;
        game.transform = transform;
        [game setNeedsLayout];
        [game layoutIfNeeded];
    }
    [self.preview layoutVideo];
    if (self.dockPending && self.context) {
        self.dockPending = NO;
        FREDispatchStatusEventAsync(self.context, (const uint8_t *)"workspace", (const uint8_t *)"ready");
    }
}

- (void)restoreGameView {
    UIView *game = self.gameView;
    UIWindow *window = game.window;
    self.gameView = nil;
    if (!window || !game.superview) return;
    game.transform = CGAffineTransformIdentity;
    game.frame = [game.superview convertRect:window.bounds fromView:window];
    game.autoresizingMask = self.originalAutoresizing;
    game.clipsToBounds = self.originalClipping;
    [game setNeedsLayout];
    [game layoutIfNeeded];
}

- (void)updateHome {
    if (!self.home) return;
    if (!self.playing && !self.smoke) {
        NSArray *sessions = SavedSessions();
        NSDictionary *record = sessions.firstObject;
        NSMutableArray *roles = [NSMutableArray array];
        for (NSDictionary *item in sessions)
            [roles addObject:@{@"qq":item[@"qq"], @"zone":item[@"zone"]}];
        NSString *hint = record ? [NSString stringWithFormat:@"尾号 %@ · %@ 区",
            [record[@"qq"] substringFromIndex:[record[@"qq"] length]-4], record[@"zone"]] : @"";
        NSString *info = JSON(@[hint, self.saveNotice ?: @"", roles, [NSUserDefaults.standardUserDefaults stringForKey:AutoRole] ?: @""]);
        [self.home evaluateJavaScript:[NSString stringWithFormat:@"window.easyRecent?.(...%@)",info] completionHandler:nil];
    }
    NSString *state = JSON(@[@(self.playing), self.gameStatus ?: @"", @(self.floating), self.profileKey ?: @"", self.runID ?: @"", @(self.topBar)]);
    NSString *script = [NSString stringWithFormat:@"window.easyIOSWorkspace?.(...%@)", state];
    [self.home evaluateJavaScript:script completionHandler:nil];
}

- (void)syncDrawerGestures {
    self.openGesture.enabled = self.playing && (self.topBar || self.floating) && self.collapsed;
    self.closeGesture.enabled = self.playing && self.floating && !self.topBar && !self.panelOpen && !self.collapsed;
}

- (BOOL)gestureRecognizerShouldBegin:(UIGestureRecognizer *)gesture {
    if (!self.playing || (!self.topBar && !self.floating) || self.drawerMoving) return NO;
    if (gesture == self.openGesture)
        return self.collapsed && !Presenter().presentedViewController;
    if (gesture != self.closeGesture || self.collapsed || Presenter().presentedViewController) return NO;
    const CGPoint speed = [(UIPanGestureRecognizer *)gesture velocityInView:self.workspace];
    return speed.x < 0 && -speed.x > fabs(speed.y) * 1.35;
}

- (void)dragDrawer:(UIPanGestureRecognizer *)gesture {
    if (self.topBar) {
        if (gesture.state == UIGestureRecognizerStateEnded) [self expandSidebar];
        return;
    }
    const BOOL opening = gesture == self.openGesture;
    if (gesture.state == UIGestureRecognizerStateBegan) self.drawerMoving = YES;
    switch (gesture.state) {
        case UIGestureRecognizerStateBegan:
        case UIGestureRecognizerStateChanged: {
            const CGFloat distance = [gesture translationInView:self.workspace].x / MAX(1, self.drawerWidth);
            self.drawerProgress = MIN(1, MAX(0, (opening ? 0 : 1) + distance));
            [self layoutWorkspace];
            break;
        }
        case UIGestureRecognizerStateEnded: {
            const CGFloat speed = [gesture velocityInView:self.workspace].x;
            const BOOL completed = opening ? speed > 350 || self.drawerProgress >= .42 :
                speed < -350 || self.drawerProgress <= .58;
            [self setDrawerClosed:opening ? !completed : completed animated:YES];
            break;
        }
        case UIGestureRecognizerStateCancelled:
        case UIGestureRecognizerStateFailed:
            [self setDrawerClosed:opening animated:YES];
            break;
        default:
            break;
    }
}

- (void)setDrawerClosed:(BOOL)closed animated:(BOOL)animated {
    if (closed) [self.home endEditing:YES];
    const BOOL slide = animated && !self.topBar && self.floating && !self.smoke && !UIAccessibilityIsReduceMotionEnabled();
    self.collapsed = closed;
    self.drawerMoving = slide;
    [self syncDrawerGestures];
    void (^layout)(void) = ^{
        self.drawerProgress = closed ? 0 : 1;
        [self layoutWorkspace];
    };
    if (!slide) {
        layout();
        return;
    }
    self.home.hidden = NO;
    [UIView animateWithDuration:.23 delay:0 options:UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionCurveEaseOut
        animations:layout completion:^(BOOL finished) {
            if (!finished || self.collapsed != closed) return;
            self.drawerMoving = NO;
            [self layoutWorkspace];
        }];
}

- (void)expandSidebar {
    if (self.playing) [self setDrawerClosed:NO animated:YES];
}

- (void)collapseSidebar {
    if (self.testingSidebar) {
        self.testingSidebar = NO;
        const BOOL previousMode = self.floating;
        const BOOL previousBar = self.topBar;
        const BOOL barFits = !self.topBar || (!self.panelOpen && self.home.bounds.size.height == 52);
        self.topBar = NO;
        self.floating = NO;
        [self setDrawerClosed:NO animated:NO];
        UIView *game = self.gameView;
        UIWindow *window = self.workspace.window;
        const CGRect docked = [game convertRect:game.bounds toView:window];
        const BOOL fits = game && !CGRectIntersectsRect(docked, self.home.frame) &&
            CGRectContainsRect(CGRectInset(UIEdgeInsetsInsetRect(window.bounds, window.safeAreaInsets), -1, -1), docked) &&
            fabs(game.transform.a - game.transform.d) < .001;
        self.floating = YES;
        [self layoutWorkspace];
        const CGRect original = game.frame;
        const CGFloat openedX = CGRectGetMinX(self.home.frame);
        [self setDrawerClosed:YES animated:NO];
        const BOOL stayed = CGRectEqualToRect(game.frame, original) && self.home.hidden && !self.expand.hidden;
        self.drawerMoving = YES;
        self.drawerProgress = .45;
        [self layoutWorkspace];
        const BOOL slid = CGRectEqualToRect(game.frame, original) && !self.home.hidden &&
            CGRectGetMinX(self.home.frame) < openedX && CGRectGetMaxX(self.home.frame) > 0;
        [self.expand sendActionsForControlEvents:UIControlEventTouchUpInside];
        const BOOL opened = CGRectEqualToRect(game.frame, original) && !self.home.hidden && self.expand.hidden;
        self.topBar = previousBar;
        self.floating = previousMode;
        [self setDrawerClosed:NO animated:NO];
        if (self.context) FREDispatchStatusEventAsync(self.context, (const uint8_t *)"sidebar",
            (const uint8_t *)(barFits && fits && stayed && slid && opened ? "passed" : "invalid-layout"));
        return;
    }
    [self setDrawerClosed:YES animated:YES];
}

- (void)show {
    UIViewController *root = Presenter();
    UIWindow *window = root.viewIfLoaded.window;
    if (!window || root.presentedViewController) return;
    [self prepareHome];
    self.handedOff = NO;
    self.playing = NO;
    [self applyPower:NO];
    self.panelOpen = NO;
    self.topBar = NO;
    self.dockPending = NO;
    self.collapsed = NO;
    self.gameStatus = @"";
    self.profileKey = nil;
    self.runID = nil;
    self.home.layer.cornerRadius = 0;
    [self restoreGameView];
    self.workspace.frame = window.bounds;
    if (self.workspace.superview != window) [window addSubview:self.workspace];
    if (self.gestureWindow != window) {
        [self.gestureWindow removeGestureRecognizer:self.openGesture];
        [window addGestureRecognizer:self.openGesture];
        self.gestureWindow = window;
    }
    [self syncDrawerGestures];
    self.workspace.hidden = NO;
    self.home.hidden = NO;
    self.expand.hidden = YES;
    [self layoutWorkspace];
    [self updateHome];
    if (self.smoke) [self.home evaluateJavaScript:@"document.getElementById('launch')?.click()" completionHandler:nil];
}

- (void)dock {
    self.navigation++;
    self.ticket = nil;
    [self.portal stopLoading];
    UIViewController *presenter = self.portalPage.navigationController.presentingViewController;
    self.portalPage = nil;
    self.portal = nil;
    self.playing = YES;
    NSNumber *choice = [NSUserDefaults.standardUserDefaults objectForKey:@"easy.game-floating-sidebar"];
    self.floating = choice ? choice.boolValue : YES;
    self.topBar = self.smoke || ![NSUserDefaults.standardUserDefaults boolForKey:@"easy.use-sidebar"];
    self.collapsed = !self.topBar && self.floating;
    self.drawerProgress = self.collapsed ? 0 : 1;
    self.drawerMoving = NO;
    [self syncDrawerGestures];
    self.dockPending = YES;
    void (^reveal)(void) = ^{
        if (!self.playing) return;
        self.workspace.hidden = NO;
        [self layoutWorkspace];
        [self applyPower:NO];
        [self updateHome];
    };
    if (presenter) [presenter dismissViewControllerAnimated:NO completion:reveal];
    else reveal();
}

- (void)testSidebar {
    if (!self.smoke || !self.playing) return;
    self.testingSidebar = YES;
    [self setDrawerClosed:NO animated:NO];
    // Exercise the desktop queue and synthetic escort models before checking reentry.
    [self.home evaluateJavaScript:@"void window.checkDailySidebar().catch(e=>window.webkit.messageHandlers.easyMobile.postMessage({smokeFailure:String(e)+String(e.stack)+JSON.stringify(execution.state().activity.slice(-3))+document.getElementById('gameError').textContent}))" completionHandler:nil];
}

- (void)close {
    [NSNotificationCenter.defaultCenter removeObserver:self];
    self.playing = NO;
    [self applyPower:NO];
    self.context = NULL;
    [self.portal stopLoading];
    [self.portalPage.navigationController.presentingViewController dismissViewControllerAnimated:NO completion:nil];
    [self restoreGameView];
    [self.gestureWindow removeGestureRecognizer:self.openGesture];
    [self.workspace removeFromSuperview];
    [self.home.configuration.userContentController removeScriptMessageHandlerForName:AppChannel];
}

- (void)announce:(NSDictionary *)entry {
    if (!self.context || self.handedOff) return;
    NSMutableDictionary *game = entry.mutableCopy;
    NSData *display = [self.settings[@"easy.display"] dataUsingEncoding:NSUTF8StringEncoding];
    if (display && !self.smoke) game[@"display"] = [NSJSONSerialization JSONObjectWithData:display options:0 error:nil];
    NSString *ticket = JSON(game);
    if (!ticket || [ticket lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > 65536) return;
    self.profileKey = [NSString stringWithFormat:@"%@:%@",entry[@"qq"],entry[@"zone"]];
    self.runID = NSUUID.UUID.UUIDString;
    self.ticket = ticket;
    self.handedOff = YES;
    FREDispatchStatusEventAsync(self.context, (const uint8_t *)"entry", (const uint8_t *)"ready");
}

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (message.webView != self.home || !message.frameInfo.isMainFrame ||
        ![message.frameInfo.request.URL.standardizedURL isEqual:self.homeURL.standardizedURL] ||
        ![message.body isKindOfClass:NSDictionary.class]) return;
    NSDictionary *body = message.body;
    if (self.smoke && self.context && [body[@"smokeFailure"] isKindOfClass:NSString.class]) {
        FREDispatchStatusEventAsync(self.context, (const uint8_t *)"sidebar", (const uint8_t *)[body[@"smokeFailure"] UTF8String]);
        return;
    }
    if (self.playing && [self.runID isEqual:body[@"runID"]]) {
        if ([body[@"timed"] isKindOfClass:NSDictionary.class] && self.profileKey && !self.smoke) {
            NSMutableDictionary *roles = [[NSUserDefaults.standardUserDefaults dictionaryForKey:@"easy.timed"] mutableCopy] ?: [NSMutableDictionary dictionary];
            if ([JSON(body[@"timed"]) length] <= 1024 && [NSPropertyListSerialization propertyList:body[@"timed"] isValidForFormat:NSPropertyListBinaryFormat_v1_0]) {
                roles[self.profileKey] = body[@"timed"];
                [NSUserDefaults.standardUserDefaults setObject:roles forKey:@"easy.timed"];
            }
            return;
        }
        if ([body[@"task"] isKindOfClass:NSDictionary.class] && [@[@"Fairy",@"Gvg",@"Boss"] containsObject:body[@"task"][@"kind"] ?: @""] &&
            UIApplication.sharedApplication.applicationState != UIApplicationStateActive) return;
    }
    if (body[@"task"] && self.playing && self.context && [self.runID isEqual:body[@"runID"]]) {
        NSDictionary *task = body[@"task"];
        if (![task isKindOfClass:NSDictionary.class]) return;
        NSString *raw = JSON(task);
        if (raw && [raw lengthOfBytesUsingEncoding:NSUTF8StringEncoding] <= 32768)
            FREDispatchStatusEventAsync(self.context, (const uint8_t *)"taskBridge", (const uint8_t *)raw.UTF8String);
        return;
    }
    if (!self.playing && !self.handedOff && (body[@"importSettings"] || body[@"undoImport"])) {
        NSUserDefaults *defaults = NSUserDefaults.standardUserDefaults;
        NSDictionary *next = body[@"importSettings"] ?: [defaults dictionaryForKey:@"easy.previousSnapshot"];
        BOOL valid = [next isKindOfClass:NSDictionary.class];
        if (valid && body[@"importSettings"]) {
            valid = next.count == sizeof(AppKeys) / sizeof(*AppKeys);
            for (NSUInteger i = 0; valid && i < sizeof(AppKeys) / sizeof(*AppKeys); i++) {
                id value = next[AppKeys[i]];
                valid = [value isKindOfClass:NSString.class] && [value lengthOfBytesUsingEncoding:NSUTF8StringEncoding] <= 2097152;
            }
        }
        if (valid) {
            [defaults setObject:self.settings forKey:@"easy.previousSnapshot"];
            self.settings = next.mutableCopy;
            [defaults setObject:self.settings forKey:@"easy.snapshot"];
        }
        NSString *reply = [NSString stringWithFormat:@"window.easyImported(%@)", valid ? JSON(next) : @"null"];
        [self.home evaluateJavaScript:reply completionHandler:nil];
        return;
    }
    if ([body[@"ready"] isEqual:@YES]) {
        [self updateHome];
        if (!self.smoke && !self.playing && !self.startupChecked) {
            self.startupChecked = YES;
            [self.home evaluateJavaScript:@"window.easyAutoStart?.()" completionHandler:nil];
        }
        if (self.smoke && !self.playing)
            [self.home evaluateJavaScript:@"document.getElementById('launch')?.click()" completionHandler:nil];
        return;
    }
    if (self.playing && [self.runID isEqual:body[@"runID"]]) {
        if ([body[@"startPiP"] isEqual:@YES]) { [self applyPower:YES]; return; }
        if ([body[@"panel"] isKindOfClass:NSNumber.class]) {
            self.panelOpen = [body[@"panel"] boolValue];
            [self syncDrawerGestures];
            [self layoutWorkspace];
            return;
        }
        if ([body[@"toggleBar"] isEqual:@YES] && !self.panelOpen) {
            self.topBar = !self.topBar;
            [NSUserDefaults.standardUserDefaults setBool:!self.topBar forKey:@"easy.use-sidebar"];
            [self setDrawerClosed:NO animated:NO];
            [self updateHome];
            return;
        }
        if ([body[@"reloadGame"] isEqual:@YES] && self.context && !self.smoke) {
            self.runID = NSUUID.UUID.UUIDString;
            self.gameStatus = @"正在重新进入区服";
            [self updateHome];
            FREDispatchStatusEventAsync(self.context, (const uint8_t *)"reloadGame", (const uint8_t *)"ready");
            return;
        }
    }
    if ([body[@"collapseSidebar"] isEqual:@YES] && self.playing) {
        [self collapseSidebar];
        return;
    }
    if ([body[@"toggleFloating"] isEqual:@YES] && self.playing && [self.runID isEqual:body[@"runID"]]) {
        self.floating = !self.floating;
        [NSUserDefaults.standardUserDefaults setBool:self.floating forKey:@"easy.game-floating-sidebar"];
        [self setDrawerClosed:NO animated:NO];
        [self updateHome];
        return;
    }
    if ([body[@"exitGame"] isEqual:@YES] && self.playing && [self.runID isEqual:body[@"runID"]]) {
        if (self.context) FREDispatchStatusEventAsync(self.context, (const uint8_t *)"gameExit", (const uint8_t *)"confirmed");
        return;
    }
    if ([body[@"autoRole"] isKindOfClass:NSString.class] && !self.playing && !self.portal && !self.smoke) {
        NSString *role = body[@"autoRole"];
        if (!role.length) [NSUserDefaults.standardUserDefaults removeObjectForKey:AutoRole];
        else if (Match(role, @"^[0-9]{5,12}:[0-9]{1,8}$"))
            [NSUserDefaults.standardUserDefaults setObject:role forKey:AutoRole];
        return;
    }
    if ([body[@"forgetSession"] isEqual:@YES] && !self.playing && !self.portal && !self.smoke) {
        NSString *qq = body[@"qq"];
        if (qq && !Match(qq, @"^[0-9]{5,12}$")) return;
        if (!ForgetSession(qq)) { self.saveNotice = @"钥匙串清除失败，请解锁后重试"; [self updateHome]; return; }
        NSString *automatic = [NSUserDefaults.standardUserDefaults stringForKey:AutoRole];
        if (!qq || [automatic hasPrefix:[qq stringByAppendingString:@":"]])
            [NSUserDefaults.standardUserDefaults removeObjectForKey:AutoRole];
        self.saveNotice = qq ? @"已清除此 QQ 的登录" : @"已清除所有登录";
        if (qq) { [self updateHome]; return; }
        WKWebsiteDataStore *store = WKWebsiteDataStore.defaultDataStore;
        [store removeDataOfTypes:WKWebsiteDataStore.allWebsiteDataTypes modifiedSince:NSDate.distantPast completionHandler:^{
            [self updateHome];
        }];
        return;
    }
    if ([body[@"openSelection"] isEqual:@YES] && !self.playing) {
        if (self.smoke) {
            [self announce:@{@"qq":@"12345678", @"zone":@"31", @"fixture":@YES}];
        } else {
            if (self.portal) return;
            self.remember = [body[@"remember"] isEqual:@YES];
            self.saveNotice = nil;
            id target = body[@"target"];
            [self openPortal:[target isKindOfClass:NSDictionary.class] ? target : @{}];
        }
        return;
    }
    NSString *key = body[@"key"];
    NSString *value = body[@"value"];
    if (![value isKindOfClass:NSString.class] || [value lengthOfBytesUsingEncoding:NSUTF8StringEncoding] > 2097152) return;
    for (NSUInteger i = 0; i < sizeof(AppKeys) / sizeof(*AppKeys); i++) {
        if ([AppKeys[i] isEqual:key]) {
            self.settings[key] = value;
            if ([key isEqual:@"easy.display"] && self.playing) [self applyPower:NO];
            [NSUserDefaults.standardUserDefaults setObject:self.settings forKey:@"easy.snapshot"];
        }
    }
}

- (void)openPortal:(NSDictionary *)target {
    UIViewController *presenter = Presenter();
    if (!presenter || presenter.presentedViewController) return;
    self.expectedQQ = Match(target[@"qq"], @"^[0-9]{5,12}$") ? target[@"qq"] : nil;
    self.expectedZone = Match(target[@"zone"], @"^[0-9]{1,8}$") ? target[@"zone"] : nil;
    NSDictionary *saved = nil;
    if (self.remember) {
        for (NSDictionary *record in SavedSessions()) {
            if ([target[@"recent"] isEqual:@YES] ||
                (self.expectedZone && [self.expectedQQ isEqual:record[@"qq"]])) {
                saved = record;
                break;
            }
        }
    }
    self.resuming = saved != nil;
    if (saved) {
        self.expectedQQ = saved[@"qq"];
        self.expectedZone = self.expectedZone ?: saved[@"zone"];
    }
    self.handedOff = NO;
    self.ticket = nil;
    self.navigation++;
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    self.desktopPortal = UIDevice.currentDevice.userInterfaceIdiom == UIUserInterfaceIdiomPad;
    config.defaultWebpagePreferences.preferredContentMode = self.desktopPortal ? WKContentModeDesktop : WKContentModeMobile;
    // Isolate the resumed account from other QQ sessions.
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    NSURL *selectorURL = [NSBundle.mainBundle URLForResource:@"selector" withExtension:@"js" subdirectory:@"session"];
    NSString *selector = [NSString stringWithContentsOfURL:selectorURL encoding:NSUTF8StringEncoding error:NULL];
    if (selector.length) [config.userContentController addUserScript:[[WKUserScript alloc] initWithSource:selector
        injectionTime:WKUserScriptInjectionTimeAtDocumentEnd forMainFrameOnly:YES]];
    self.portal = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    self.portal.navigationDelegate = self;
    self.portal.UIDelegate = self;
    UIViewController *page = [UIViewController new];
    page.title = @"腾讯登录与选区";
    page.view = self.portal;
    page.navigationItem.leftBarButtonItem = [[UIBarButtonItem alloc] initWithTitle:@"返回续火"
        style:UIBarButtonItemStylePlain target:self action:@selector(closePortal)];
    self.reloadItem = [[UIBarButtonItem alloc] initWithTitle:@"重载"
        style:UIBarButtonItemStylePlain target:self action:@selector(reloadPortal)];
    self.loginMode = [[UIBarButtonItem alloc] initWithTitle:self.desktopPortal ? @"手机 QQ" : @"网页版登录"
        style:UIBarButtonItemStylePlain target:self action:@selector(toggleLoginMode)];
    page.navigationItem.rightBarButtonItems = @[self.reloadItem,self.loginMode];
    self.portalPage = page;
    UINavigationController *nav = [[UINavigationController alloc] initWithRootViewController:page];
    nav.modalPresentationStyle = UIModalPresentationFullScreen;
    self.workspace.hidden = YES;
    [presenter presentViewController:nav animated:YES completion:nil];
    if (!self.resuming) { [self reloadPortal]; return; }
    page.title = @"正在验证上次登录 · 失效可点选区";
    self.reloadItem.title = @"选区";
    WKWebView *portal = self.portal;
    NSUInteger generation = self.navigation;
    dispatch_group_t group = dispatch_group_create();
    for (NSDictionary *row in saved[@"cookies"]) {
        NSTimeInterval expiry = [row[@"expiry"] doubleValue];
        if (expiry > 0 && expiry <= NSDate.date.timeIntervalSince1970) continue;
        NSMutableDictionary *props = [@{NSHTTPCookieName:row[@"name"], NSHTTPCookieValue:row[@"value"],
            NSHTTPCookieDomain:@"game.huoying.qq.com", NSHTTPCookiePath:@"/main.html",
            NSHTTPCookieSecure:@"TRUE"} mutableCopy];
        if (expiry > 0) props[NSHTTPCookieExpires] = [NSDate dateWithTimeIntervalSince1970:expiry];
        if ([row[@"httpOnly"] boolValue]) props[@"HttpOnly"] = @"TRUE";
        NSHTTPCookie *cookie = [NSHTTPCookie cookieWithProperties:props];
        if (!cookie) continue;
        dispatch_group_enter(group);
        [portal.configuration.websiteDataStore.httpCookieStore setCookie:cookie completionHandler:^{ dispatch_group_leave(group); }];
    }
    dispatch_group_notify(group, dispatch_get_main_queue(), ^{
        if (portal != self.portal || generation != self.navigation || !self.resuming) return;
        NSString *url = [NSString stringWithFormat:@"https://game.huoying.qq.com/main.html?sFrom=website&zone_id=%@&sServerID=%@",self.expectedZone,self.expectedZone];
        if (Match(saved[@"connect"], @"^[01]$")) url = [url stringByAppendingFormat:@"&iUseQQConnect=%@",saved[@"connect"]];
        [portal loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:url]
            cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:25]];
    });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 25*NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        if (portal == self.portal && self.resuming && !self.handedOff) [self reloadPortal];
    });
}

- (void)toggleLoginMode {
    if (!self.portal || self.handedOff) return;
    self.desktopPortal = !self.desktopPortal;
    self.loginMode.title = self.desktopPortal ? @"手机 QQ" : @"网页版登录";
    self.navigation++;
    WKWebView *old = self.portal;
    old.navigationDelegate = nil;
    old.UIDelegate = nil;
    [old stopLoading];
    WKWebViewConfiguration *config = old.configuration;
    config.defaultWebpagePreferences.preferredContentMode = self.desktopPortal ? WKContentModeDesktop : WKContentModeMobile;
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    self.portal = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    self.portal.navigationDelegate = self;
    self.portal.UIDelegate = self;
    self.portalPage.view = self.portal;
    self.portalPage.title = self.desktopPortal ? @"腾讯网页登录与选区" : @"腾讯登录与选区";
    self.resuming = NO;
    self.reloadItem.title = @"重载";
    [self reloadPortal];
}

- (void)reloadPortal {
    self.navigation++;
    if (self.resuming) {
        self.resuming = NO;
        self.portalPage.title = @"请重新登录并选择原角色";
        // Discard the scoped cookies before showing a new login in the same sheet.
        WKWebView *old = self.portal;
        [old stopLoading];
        WKWebViewConfiguration *config = old.configuration;
        config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
        self.portal = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
        self.portal.navigationDelegate = self;
        self.portal.UIDelegate = self;
        self.portalPage.view = self.portal;
        self.reloadItem.title = @"重载";
    }
    [self.portal loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:SelectorURL]
        cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:30]];
}

- (void)closePortal {
    self.navigation++;
    self.ticket = nil;
    [self.portal stopLoading];
    [self.portalPage.navigationController.presentingViewController dismissViewControllerAnimated:YES completion:^{
        self.workspace.hidden = NO;
    }];
    self.portalPage = nil;
    self.portal = nil;
}

- (void)notice:(NSString *)text from:(UIViewController *)page {
    if (!page.viewIfLoaded.window || page.presentedViewController) return;
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:nil message:text
        preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"知道了" style:UIAlertActionStyleDefault handler:nil]];
    [page presentViewController:alert animated:YES completion:nil];
}

- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action
        decisionHandler:(void (^)(WKNavigationActionPolicy))reply {
    if (web == self.portal && !self.resuming && !self.handedOff && IsOfficialPortal(web.URL) && IsQQLoginAction(action)) {
        NSURL *url = action.request.URL;
        reply(WKNavigationActionPolicyCancel);
        UIViewController *page = self.portalPage;
        if (!page.viewIfLoaded.window || page.presentedViewController) return;
        NSUInteger generation = self.navigation;
        UIAlertController *prompt = [UIAlertController alertControllerWithTitle:@"打开手机 QQ 授权？"
            message:@"完成授权后返回续火继续选区。若无法返回，可切换到网页版登录。"
            preferredStyle:UIAlertControllerStyleAlert];
        [prompt addAction:[UIAlertAction actionWithTitle:@"取消" style:UIAlertActionStyleCancel handler:nil]];
        [prompt addAction:[UIAlertAction actionWithTitle:@"打开 QQ" style:UIAlertActionStyleDefault handler:^(UIAlertAction *a) {
            if (web != self.portal || generation != self.navigation) return;
            [UIApplication.sharedApplication openURL:url options:@{} completionHandler:^(BOOL opened) {
                if (web != self.portal || generation != self.navigation) return;
                page.title = opened ? @"授权完成后请返回选区" : @"无法打开 QQ，请切换网页版登录";
            }];
        }]];
        [page presentViewController:prompt animated:YES completion:nil];
        return;
    }
    BOOL allowed = web == self.portal ? IsOfficialPortal(action.request.URL) :
        action.targetFrame.isMainFrame && [action.request.URL.standardizedURL isEqual:self.homeURL.standardizedURL];
    if (web == self.portal && action.targetFrame.isMainFrame) self.navigation++;
    reply(allowed ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}

- (WKWebView *)webView:(WKWebView *)web createWebViewWithConfiguration:(WKWebViewConfiguration *)config
        forNavigationAction:(WKNavigationAction *)action windowFeatures:(WKWindowFeatures *)features {
    if (web == self.portal && !action.targetFrame && IsOfficialPortal(action.request.URL)) [web loadRequest:action.request];
    return nil;
}

- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)nav withError:(NSError *)error {
    if (web == self.portal && self.resuming && error.code != NSURLErrorCancelled) {
        [self reloadPortal];
        return;
    }
    if (web == self.portal && error.code != NSURLErrorCancelled)
        [self notice:@"无法打开腾讯选区，请检查网络后重载。" from:self.portalPage];
}

- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)nav {
    if (web == self.portal && IsGameEntry(web.URL))
        [self captureFrom:web generation:self.navigation retries:12];
}

- (void)captureFrom:(WKWebView *)web generation:(NSUInteger)generation retries:(NSUInteger)retries {
    if (web != self.portal || generation != self.navigation || self.handedOff || !IsGameEntry(web.URL)) return;
    [web evaluateJavaScript:self.captureScript completionHandler:^(id result, NSError *error) {
        if (web != self.portal || generation != self.navigation || self.handedOff || !IsGameEntry(web.URL)) return;
        NSDictionary *entry = [result isKindOfClass:NSDictionary.class] ? result : nil;
        if (!entry[@"asset"]) {
            if (self.resuming && (!retries || [entry[@"problem"] isEqual:@"login"])) { [self reloadPortal]; return; }
            if (retries > 0) {
                dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_main_queue(), ^{
                    [self captureFrom:web generation:generation retries:retries - 1];
                });
            } else {
                NSString *message = @"暂未读到腾讯的游戏资源地址。请重载并重新选区。";
                if ([entry[@"problem"] isEqual:@"zone"]) message = @"腾讯页面返回的区服参数无效或不一致，请重新选区。";
                if ([entry[@"problem"] isEqual:@"login"]) message = @"暂未识别已授权的 QQ，请重载后重新登录。";
                [self notice:message from:self.portalPage];
            }
            return;
        }
        if ((self.expectedQQ && ![self.expectedQQ isEqual:entry[@"qq"]]) ||
            (self.expectedZone && ![self.expectedZone isEqual:entry[@"zone"]])) {
            if (self.resuming) { [self reloadPortal]; return; }
            [self notice:@"当前登录的 QQ 或区服和所选档案不一致，请切换账号或重新选区。" from:self.portalPage];
            return;
        }
        [web.configuration.websiteDataStore.httpCookieStore getAllCookies:^(NSArray<NSHTTPCookie *> *cookies) {
            if (web != self.portal || generation != self.navigation || self.handedOff || !IsGameEntry(web.URL)) return;
            NSSet *names = [NSSet setWithArray:@[@"access_token", @"openid", @"uin", @"p_uin", @"skey",
                @"p_skey", @"pt2gguin", @"pf", @"pfkey", @"appid", @"openkey"]];
            NSMutableDictionary *credentials = [NSMutableDictionary dictionary];
            NSMutableDictionary *selected = [NSMutableDictionary dictionary];
            for (NSHTTPCookie *cookie in cookies) {
                NSString *domain = [cookie.domain.lowercaseString stringByTrimmingCharactersInSet:[NSCharacterSet characterSetWithCharactersInString:@"."]];
                if (![names containsObject:cookie.name] ||
                    ![@[@"qq.com", @"huoying.qq.com", @"game.huoying.qq.com"] containsObject:domain] ||
                    ![web.URL.path hasPrefix:cookie.path] ||
                    (cookie.expiresDate && [cookie.expiresDate timeIntervalSinceNow] <= 0)) continue;
                if (!credentials[cookie.name] || [domain isEqualToString:@"game.huoying.qq.com"]) {
                    credentials[cookie.name] = cookie.value;
                    selected[cookie.name] = cookie;
                }
            }
            if (!credentials[@"access_token"] || !credentials[@"openid"]) {
                if (self.resuming) { [self reloadPortal]; return; }
                [self notice:@"腾讯登录会话尚未就绪，请重新登录再选区。" from:self.portalPage];
                return;
            }
            NSMutableDictionary *ticket = [entry mutableCopy];
            ticket[@"cookies"] = credentials;
            if (self.remember) {
                NSTimeInterval until = 0;
                NSMutableArray *rows = [NSMutableArray array];
                for (NSHTTPCookie *cookie in selected.allValues) {
                    NSTimeInterval expiry = cookie.expiresDate ? cookie.expiresDate.timeIntervalSince1970 : 0;
                    if (expiry > 0 && [@[@"access_token",@"openid"] containsObject:cookie.name])
                        until = until > 0 ? MIN(until,expiry) : expiry;
                    [rows addObject:@{@"name":cookie.name,@"value":cookie.value,@"expiry":@(expiry),@"httpOnly":@(cookie.HTTPOnly)}];
                }
                if (!WriteSession(@{@"qq":entry[@"qq"], @"zone":entry[@"zone"], @"until":@(until),
                    @"used":@(NSDate.date.timeIntervalSince1970), @"cookies":rows,
                    @"connect":entry[@"page"][@"iUseQQConnect"] ?: @""})) {
                    self.saveNotice = @"本次登录未能存入钥匙串";
                    self.gameStatus = self.saveNotice;
                }
            }
            self.resuming = NO;
            [self announce:ticket];
        }];
    }];
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web {
    if (web == self.portal) [self reloadPortal];
}

- (void)webView:(WKWebView *)web runJavaScriptAlertPanelWithMessage:(NSString *)text
        initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(void))reply {
    if (web != self.portal || !frame.isMainFrame || !IsOfficialPortal(frame.request.URL) ||
        !self.portalPage.viewIfLoaded.window || self.portalPage.presentedViewController) { reply(); return; }
    if (text.length > 250) text = [text substringToIndex:250];
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:@"腾讯选区" message:text preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"知道了" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) { reply(); }]];
    [self.portalPage presentViewController:alert animated:YES completion:nil];
}

- (void)webView:(WKWebView *)web runJavaScriptConfirmPanelWithMessage:(NSString *)text
        initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))reply {
    UIViewController *page = web == self.home ? Presenter() : web == self.portal && IsOfficialPortal(frame.request.URL) ? self.portalPage : nil;
    if (!frame.isMainFrame || !page.viewIfLoaded.window || page.presentedViewController) { reply(NO); return; }
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:nil message:text preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"取消" style:UIAlertActionStyleCancel handler:^(UIAlertAction *action) { reply(NO); }]];
    [alert addAction:[UIAlertAction actionWithTitle:@"确认" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) { reply(YES); }]];
    [page presentViewController:alert animated:YES completion:nil];
}

- (void)webView:(WKWebView *)web runJavaScriptTextInputPanelWithPrompt:(NSString *)prompt defaultText:(NSString *)text
        initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSString *))reply {
    UIViewController *page = Presenter();
    if (web != self.home || !frame.isMainFrame || !page || page.presentedViewController) { reply(nil); return; }
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:prompt message:nil preferredStyle:UIAlertControllerStyleAlert];
    [alert addTextFieldWithConfigurationHandler:^(UITextField *field) { field.text = text; }];
    __weak UIAlertController *weakAlert = alert;
    [alert addAction:[UIAlertAction actionWithTitle:@"取消" style:UIAlertActionStyleCancel handler:^(UIAlertAction *action) { reply(nil); }]];
    [alert addAction:[UIAlertAction actionWithTitle:@"保存" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) {
        reply(weakAlert.textFields.firstObject.text);
    }]];
    [page presentViewController:alert animated:YES completion:nil];
}
@end

static EasyIOSBridge *Get(FREContext context) {
    void *data = NULL;
    FREGetContextNativeData(context, &data);
    return (__bridge EasyIOSBridge *)data;
}
static void OnMain(dispatch_block_t block) {
    if (NSThread.isMainThread) block(); else dispatch_sync(dispatch_get_main_queue(), block);
}
static FREObject Show(FREContext context, void *data, uint32_t argc, FREObject argv[]) {
    OnMain(^{ [Get(context) show]; });
    return NULL;
}
static FREObject Dock(FREContext context, void *data, uint32_t argc, FREObject argv[]) {
    OnMain(^{ [Get(context) dock]; });
    return NULL;
}
static FREObject Update(FREContext context, void *data, uint32_t argc, FREObject argv[]) {
    uint32_t length = 0;
    const uint8_t *value = NULL;
    if (argc != 1 || FREGetObjectAsUTF8(argv[0], &length, &value) != FRE_OK) return NULL;
    NSString *message = [NSString stringWithUTF8String:(const char *)value];
    OnMain(^{ EasyIOSBridge *bridge = Get(context); bridge.gameStatus = message; [bridge updateHome]; });
    return NULL;
}
static FREObject PreviewFrame(FREContext context, void *data, uint32_t argc, FREObject argv[]) {
    FREBitmapData2 image;
    CVPixelBufferRef buffer = NULL;
    if (argc == 1 && FREAcquireBitmapData2(argv[0],&image) == FRE_OK) {
        if (image.width == 480 && image.height == 270 &&
            CVPixelBufferCreate(NULL,image.width,image.height,kCVPixelFormatType_32BGRA,
                (__bridge CFDictionaryRef)@{(__bridge id)kCVPixelBufferIOSurfacePropertiesKey:@{}},&buffer) == kCVReturnSuccess) {
            if (CVPixelBufferLockBaseAddress(buffer,0) == kCVReturnSuccess) {
                uint8_t *dst = CVPixelBufferGetBaseAddress(buffer);
                size_t stride = CVPixelBufferGetBytesPerRow(buffer);
                for (uint32_t y=0; y<image.height; ++y) {
                    uint32_t row = image.isInvertedY ? image.height-1-y : y;
                    memcpy(dst+y*stride,image.bits32+row*image.lineStride32,image.width*4);
                }
                BOOL valid = EasyPreviewHasPixels(dst,stride);
                CVPixelBufferUnlockBaseAddress(buffer,0);
                if (!valid) { CVPixelBufferRelease(buffer); buffer = NULL; }
            } else { CVPixelBufferRelease(buffer); buffer = NULL; }
        }
        FREReleaseBitmapData(argv[0]);
    }
    OnMain(^{ [Get(context).preview submit:buffer]; });
    if (buffer) CVPixelBufferRelease(buffer);
    return NULL;
}
static FREObject Digest(FREContext context, void *data, uint32_t argc, FREObject argv[]) {
    FREByteArray bytes;
    if (argc != 1 || FREAcquireByteArray(argv[0], &bytes) != FRE_OK) return NULL;
    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(bytes.bytes, bytes.length, digest);
    FREReleaseByteArray(argv[0]);
    static const char hex[] = "0123456789abcdef";
    uint8_t encoded[65] = {0};
    for (unsigned i = 0; i < sizeof(digest); ++i) {
        encoded[2*i] = hex[digest[i] >> 4];
        encoded[2*i+1] = hex[digest[i] & 15];
    }
    FREObject result = NULL;
    FRENewObjectFromUTF8(64, encoded, &result);
    return result;
}
static FREObject TaskReply(FREContext context, void *data, uint32_t argc, FREObject argv[]) {
    uint32_t length = 0;
    const uint8_t *value = NULL;
    if (argc != 1 || FREGetObjectAsUTF8(argv[0], &length, &value) != FRE_OK) return NULL;
    NSData *bytes = [NSData dataWithBytes:value length:length];
    id reply = [NSJSONSerialization JSONObjectWithData:bytes options:0 error:nil];
    if (![reply isKindOfClass:NSDictionary.class]) return NULL;
    OnMain(^{
        EasyIOSBridge *bridge = Get(context);
        NSString *script = [NSString stringWithFormat:@"window.easyTaskReply(%@)", JSON(reply)];
        [bridge.home evaluateJavaScript:script completionHandler:nil];
    });
    return NULL;
}
static FREObject PreviewPanel(FREContext context, void *data, uint32_t argc, FREObject argv[]) {
    OnMain(^{
        EasyIOSBridge *bridge = Get(context);
        if (bridge.smoke) [bridge.home evaluateJavaScript:@"document.getElementById('gameDaily').click()" completionHandler:nil];
    });
    return NULL;
}
static FREObject TestSidebar(FREContext context, void *data, uint32_t argc, FREObject argv[]) {
    OnMain(^{ [Get(context) testSidebar]; });
    return NULL;
}
static FREObject Take(FREContext context, void *data, uint32_t argc, FREObject argv[]) {
    __block NSString *entry;
    OnMain(^{ EasyIOSBridge *bridge = Get(context); entry = bridge.ticket; bridge.ticket = nil; });
    if (!entry) return NULL;
    const char *bytes = entry.UTF8String;
    FREObject result = NULL;
    FRENewObjectFromUTF8((uint32_t)strlen(bytes), (const uint8_t *)bytes, &result);
    return result;
}
static void ContextInit(void *data, const uint8_t *type, FREContext context, uint32_t *count, const FRENamedFunction **functions) {
    static const FRENamedFunction callbacks[] = {
        {(const uint8_t *)"show", NULL, Show}, {(const uint8_t *)"dock", NULL, Dock}, {(const uint8_t *)"take", NULL, Take},
        {(const uint8_t *)"previewPanel", NULL, PreviewPanel},
        {(const uint8_t *)"previewFrame", NULL, PreviewFrame},
        {(const uint8_t *)"sha256", NULL, Digest},
        {(const uint8_t *)"taskBridgeState", NULL, TaskReply},
        {(const uint8_t *)"status", NULL, Update}, {(const uint8_t *)"testSidebar", NULL, TestSidebar},
    };
    OnMain(^{
        EasyIOSBridge *bridge = [EasyIOSBridge new];
        bridge.context = context;
        FRESetContextNativeData(context, (__bridge_retained void *)bridge);
    });
    *count = sizeof(callbacks) / sizeof(*callbacks);
    *functions = callbacks;
}
static void ContextFinalize(FREContext context) {
    void *data = NULL;
    FREGetContextNativeData(context, &data);
    if (!data) return;
    EasyIOSBridge *bridge = CFBridgingRelease(data);
    dispatch_async(dispatch_get_main_queue(), ^{ [bridge close]; });
}
void EasyIOSInitialize(void **data, FREContextInitializer *init, FREContextFinalizer *finalize) {
    *data = NULL;
    *init = ContextInit;
    *finalize = ContextFinalize;
}
void EasyIOSFinalize(void *data) {}
