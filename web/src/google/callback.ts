// Script of /oauth/callback (Google's redirect_uri). Bundled file, no inline JS (CSP script-src 'self').
// Google's pages set COOP, so window.opener is gone here: relay the result over BroadcastChannel instead.
// The tab that started sign-in checks `state`, `aud` and scope; this page only forwards strings.
import { OAUTH_CHANNEL } from './GoogleAuth';

// Implicit flow returns the token and errors in the fragment; accept the query too in case of an error redirect.
const params = new URLSearchParams(location.hash.slice(1) || location.search.slice(1));
history.replaceState(null, '', location.pathname); // drop the token from the address bar and history
if (params.has('state')) {
  const channel = new BroadcastChannel(OAUTH_CHANNEL);
  channel.postMessage(Object.fromEntries(params));
  channel.close();
}
// May be refused after Google's COOP switched browsing context groups (live test); the page text covers that.
window.close();
