'use strict';
// Scan only staged additions. Never echo matched content, personal paths or credentials.
const { execFileSync } = require('child_process');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const names = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean);
const local =
  /(^|\/)(?:data|\.cache|\.dev-session|dist|logs?|\.env(?:\..*)?|settings\.json|accounts\.json|cookies|ninja-pins\.json\.tmp)(\/|$)|\.(?:log|pfx|pem|key|zip|exe|sqlite|db)$/i;
const sensitive =
  /(?:[a-z]:[\\/]+Users[\\/]|\/Users\/|\/home\/)[^\\/\s]+|github_pat_[\w]{20,}|gh[pousr]_[\w]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:skey|access_token|sessionid|api_key|password|uin)\s*[:=]\s*["']?[\w.-]{8,}|[\w.+-]+@(?!users\.noreply\.github\.com)[\w.-]+\.[a-z]{2,}/i;
let flagged = names.filter((name) => local.test(name)).length;
for (const line of git('diff', '--cached', '--no-ext-diff', '--no-textconv', '-U0').split('\n')) {
  if (line.startsWith('+') && !line.startsWith('+++ ') && sensitive.test(line)) flagged++;
}
for (const name of names.filter((n) => n.endsWith('.abc'))) {
  if (sensitive.test(git('show', ':' + name))) flagged++;
}
if (flagged) throw Error('Review ' + flagged + ' possible private entries before committing.');
console.log('Staged privacy check passed for ' + names.length + ' files.');
