'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const jar = path.resolve(process.argv[2] || path.join(root, '../.cache/hide-players-review/ffdec/ffdec.jar'));
const cache = path.join(root, '.cache/damo-hint');
const output = path.join(cache, 'output');
const packageRoot = 'com.tencent.morefun.naruto.plugin.operatingActivity.activitys';
const variants = ['daMoTiaoZhan', 'yuanDanJi'];
const classes = variants.map(variant => packageRoot + '.' + variant + '.pageView.daMo.DaMoGame');
const compiler = path.join(root, '.cache/visibility-compiler');

function ffdec(args) {
  execFileSync('java', ['-Djava.awt.headless=true', '-Duser.home=' + compiler, '-jar', jar, ...args],
    { cwd: root, stdio: 'inherit', windowsHide: true, env: {
      ...process.env, APPDATA: path.join(compiler, 'roaming'), LOCALAPPDATA: path.join(compiler, 'local')
    } });
}

function addHint(source) {
  if (source.includes('launcherStartHint')) return source;
  const marker = '      private function initUI() : void';
  if (!source.includes(marker) || !source.includes('this.initUI();') || !source.includes('this.hyolAutoHit()')) {
    throw new Error('Unexpected automatic Damō game implementation');
  }
  const hint = `      private var launcherStartHint:TextField;

      private function syncLauncherStartHint() : void
      {
         var button:DisplayObject = this.view["btn_start"] as DisplayObject;
         if(!this.launcherStartHint)
         {
            this.launcherStartHint = new TextField();
            this.launcherStartHint.defaultTextFormat = new TextFormat("_sans",13,0xFFF0C4,true);
            this.launcherStartHint.autoSize = TextFieldAutoSize.CENTER;
            this.launcherStartHint.background = true;
            this.launcherStartHint.backgroundColor = 0x49220D;
            this.launcherStartHint.mouseEnabled = false;
            this.launcherStartHint.selectable = false;
            this.launcherStartHint.text = "点击开始游戏即可自动完成";
            this.view.addChild(this.launcherStartHint);
         }
         var bounds:Rectangle = button.getBounds(this.view);
         this.launcherStartHint.x = bounds.x + (bounds.width - this.launcherStartHint.width) / 2;
         this.launcherStartHint.y = bounds.bottom + 8;
         this.launcherStartHint.visible = button.visible;
      }

`;
  return source
    .replace('   import flash.display.MovieClip;', '   import flash.display.DisplayObject;\n   import flash.display.MovieClip;\n   import flash.geom.Rectangle;\n   import flash.text.TextField;\n   import flash.text.TextFieldAutoSize;\n   import flash.text.TextFormat;')
    .replace('this.initUI();', 'this.initUI();\n         this.syncLauncherStartHint();')
    .replace(marker, hint + marker)
    .replace(/^(\s*)(?:this\.)?view\["btn_start"\]\.visible = (?:true|false);$/gm,
      (line, indent) => line + '\n' + indent + 'syncLauncherStartHint();')
    .replace('         this.view = null;', '         if(this.launcherStartHint)\n         {\n            this.view.removeChild(this.launcherStartHint);\n            this.launcherStartHint = null;\n         }\n         this.view = null;');
}

fs.mkdirSync(output, { recursive: true });
for (const name of process.argv.slice(3)) {
  if (!/^(?:damo|jigsaw-damo-activity|mission-cards-damo)(?:-11\.(?:38|39|40))?$/.test(name)) throw new Error('Invalid patch name: ' + name);
  const sourceMovie = path.join(root, 'src/flash', name + '.swf');
  const exported = path.join(cache, name);
  ffdec(['-selectclass', classes.join(','), '-export', 'script', exported, sourceMovie]);
  const scriptDirectory = path.join(exported, 'scripts');
  for (const game of classes) {
    const sourcePath = path.join(scriptDirectory, ...game.split('.')) + '.as';
    fs.writeFileSync(sourcePath, addHint(fs.readFileSync(sourcePath, 'utf8').replace(/\r\n/g, '\n')));
  }
  ffdec(['-importScript', sourceMovie, path.join(output, name + '.swf'), scriptDirectory]);
}
