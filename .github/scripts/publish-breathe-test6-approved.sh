#!/usr/bin/env bash
set -Eeuo pipefail
repo='tedchalosse/Brise'
tag='breathe-test'
release_id=480677986
run_id=51473961297
artifact_id=17721003704
source='f12417a0d5a99984b821615a66ba146f429d607f'
zipsha='7132050225dabae4a3f93d5b4370301601db4fb19a1388f8c16f11cdf8a905af'
exesha='4a572d9f74da879f3ef1a5f4c98225ecadf7e73c17f3fe60d97fc918b46b8b29'
exe512='CnclarwGsW+G4k5SftXmgt6lw1PNxp6yyDlftzt6OqcfAR6c/ZSEyDJqBg5GCbPGu+cifTB1LAdVKbFhTR0Mxg=='
exe_size=82225182
old_sha='160307fd7293859e8ff04ace5bb3bb93d520f77790cd429058cc1c38c6e09bf6'
old_id=875863905
exe='Breathe-Setup-1.2.0-test.6.exe'
old_exe='Breathe-Setup-1.2.0-test.5.exe'
backup='test-1.2.0-test.5.yml'
staged='test-1.2.0-test.6.pending.yml'
work=$(mktemp -d)
cd "$work"
[ "$GITHUB_REPOSITORY" = "$repo" ] && [ "$GITHUB_REF" = 'refs/heads/publish/breathe-test-6-approved' ] || exit 1
export repo tag source zipsha exesha exe512 exe_size old_sha exe old_exe
getrelease(){ gh api "repos/$repo/releases/tags/$tag"; }
getassets(){ getrelease | jq -c '.assets'; }
asset(){ getassets | jq -c --arg n "$1" '[.[]|select(.name==$n)] | if length==1 then .[0] else null end'; }
branch_heads(){ for b in main test; do gh api "repos/$repo/branches/$b" --jq .commit.sha; done; }
stable_state(){ gh api "repos/$repo/releases?per_page=100" --paginate | jq -s -S '[.[][]|select(.prerelease==false)|{id,tag_name,target_commitish,draft,assets:[.assets[]|{id,name,digest,size}]}]'; }
branch_heads > heads.before
stable_state > stable.before
getrelease > release.before
jq -e --argjson id "$release_id" '.id==$id and .tag_name=="breathe-test" and .target_commitish=="9d9d0cde27525bc5c2819554153e1c631f879ade" and .prerelease==true and .draft==false' release.before >/dev/null
python3 - <<'PY'
import json
j=json.load(open('release.before'))
expected={
'Breathe-Setup-1.2.0-test.3.exe':(875786615,'sha256:eca4b1825ede09f264c5671a5138f5ad545417322ee744e8b44d4a65ae375737',82215122),
'Breathe-Setup-1.2.0-test.4.exe':(875811120,'sha256:31bb462316f271a7cd72a0c5e84120826730aad125a8339bace86acd4cdf90b7',82214944),
'Breathe-Setup-1.2.0-test.5.exe':(875863689,'sha256:9912d01eab5c1c3f1793b59dbd8eb8f44c06fdc73bda1300fdba0559869a32ac',82215122),
'test.yml':(875863905,'sha256:160307fd7293859e8ff04ace5bb3bb93d520f77790cd429058cc1c38c6e09bf6',375)
}
actual={x['name']:(x['id'],x['digest'],x['size']) for x in j['assets']}
assert actual==expected, 'Release state is not the approved pre-publication state; no mutation'
PY
gh api "repos/$repo/actions/runs/$run_id" > run.json
jq -e --arg source "$source" --argjson run "$run_id" '.id==$run and .head_sha==$source and .conclusion=="success" and .status=="completed" and .head_branch=="preview/breathe-test-6"' run.json >/dev/null
gh api "repos/$repo/actions/runs/$run_id/artifacts?per_page=100" > artifacts.json
jq -e --argjson aid "$artifact_id" --arg hash "sha256:$zipsha" '[.artifacts[]|select(.id==$aid and .name=="Breathe-Test.6-preview" and .expired==false and .digest==$hash)]|length==1' artifacts.json >/dev/null
curl -fLsS --retry 2 -H "Authorization: Bearer $GH_TOKEN" -H 'Accept: application/vnd.github+json' "https://api.github.com/repos/$repo/actions/artifacts/$artifact_id/zip" -o approved.zip
printf '%s  %s\n' "$zipsha" approved.zip | sha256sum -c -
mkdir exact
python3 - <<'PY'
import zipfile,os,hashlib,base64,json,re,pathlib
env=os.environ
expected={env['exe'],'test.yml','preview-manifest.json'}
with zipfile.ZipFile('approved.zip') as z:
    assert set(z.namelist())==expected and len(z.namelist())==3, 'Unexpected artifact contents'
    for name in expected:
        p=pathlib.Path('exact')/name
        p.write_bytes(z.read(name))
