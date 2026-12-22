// The empty-variable guard (electron/wipeguard.ts): a delete whose target is an unchecked variable is refused,
// because an empty one turns `rm -rf "$DIR"/*` into `rm -rf /*`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../electron/wipeguard';

// [tool, command, should refuse]
const cases: Array<[string, string, boolean]> = [
  ['Bash', '(cd "$X") && rm -rf *', false],
  ['Bash', '(cd "$X"; rm -rf *)', true],
  ['Bash', 'cd "$X" && (rm -rf *)', true],
  ['Bash', '(cd "$X"); (rm -rf *)', false],
  ['Bash', '((cd "$X") ; rm -rf *)', false],
  ['Bash', '(cd "$X" && (rm -rf *))', true],
  ['Bash', 'rm -rf "$DIR"/*', true],
  ['Bash', 'rm -rf $DIR/', true],
  ['Bash', 'rm -rf ${BUILD_DIR}/dist', true],
  ['Bash', 'rm -rf ~/$SUB', true],
  ['Bash', 'rm -rf "$HOME/$SUB"', true],
  ['Bash', 'rm -rf /tmp/$X', true],
  ['Bash', 'rm -fr "$1"/*', true],
  ['Bash', 'rm -r -f "$(git rev-parse --show-toplevel)"/*', true],
  ['Bash', 'rm -rf "$X"*', true],
  ['Bash', 'cd $BUILD && rm -rf *', true],
  ['Bash', 'cd "$BUILD"; rm -rf ./*', true],
  ['Bash', 'sudo rm -rf "$PREFIX"/lib', true],
  ['PowerShell', 'Remove-Item -Recurse -Force "$dir\\*"', true],
  ['PowerShell', 'Remove-Item "$env:OUT_DIR/*" -Recurse', true],
  ['PowerShell', 'rm -r -fo "$target\\"', true],
  ['PowerShell', 'Remove-Item -Path "$HOME\\$sub" -Recurse', true],
  // must pass
  ['Bash', 'rm -rf "${DIR:?}"/*', false],
  ['Bash', 'rm -rf "${DIR:-build}"/*', false],
  ['Bash', 'DIR=build; rm -rf "$DIR"/*', false],
  ['Bash', '[ -n "$DIR" ] && rm -rf "$DIR"/*', false],
  ['Bash', 'rm -rf "$DIR"', false],
  ['Bash', 'rm -rf $TMPDIR_X', false],
  ['Bash', 'rm -rf "$HOME"/.cache/foo', false],
  ['Bash', 'rm "$DIR"/*.log', false],
  ['Bash', 'rm -rf node_modules dist', false],
  ['Bash', 'rm -rf "$DIR/a/b"', false],
  ['Bash', 'echo "$DIR"/*; ls $X/', false],
  ['Bash', 'cd "$PROJECT" && npm test', false],
  ['Bash', 'cd "${BUILD:?}" && rm -rf *', false],
  ['Bash', "rm -rf '$DIR'/*", false],
  ['PowerShell', 'if (-not $dir) { throw "no dir" }; Remove-Item -Recurse "$dir\\*"', false],
  ['PowerShell', '$dir = "out"; Remove-Item -Recurse -Force "$dir\\*"', false],
  ['PowerShell', 'Remove-Item -Recurse "$PWD\\dist"', false],
  ['PowerShell', 'Remove-Item "$dir\\*"', false],
  ['PowerShell', 'Get-ChildItem $x | Remove-Item -Recurse -Force', false],
  ['PowerShell', 'Remove-Item -Recurse -Force "$env:TEMP\\krypt-test"', false],
];

for (const [tool, cmd, refuse] of cases) {
  test(`${refuse ? 'refuses' : 'lets through'} ${tool}: ${cmd}`, () => {
    assert.equal(!!check(tool, cmd), refuse, String(check(tool, cmd)));
  });
}
