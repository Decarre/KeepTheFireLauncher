package easy.runtime {
    public function gameSetInterval(fn:Function,delay:Number,...args):uint { return SessionTimers.schedule(fn,delay,args,true); }
}
