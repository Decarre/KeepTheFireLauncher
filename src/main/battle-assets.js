'use strict';
const { isMadaraEffectResource } = require('./madara-effect-swf');
const { isPeinEffectResource } = require('./pein-effect-swf');

const origin = 'https://res.huoying.qq.com/';
const assetPattern =
  /^assets\/battle\/(?:role\/(?:left|right)\/\d{5,12}|effect\/[\w.-]{1,150}|share\/(?:battleRoleCommondRes|bitmapShare|vectorgraphShare|fightOverText))\.swf$/;
const patterns = ['role/left', 'role/right', 'effect', 'share'].map(
  (dir) => origin + 'NarutoBeta*/assets/battle/' + dir + '/*.swf'
);
function parseAsset(url) {
  if (typeof url !== 'string' || !url.startsWith(origin) || url.length > 300) return null;
  const parts = url.slice(origin.length).match(/^(NarutoBeta[\w.]{1,48})\/(.+)$/);
  if (!parts || !assetPattern.test(parts[2]) || isMadaraEffectResource(url) || isPeinEffectResource(url))
    return null;
  return { url, key: parts[2], build: parts[1] };
}
function resolveAsset(file) {
  if (!file || !assetPattern.test(file.path)) return null;
  const url = String(file.url || '')
    .replace(/^http:\/\//, 'https://')
    .replace(/^\/?(NarutoBeta[\w.]+\/)/, origin + '$1');
  const asset = parseAsset(url);
  return asset && asset.key === file.path ? asset : null;
}

// Release and asset build may differ. Never reuse a URL from a previous release.
function resolveCurrent(file, release, seen, stored) {
  const explicit = resolveAsset(file);
  if (explicit || (file.url && file.url !== file.path)) return explicit;
  for (const item of [seen, stored]) {
    if (!release || item?.release !== release) continue;
    const parsed = parseAsset(item.url);
    if (parsed?.key === file.path) return parsed;
  }
  return null;
}

module.exports = { parseAsset, resolveCurrent, assetPattern, patterns };
