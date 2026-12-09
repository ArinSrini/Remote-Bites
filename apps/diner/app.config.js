/**
 * app.json is the config. This only lets a build swap the iOS bundle id from
 * the environment, e.g. for a free Apple ID (Personal Team), which ties an id
 * to that account until its 7-day profile lapses:
 *
 *   RB_IOS_BUNDLE_ID=app.remotebites.diner.yourname npx expo run:ios --device
 *
 * The Live Activity extension and App Group ids follow from it.
 */
module.exports = ({ config }) => {
  const id = process.env.RB_IOS_BUNDLE_ID;
  if (id) config.ios = { ...config.ios, bundleIdentifier: id };
  return config;
};
