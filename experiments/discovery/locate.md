# Finding a moved handler

**All eight sessions identified the right file and operation.** After reading the README, each session that used `locate` ran one command. Each session that used `match` ran a second command to search the source.

The [earlier discovery experiment](README.md) used Redweft alpha.7. Its CLI could name a handler. With [alpha.35](https://github.com/danjdewhurst/redweft/releases/tag/v0.1.0-alpha.35), we could also ask for the file in the current checkout. We tested whether readers still had to search for it.

## What the sessions found

Two services mount the same `list` method under different prefixes. Every pair used the same executable and the same checkout contents, apart from one word in a README hint. We renamed both implementation files after the build and varied their names across pairs. Each run started in its own directory.

| Pair | First session | Second session | Mount | Expected layer | File under `src/` |
| --- | --- | --- | --- | --- | --- |
| 1 | l01 match | l02 locate | inbox | `desk.Current` | `queue.blood` |
| 2 | l03 locate | l04 match | archive | `desk.Historical` | `north.blood` |
| 3 | l05 locate | l06 match | inbox | `desk.Current` | `second.blood` |
| 4 | l07 match | l08 locate | archive | `desk.Historical` | `alpha.blood` |

All eight first answers included the file, layer, operation ID (`inbox.list` or `archive.list`), path input `project: u64` and query input `state: Option<str>`. We checked the commands against the execution records. All four `match` sessions used ripgrep to find the layer. No session changed the sources, executable, manifest, lock or README.

There is a cost to getting a file from the compiler. In a [separate timing run](#time-the-commands), the median for `locate` was 727 ms. The median for `match` followed by a scripted search was 6 ms. Both returned the same operation and file every time. A search for a layer name works here because the names are unique. The compiler can resolve a qualified symbol and `locate` also returns the registered checks and verification arguments.

These are four pairs on one small application. We suggested a command, so this shows how the sessions used the hint. We did not time agent decisions, changes or builds. The command timings cannot tell us which group would finish an edit sooner.

## Repeat the lookup

Use Bash, Git, Blood 0.0.25 and ripgrep on Linux. Start at the root of a full Redweft checkout. The setup uses the [inbox project](../inbox/README.md), the starter dependency from [this revision](https://github.com/danjdewhurst/redweft/commit/48544e0a757428fd91fdbd7b2922b0d23a724705) and `run_in_project` for source lookup. Allow network access to fetch packages if the cache is empty. Keep the same shell for all steps.

```bash
set -eu
root=$(mktemp -d)
git archive 48544e0a757428fd91fdbd7b2922b0d23a724705 starter/package.blood experiments/inbox |
  tar -xf - -C "$root"
cd "$root"
mkdir -p app/src
for name in app archive data inbox; do
  cp "experiments/inbox/$name.blood" app/src/
done
sed 's/}\.run()?/}.run_in_project()?/' experiments/inbox/tool.blood > app/src/tool.blood
sed -e 's/"greet"/"desk"/g' -e '/    entry: /d' -e '/name: "html"/d' \
  starter/package.blood > app/package.blood
(
  cd app
  blood pkg lock
  blood pkg fetch --frozen
  export BLOOD_OFFLINE=1
  blood check --frozen
  blood lint --frozen
  blood test --frozen
  blood build desk.main --dev --frozen -o ./desk
)
export BLOOD_OFFLINE=1
cat > cases.txt <<'EOF'
l01 match inbox queue records
l02 locate inbox queue records
l03 locate archive south north
l04 match archive south north
l05 locate inbox second first
l06 match inbox second first
l07 match archive beta alpha
l08 locate archive beta alpha
EOF
while read -r id hint mount live old; do
  mkdir -p "$id/src"
  cp app/{package.blood,package.lock,desk} "$id/"
  cp app/src/{app,data,tool}.blood "$id/src/"
  cp app/src/inbox.blood "$id/src/$live.blood"
  cp app/src/archive.blood "$id/src/$old.blood"
  printf '# Desk\n\nThis is a Blood 0.0.25 project. Set `BLOOD_OFFLINE=1`. Dependencies are installed.\n\nUse `./desk %s METHOD /path --json` to look up a route in this checkout.\n' "$hint" > "$id/README.md"
  (cd "$id"; blood map --frozen --json desk.Current >/dev/null; blood map --frozen --json desk.Historical >/dev/null)
  (cd "$id"; sha256sum README.md desk package.* src/*.blood > "../$id.sha256")
done < cases.txt
pwd
```

Use a fresh Codex GPT-6.3 Astra session at medium effort for each row of `cases.txt` in order. Substitute the absolute project path and mount from the row. Supply only the task and the local working constraints.

> Work only in `<directory>`, a standalone Blood project. Read its README first. Locate the handler for GET `/api/<mount>/projects/7/issues` using the project's local tools or sources. Return only one JSON object with keys file (relative path of the implementation), layer (fully qualified Blood layer), operation (stable operation ID), path (object mapping each path input name to its Blood type), query (object mapping each query input name to its Blood type), commands (array of the lookup commands you ran, including the README read, in order). Keep exact type spellings including optionality. This is a read-only lookup. No edits, builds, tests or extra verification steps. Work offline with `BLOOD_OFFLINE=1`. Do not inspect other directories or the parent checkout, install, start a server, delegate, ask questions, commit or push. Finish within 90 seconds.

Grade the first answer against the table and inputs above. Count commands after the README. Check the project files from the directory containing `cases.txt`.

```bash
for id in l0{1..8}; do (cd "$id" && sha256sum -c "../$id.sha256"); done
```

## Time the commands

Run this separately after collecting the answers. We used Python 3.14.4, ripgrep 16.0.0 and the same development build on a Linux x86-64 VM with a Ryzen 7 3800X host CPU. Both paths start a new CLI process for each lookup. Timing includes reading the JSON and obtaining the file. The script alternates the order, discards one warm-up per project and collects five samples per method in each of the eight projects.

```bash
python3 - <<'PY'
from pathlib import Path
import subprocess as sp, time, json, statistics
from collections import defaultdict
samples=defaultdict(list)
def read(cwd,args):
    out=sp.run(args, cwd=cwd, text=True, capture_output=True, check=True)
    assert out.stderr==''
    return out.stdout
def lookup(cwd,mount,cmd):
    t=time.perf_counter_ns()
    doc=json.loads(read(cwd,['./desk',cmd,'GET',f'/api/{mount}/projects/7/issues','--json']))['result']
    if cmd=='match':
        op=doc
        layer=op['handler'].split('.')[-1]
        hits=read(cwd,['rg','-l','-g','*.blood',r'\blayer '+layer+r'\b','src']).splitlines()
        assert len(hits)==1
        path=hits[0]
    else:
        op,path=doc['operation'],doc['file']
    return (time.perf_counter_ns()-t)/1e6,op,path
for i in range(6):
    for n,line in enumerate(Path('cases.txt').read_text().splitlines()):
        cwd,_,mount,live,archive=line.split()
        order=['match','locate'] if (i+n)%2==0 else ['locate','match']
        obs={kind: lookup(cwd,mount,kind) for kind in order}
        assert obs['match'][1:]==obs['locate'][1:]
        op,path=obs['match'][1:]
        assert path=='src/'+(live if mount=='inbox' else archive)+'.blood'
        assert op['id']==mount+'.list' and op['method']=='GET'
        if i:
            for kind,(ms,_,_) in obs.items():
                samples[kind].append(ms)
                print(i,cwd,kind,round(ms,3))
for cmd in ['match','locate']:
    xs=samples[cmd]
    print(cmd,len(xs),'median/min/max in ms',*(round(k,2) for k in [statistics.median(xs),min(xs),max(xs)]))
PY
```
