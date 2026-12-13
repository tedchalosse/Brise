'use strict';
const TEST_FEED = 'https://github.com/tedchalosse/Brise/releases/download/breathe-test';
function configure(updater, version) {
  const test = /^\d+\.\d+\.\d+-test\.\d+$/.test(version);
  updater.allowPrerelease = test;
  if (test) {
    updater.setFeedURL({provider:'generic', url:TEST_FEED, channel:'test'});
    updater.channel = 'test';
  }
  // Setting channel may enable downgrades in electron-updater.
  updater.allowDowngrade = false;
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = false;
  return test ? 'test' : 'public';
}
module.exports = {configure, TEST_FEED};