exe=pathlib.Path('exact')/env['exe']; data=exe.read_bytes()
sha256=hashlib.sha256(data).hexdigest(); sha512=base64.b64encode(hashlib.sha512(data).digest()).decode()
assert len(data)==int(env['exe_size']) and sha256==env['exesha'] and sha512==env['exe512']
man=json.loads(pathlib.Path('exact/preview-manifest.json').read_text(encoding='utf-8-sig'))
assert man['commit']==env['source'] and man['version']=='1.2.0-test.6' and man['name']==env['exe']
assert man['size']==len(data) and man['sha256']==sha256 and man['sha512']==sha512
y=pathlib.Path('exact/test.yml').read_text(encoding='utf-8-sig')
assert re.search(r'^version:\s*1\.2\.0-test\.6\s*$',y,re.M)
assert re.findall(r'^\s*-\s+url:\s*(\S+)\s*$',y,re.M)==[env['exe']]
assert re.findall(r'^path:\s*(\S+)\s*$',y,re.M)==[env['exe']]
assert re.findall(r'^\s*sha512:\s*(\S+)\s*$',y,re.M)==[sha512,sha512]
assert re.findall(r'^\s*size:\s*(\d+)\s*$',y,re.M)==[str(len(data))]
print('Approved source, ZIP, NSIS binary, SHA512/size and channel manifest verified; no rebuild.')
PY
mkdir old
gh release download "$tag" --repo "$repo" --pattern 'test.yml' --dir old
gh release download "$tag" --repo "$repo" --pattern "$old_exe" --dir old
printf '%s  %s\n' "$old_sha" old/test.yml | sha256sum -c -
python3 - <<'PY'
import os,re,pathlib,base64,hashlib
e=os.environ; exe=pathlib.Path('old')/e['old_exe']; data=exe.read_bytes()
assert len(data)==82215122 and hashlib.sha256(data).hexdigest()=='9912d01eab5c1c3f1793b59dbd8eb8f44c06fdc73bda1300fdba0559869a32ac'
h=base64.b64encode(hashlib.sha512(data).digest()).decode()
y=pathlib.Path('old/test.yml').read_text(encoding='utf-8-sig')
assert re.search(r'^version:\s*1\.2\.0-test\.5\s*$',y,re.M)
assert re.findall(r'^\s*-\s+url:\s*(\S+)\s*$',y,re.M)==[e['old_exe']]
assert re.findall(r'^path:\s*(\S+)\s*$',y,re.M)==[e['old_exe']]
assert re.findall(r'^\s*sha512:\s*(\S+)\s*$',y,re.M)==[h,h]
assert re.findall(r'^\s*size:\s*(\d+)\s*$',y,re.M)==[str(len(data))]
print('Existing Test.5 updater manifest and installer downloaded and verified.')
PY
# Preserve the old manifest by renaming its existing asset ID, never delete prior installers.
# GitHub does not provide an atomic asset-name swap. Stage and verify first, then perform
# two adjacent renames; if any failure occurs, restore the previous feed by its exact ID.
new_id=''
switch_started=0
success=0
rollback(){
  rc=$?
  trap - EXIT
  if [ "$success" -ne 1 ] && [ "$switch_started" -eq 1 ]; then
    echo 'Publisher failed after staging; restoring previous test.yml by exact asset ID.'
    current=$(asset test.yml || echo null)
    cid=$(jq -r '.id // empty' <<<"$current")
    if [ -n "$new_id" ] && [ "$cid" = "$new_id" ]; then
      gh api -X PATCH "repos/$repo/releases/assets/$new_id" -f name="$staged" >/dev/null || echo 'WARNING rename staged back failed'
    fi
    if [ "$(asset test.yml | jq -r '.id // empty')" = "" ]; then
      gh api -X PATCH "repos/$repo/releases/assets/$old_id" -f name='test.yml' >/dev/null || echo 'WARNING rollback failed; inspect release immediately'
    fi
    echo "Rollback feed asset: $(asset test.yml | jq -c '{id,name,digest}')"
  fi
  exit "$rc"
}
trap rollback EXIT
# Recheck release state immediately before first change.
getrelease > release.recheck
cmp <(jq -S '.assets|map({id,name,digest,size})' release.before) <(jq -S '.assets|map({id,name,digest,size})' release.recheck)
gh release upload "$tag" "exact/$exe" --repo "$repo"
d=$(asset "$exe")
jq -e --arg h "sha256:$exesha" --argjson n "$exe_size" '.digest==$h and .size==$n and .state=="uploaded"' <<<"$d" >/dev/null
installer_id=$(jq -r .id <<<"$d")
mkdir remote
gh release download "$tag" --repo "$repo" --pattern "$exe" --dir remote
python3 - <<'PY'
import os,pathlib,hashlib,base64
e=os.environ;b=(pathlib.Path('remote')/e['exe']).read_bytes()
assert len(b)==int(e['exe_size']) and hashlib.sha256(b).hexdigest()==e['exesha'] and base64.b64encode(hashlib.sha512(b).digest()).decode()==e['exe512']
PY
# Stage exact bytes; verify by downloading again before switching any manifest.
cp exact/test.yml "$staged"
man_sha=$(sha256sum exact/test.yml | cut -d' ' -f1)
gh release upload "$tag" "$staged" --repo "$repo"
d=$(asset "$staged")
jq -e --arg h "sha256:$man_sha" --argjson n "$(stat -c%s exact/test.yml)" '.digest==$h and .size==$n and .state=="uploaded"' <<<"$d" >/dev/null
new_id=$(jq -r .id <<<"$d")
gh release download "$tag" --repo "$repo" --pattern "$staged" --dir remote
cmp exact/test.yml "remote/$staged"
[ "$(asset test.yml | jq -r .id)" = "$old_id" ]
[ "$(asset "$backup")" = null ]
[ "$(asset "$exe" | jq -r .id)" = "$installer_id" ]
# First rename preserves old manifest bytes and its exact asset ID; second name switch.
switch_started=1
gh api -X PATCH "repos/$repo/releases/assets/$old_id" -f name="$backup" >/dev/null
gh api -X PATCH "repos/$repo/releases/assets/$new_id" -f name='test.yml' >/dev/null
getrelease > release.after
jq -e --argjson id "$release_id" '.id==$id and .tag_name=="breathe-test" and .target_commitish=="9d9d0cde27525bc5c2819554153e1c631f879ade" and .prerelease==true and .draft==false' release.after >/dev/null
[ "$(asset test.yml | jq -r .id)" = "$new_id" ]
[ "$(asset test.yml | jq -r .digest)" = "sha256:$man_sha" ]
[ "$(asset "$backup" | jq -r .id)" = "$old_id" ]
[ "$(asset "$backup" | jq -r .digest)" = "sha256:$old_sha" ]
mkdir post
gh release download "$tag" --repo "$repo" --pattern 'test.yml' --dir post
gh release download "$tag" --repo "$repo" --pattern "$backup" --dir post
cmp exact/test.yml post/test.yml
cmp old/test.yml "post/$backup"
python3 - <<'PY'
import json
b={a['name']:a for a in json.load(open('release.before'))['assets']}
a={a['name']:a for a in json.load(open('release.after'))['assets']}
for name,row in b.items():
    if name=='test.yml': continue
    for field in ('id','size','digest'):
        assert a[name][field]==row[field]
assert len(a)==6, 'Unexpected release asset modifications'
print('Prior Test.3, .4, .5 installer IDs, size and digest unchanged.')
PY
branch_heads > heads.after
stable_state > stable.after
cmp heads.before heads.after
cmp stable.before stable.after
success=1
echo 'PUBLISHED_APPROVED_TEST6'
jq -c '.assets[]|{id,name,size,digest,browser_download_url}' release.after
echo "TEST6_EXE_SHA256=$exesha"
echo "TEST6_EXE_SHA512=$exe512"
echo "TEST6_MANIFEST_SHA256=$man_sha"
