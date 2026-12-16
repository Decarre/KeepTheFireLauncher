package easy.runtime {
    import flash.net.URLRequest;

    public final class Resources {
        internal static const ENTRY:RegExp = /^https:\/\/res\.huoying\.qq\.com\/NarutoBeta[0-9.]+Build[0-9]+\/entry\.swf$/;
        private static const CDN:String = "https://res.huoying.qq.com";
        private static const APP_INDEX:RegExp = /^app:\/\/(?:\/)?(?:[0-9]+\/)?resource\.cfg$|^app:\/(?:[0-9]+\/)?resource\.cfg$/;
        internal static var directory:String;

        // Only URLLoader and sendToURL can use these destinations. Never load code from them.
        internal static function networkRequest(input:URLRequest):URLRequest {
            if (!input || !input.url) throw new ArgumentError("Missing network request");
            const url:String = input.url;
            if (/[\x00-\x20\x7f\\]/.test(url) && /^https?:\/\/(report\.huoying|ied-tqosweb)\./i.test(url))
                throw new SecurityError("Invalid report URL");
            if (!/^https?:\/\/report\.huoying\.qq\.com\/fcgi-bin\/[a-z0-9_-]+(?:\.[a-z0-9_-]+)*(?:\?[^#]*)?$/i.test(url) &&
                !/^https?:\/\/ied-tqosweb\.qq\.com:8001\/?(?:\?[^#]*)?$/i.test(url))
                return request(input);
            // Keep the game's method, headers, query and body. Do not add credentials or follow redirects.
            input.url = url.replace(/^http:\/\//i, "https://");
            input.manageCookies = false;
            input.authenticate = false;
            input.followRedirects = false;
            return input;
        }

        internal static function request(input:URLRequest):URLRequest {
            if (!input || !input.url) throw new ArgumentError("Missing official resource");
            var url:String = input.url;
            if (directory && (APP_INDEX.test(url) || url == "resource.cfg")) url = directory + "resource.cfg";
            else if (url.indexOf("//") == 0) url = "https:" + url;
            else if (/^(?:app:\/\/?|\/?)(NarutoBeta[0-9.]+Build[0-9]+\/)/.test(url))
                url = CDN + "/" + url.replace(/^(?:app:\/\/?|\/)/, "");
            else if (directory && url.indexOf(":") < 0 && url.charAt(0) != "/") url = directory + url;
            url = url.replace(/^http:\/\//, "https://");
            if (!/^https:\/\/(res|game|zone)\.huoying\.qq\.com\/|^https:\/\/huoying\.qq\.com\//.test(url))
                throw new SecurityError("Resource origin is not an OL origin");
            input.url = url;
            return input;
        }
    }
}
