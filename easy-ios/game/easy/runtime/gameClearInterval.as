package easy.runtime {
    public function gameClearInterval(id:uint):void { SessionTimers.cancel(id); }
}
