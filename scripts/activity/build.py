"""Rebuild the PC activity bridge with the same Flex 4.6 lib as scripts/gvg."""
import base64
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent
lib = Path(sys.argv[1]).resolve()
output = ROOT.parents[1] / 'src/main/boss-adapter.json'
source = (ROOT / 'EasyBoss.as').read_text(encoding='utf8')
with tempfile.TemporaryDirectory() as work:
    Path(work, 'EasyBoss.as').write_bytes(source.encode())
    subprocess.run(['java', '-jar', lib / 'asc.jar', '-AS3',
                    '-import', lib / 'aot/lib/builtin.abc',
                    '-import', lib / 'aot/lib/avmglue.abc',
                    'EasyBoss.as'], cwd=work, check=True)
    abc = Path(work, 'EasyBoss.abc').read_bytes()
if abc[:4] != bytes.fromhex('10002e00') or b'easyBossActivity' not in abc:
    raise ValueError('Unexpected activity bridge')
output.write_bytes((json.dumps({'source': hashlib.sha256(source.encode()).hexdigest(),
                                'abc': base64.b64encode(abc).decode()}, indent=2)+'\n').encode())

if '--fixture' in sys.argv:
    root = ROOT.parents[1]
    sdk = lib.parent
    out = root / '.cache/timed-probe/buttons.swf'
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as work:
        # Flex requires a package directory named data, reserved for runtime files in Git.
        fixture = Path(work) / 'fixture'
        shutil.copytree(root / 'tests/fixtures/activity', fixture)
        types = fixture / 'com/tencent/morefun/naruto/plugin/battle/data'
        types.mkdir(parents=True, exist_ok=True)
        for name in ('BattleData.as', 'BattleTypeGroup.as'):
            shutil.copyfile(root / 'tests/fixtures/activity-types' / name, types / name)
        config = Path(work) / 'minimal.xml'
        config.write_text('<flex-config/>', encoding='ascii')
        subprocess.run(['java', f'-Dapplication.home={sdk}', f'-Dflexlib={sdk}/frameworks',
                        '-jar', lib / 'mxmlc.jar', f'-load-config={config}',
                        f'-external-library-path={sdk}/frameworks/libs/air/airglobal.swc',
                        '-theme=', '-target-player=11.1', '-swf-version=14', '-compress=false',
                        f'-source-path={fixture}', f'-output={out}',
                        str(fixture / 'Buttons.as')], cwd=root, check=True)
