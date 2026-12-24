'use strict';
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const tool = process.env.FFDEC_HOME || path.join(root, '.cache/hide-players-review/ffdec');
const jar = path.join(tool, 'ffdec.jar');
if (!fs.existsSync(jar)) throw new Error('Set FFDEC_HOME to a JPEXS FFDec directory. Needed only when changing AS3 sources.');
const output = path.join(root, '.cache/visibility-compiler'); fs.mkdirSync(output, { recursive: true });
const env = { ...process.env, APPDATA: path.join(output, 'roaming'), LOCALAPPDATA: path.join(output, 'local') };
fs.mkdirSync(env.APPDATA, { recursive: true }); fs.mkdirSync(env.LOCALAPPDATA, { recursive: true });
const command = name => process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', name + (process.platform === 'win32' ? '.exe' : '')) : name;
const run = (name, args) => execFileSync(command(name), args, { cwd: root, env, stdio: 'inherit', windowsHide: true });
run('javac', ['-cp', jar, '-d', output, 'scripts/CompileVisibility.java']);
const args = ['-Djava.awt.headless=true', '-Duser.home=' + output, '-cp', output + path.delimiter + jar, 'CompileVisibility'];
run('java', [...args, 'src/flash/EasyPlayerVisibility.as', 'src/flash/visibility.abc']);
run('java', [...args, 'src/flash/EasyBattleReplay.as', 'src/flash/battle-replay.abc']);

run('java', [...args, 'tests/fixtures/visibility/ApplicationData.as', 'tests/fixtures/visibility/game-fixture.abc', ...['SetOtherPlayersBodyVisibleCommand', 'LayoutManager', 'StateBarView', 'UserInfoView', 'VisibilityEye', 'BagUtils', 'GiftCommandEvent', 'WelfareHallPanel', 'GiftPopupEvent', 'BoxManager', 'NewOnlineGiftCommand','FrameDocument'].map(name => 'tests/fixtures/visibility/' + name + '.as')]);
