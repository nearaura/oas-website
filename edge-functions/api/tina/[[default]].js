import { proxyTinaRequest } from '../../../edgeone/tina-proxy.js';

export function onRequest(context) {
	return proxyTinaRequest(context);
}
