package easy.runtime {
    public function gameSetTimeout(fn:Function,delay:Number,...args):uint { return SessionTimers.schedule(fn,delay,args,false); }
}
