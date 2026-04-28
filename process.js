export const config = { runtime: "edge" };

// Get target from environment variable
const TARGET_BASE = (() => {
  const raw = process.env.API_TARGET || "";
  return raw ? raw.replace(/\/$/, "") : "";
})();

// Headers to remove for security and stealth
const REMOVE_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "forwarded",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-port",
  "x-real-ip",
  "x-forwarded-for",
  "x-vercel-id",
  "x-vercel-deployment-url",
  "x-vercel-ip-country",
  "x-vercel-ip-city",
  "x-vercel-proxy-signature",
]);

// Common browser User-Agents
const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:109.0) Gecko/20100101 Firefox/121.0",
];

export default async function handler(request) {
  // Check if target is configured
  if (!TARGET_BASE) {
    return new Response("Service Unavailable", { 
      status: 503,
      headers: {
        "Content-Type": "text/plain",
        "Cache-Control": "no-store"
      }
    });
  }

  try {
    // Parse the request URL
    const url = new URL(request.url);
    const pathname = url.pathname;
    const search = url.search;
    
    // Build target URL
    const targetUrl = `${TARGET_BASE}${pathname}${search}`;
    
    // Process headers
    const headers = new Headers();
    
    // Copy and filter request headers
    for (const [key, value] of request.headers) {
      const lowerKey = key.toLowerCase();
      
      // Skip headers we want to remove
      if (REMOVE_HEADERS.has(lowerKey)) continue;
      
      // Skip Vercel-specific headers
      if (lowerKey.startsWith("x-vercel")) continue;
      
      headers.set(key, value);
    }
    
    // Add or replace User-Agent with a random one
    headers.set("User-Agent", USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)]);
    
    // Add standard browser headers if not present
    if (!headers.has("Accept")) {
      headers.set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
    }
    if (!headers.has("Accept-Language")) {
      headers.set("Accept-Language", "en-US,en;q=0.9");
    }
    if (!headers.has("Accept-Encoding")) {
      headers.set("Accept-Encoding", "gzip, deflate, br");
    }
    if (!headers.has("Cache-Control")) {
      headers.set("Cache-Control", "no-cache");
    }
    
    // Make request to target
    const method = request.method;
    let body = null;
    
    // Only include body for methods that support it
    if (method !== "GET" && method !== "HEAD") {
      body = request.body;
    }
    
    const fetchOptions = {
      method: method,
      headers: headers,
      redirect: "manual",
    };
    
    if (body) {
      fetchOptions.body = body;
      fetchOptions.duplex = "half";
    }
    
    const response = await fetch(targetUrl, fetchOptions);
    
    // Handle redirects
    if ([301, 302, 307, 308].includes(response.status)) {
      const location = response.headers.get("Location");
      if (location) {
        const redirectUrl = location.startsWith("/") 
          ? new URL(location, TARGET_BASE).toString()
          : new URL(location, targetUrl).toString();
        
        return Response.redirect(redirectUrl, response.status);
      }
    }
    
    // Return the response
    const responseHeaders = new Headers(response.headers);
    
    // Remove sensitive headers from response
    responseHeaders.delete("x-powered-by");
    responseHeaders.delete("server");
    responseHeaders.delete("x-vercel-cache");
    
    // Add generic server header
    responseHeaders.set("Server", "nginx");
    
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders
    });
    
  } catch (error) {
    // Log error safely
    console.error("Worker error:", error.message);
    
    // Return a generic error response
    return new Response("Bad Gateway", {
      status: 502,
      headers: {
        "Content-Type": "text/plain",
        "Cache-Control": "no-store"
      }
    });
  }
}
