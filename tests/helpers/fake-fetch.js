/**
 * A fetch stand-in that records every call and answers with handler(url, init, callNumber).
 */
export function fakeFetch(handler) {
  const fetch = async (url, init = {}) => {
    fetch.calls.push({ url: String(url), init });
    return handler(String(url), init, fetch.calls.length);
  };
  fetch.calls = [];
  return fetch;
}

export function jsonResponse(status, body, headers = {}) {
  const hasBody = body !== undefined && body !== null && status !== 204;
  return new Response(hasBody ? JSON.stringify(body) : null, {
    status,
    headers: hasBody ? { 'content-type': 'application/json', ...headers } : headers,
  });
}
