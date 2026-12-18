// Lets release builds talk to an http:// server (e.g. the back office PC on the
// shop Wi-Fi, http://192.168.x.x:5050). Android blocks plain HTTP in release
// builds by default, and the app would then look permanently offline.
// Remove this plugin from app.json once the API is only reached over https://.
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withCleartextTraffic(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (app) app.$['android:usesCleartextTraffic'] = 'true';
    return cfg;
  });
};
