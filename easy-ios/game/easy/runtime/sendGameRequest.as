package easy.runtime {
    import flash.net.URLRequest;
    import flash.net.sendToURL;

    public function sendGameRequest(request:URLRequest):void {
        sendToURL(Resources.networkRequest(request));
    }
}
