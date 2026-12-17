'use strict';
const https = require('https');

const versionUrl = 'https://api.github.com/repos/Decarre/KeepTheFireLauncher/releases/latest';
const maxBytes = 128 * 1024;
function releaseVersion(body) {
  try {
    const release = JSON.parse(body);
    if (release.draft || release.prerelease || typeof release.tag_name !== 'string') return '';
    return release.tag_name;
  } catch { return ''; }
}

function parseVersion(value) {
  const match = /^v?(\d{1,8})\.(\d{1,8})\.(\d{1,8})$/i.exec(value.trim());
  return match ? match.slice(1).map(Number) : null;
}

function newerVersion(remote, current) {
  const latest = parseVersion(remote), installed = parseVersion(current);
  if (!latest || !installed) return null;
  const difference = latest.findIndex((part, index) => part !== installed[index]);
  return difference >= 0 && latest[difference] > installed[difference] ? latest.join('.') : null;
}

function checkForUpdate(current, url = versionUrl) {
  return new Promise(resolve => {
    const request = https.get(url, { headers: { 'Cache-Control': 'no-cache', 'User-Agent': 'KeepTheFireLauncher', Accept: 'application/vnd.github+json' } }, response => {
      if (response.statusCode !== 200) {
        resolve(null);
        request.destroy();
        return;
      }
      let bytes = 0;
      const chunks = [];
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes <= maxBytes) chunks.push(chunk);
        else {
          resolve(null);
          request.destroy();
        }
      });
      response.on('end', () => resolve(newerVersion(releaseVersion(Buffer.concat(chunks).toString('utf8')), current)));
      response.on('error', () => resolve(null));
    });
    const deadline = setTimeout(() => {
      resolve(null);
      request.destroy();
    }, 5000);
    deadline.unref();
    request.on('close', () => clearTimeout(deadline));
    request.on('error', () => resolve(null));
  });
}

module.exports = { checkForUpdate, newerVersion, releaseVersion };
