const REQUEST_HEADERS = [
	'accept',
	'authorization',
	'content-type',
	'x-branch',
	'x-oas-edit-revision',
	'x-request-id',
];

const PREVIEW_REQUEST_HEADERS = ['sec-fetch-site', 'x-tina-preview', 'x-tina-prime'];

const HOP_BY_HOP_HEADERS = [
	'connection',
	'keep-alive',
	'proxy-authenticate',
	'proxy-authorization',
	'proxy-connection',
	'te',
	'trailer',
	'transfer-encoding',
	'upgrade',
];

function errorResponse(status, message) {
	return new Response(JSON.stringify({ error: message }), {
		status,
		headers: {
			'cache-control': 'no-store',
			'content-type': 'application/json; charset=utf-8',
		},
	});
}

function backendUrl(requestUrl, backendOrigin) {
	let origin;
	try {
		origin = new URL(backendOrigin);
	} catch {
		throw new Error('BACKEND_ORIGIN must be an HTTPS origin');
	}

	if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
		throw new Error('BACKEND_ORIGIN must be an HTTPS origin without a path or credentials');
	}

	origin.pathname = requestUrl.pathname;
	origin.search = requestUrl.search;
	origin.searchParams.delete('eo_token');
	origin.searchParams.delete('eo_time');
	return origin;
}

export async function proxyTinaRequest(context) {
	const { request, env } = context;
	const url = new URL(request.url);
	if (!url.pathname.startsWith('/api/tina/') && !url.pathname.startsWith('/tina-island/')) {
		return errorResponse(404, 'Not found');
	}

	let target;
	try {
		if (!env?.BACKEND_ORIGIN) throw new Error('BACKEND_ORIGIN is not configured');
		target = backendUrl(url, env.BACKEND_ORIGIN);
	} catch (error) {
		return errorResponse(500, error instanceof Error ? error.message : 'Invalid backend configuration');
	}

	const headers = new Headers();
	const names = url.pathname.startsWith('/tina-island/')
		? [...REQUEST_HEADERS, ...PREVIEW_REQUEST_HEADERS]
		: REQUEST_HEADERS;
	for (const name of names) {
		const value = request.headers.get(name);
		if (value !== null) headers.set(name, value);
	}
	const sessionCookies = request.headers.get('cookie')?.split(';')
		.map((cookie) => cookie.trim())
		.filter((cookie) => cookie.startsWith('tina_clerk_token=') || cookie.startsWith('__session='));
	if (sessionCookies?.length) {
		headers.set('cookie', sessionCookies.join('; '));
	}
	headers.set('accept-encoding', 'identity');

	try {
		const upstream = await fetch(target.href, {
			method: request.method,
			headers,
			body: request.method === 'GET' || request.method === 'HEAD' ? undefined : await request.arrayBuffer(),
			redirect: 'manual',
		});

		// Tina API and preview-island responses can contain editor data and
		// authentication cookies. Keep them out of shared edge caches.
		const responseHeaders = new Headers(upstream.headers);
		for (const name of HOP_BY_HOP_HEADERS) responseHeaders.delete(name);
		responseHeaders.set('cache-control', 'private, no-store');
		return new Response(upstream.body, {
			status: upstream.status,
			statusText: upstream.statusText,
			headers: responseHeaders,
		});
	} catch {
		return errorResponse(502, 'Tina backend is unreachable');
	}
}
