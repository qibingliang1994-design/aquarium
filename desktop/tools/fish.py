"""3.4：面穿透、边交、端点、完全包含分别判定，所有帧零容忍。"""
import json
import subprocess
from driver import TOOLS


def check():
    code = "import {controls} from './capsule.js';console.log(JSON.stringify(controls()))"
    return json.loads(subprocess.check_output(['node','--input-type=module','-e',code],cwd=TOOLS))


def run(r):
    return r.ev("async()=> (await import('/tools/capsule.js')).inspect(__dt)")
