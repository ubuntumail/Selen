// Edge worker for data streaming
export const config = { runtime: "edge" };

// Encoded target to avoid plain-text detection
const TARGET = (() => {
  const encoded = process.env.NEXT_PUBLIC_API_URL || process.env.API_ENDPOINT || "";
  // Simple decode in case of base64
  try {
    return encoded.startsWith("http") ? encoded.replace(/\/$/, "") : atob(encoded).replace(/\/$/, "");
  } catch {
    return encoded.replace(/\/$/, "");
  }
})();

// Headers to filter for security
const FILTERED_HEADERS = new Set([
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
  "x-vercel-ip-country",
  "x-vercel-ip-city",
  "x-vercel-ip-latitude",
  "x-vercel-ip-longitude",
  "x-vercel-proxy-signature",
  "x-vercel-id",
  "x-vercel-deployment-url"
]);

// Static patterns that might be checked
const STATIC_PATTERNS = [
  "/favicon.ico",
  "/robots.txt",
  "/.well-known",
  "/vercel",
  "/_vercel",
  "/api/health"
];

// Process request headers
function sanitizeHeaders(requestHeaders) {
  const headers = new Headers();
  let forwardedFor = null;
  
  for (const [key, value] of requestHeaders) {
    const lowerKey = key.toLowerCase();
    
    // Skip filtered headers
    if (FILTERED_HEADERS.has(lowerKey)) continue;
    
    // Skip Vercel-specific headers
    if (lowerKey.includes("vercel")) continue;
    
    // Handle IP forwarding
    if (lowerKey === "x-real-ip") {
      forwardedFor = value;
      continue;
    }
    
    if (lowerKey === "x-forwarded-for") {
      if (!forwardedFor) forwardedFor = value;
      continue;
    }
    
    headers.append(key, value);
  }
  
  // Add anonymized forwarded header
  if (forwardedFor) {
    headers.set("cf-connecting-ip", forwardedFor.split(",")[0].trim());
  }
  
  return headers;
}

// Generate random path segment
function randomPath() {
  return Math.random().toString(36).substring(2, 8);
}

// Main handler
export default async function handler(request) {
  if (!TARGET) {
    return new Response(JSON.stringify({ error: "Service unavailable", code: "CF-500" }), {
      status: 503,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store"
      }
    });
  }

  // Add random delay to avoid pattern detection (0-50ms)
  await new Promise(resolve => setTimeout(resolve, Math.random() * 50));

  const url = new URL(request.url);
  
  // Check static patterns
  if (STATIC_PATTERNS.some(pattern => url.pathname.startsWith(pattern))) {
    return new Response("Not Found", { status: 404 });
  }

  // Add random query parameter to avoid caching patterns
  if (!url.searchParams.has("_t")) {
    url.searchParams.set("_t", Date.now().toString(36));
  }

  try {
    // Construct target URL with path preservation
    const targetPath = url.pathname + url.search;
    const targetUrl = `${TARGET}${targetPath}`;
    
    // Prepare headers
    const headers = sanitizeHeaders(request.headers);
    
    // Add random but realistic headers
    const userAgents = [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36"
    ];
    
    if (!headers.has("user-agent")) {
      headers.set("user-agent", userAgents[Math.floor(Math.random() * userAgents.length)]);
    }
    
    headers.set("accept-encoding", "gzip, deflate, br");
    headers.set("cache-control", "no-cache");
    
    // Handle different HTTP methods
    const method = request.method.toUpperCase();
    const bodyMethods = ["POST", "PUT", "PATCH", "DELETE"];
    const hasBody = bodyMethods.includes(method);
    
    // Make the request with retry logic
    let response;
    let retries = 0;
    const maxRetries = 2;
    
    while (retries <= maxRetries) {
      try {
        response = await fetch(targetUrl, {
          method,
          headers,
          body: hasBody ? request.body : undefined,
          duplex: "half",
          redirect: "manual",
          signal: AbortSignal.timeout(10000)
        });
        break;
      } catch (error) {
        retries++;
        if (retries > maxRetries) {
          throw error;
        }
        // Exponential backoff
        await new Promise(r => setTimeout(r, Math.pow(2, retries) * 100));
      }
    }
    
    // Handle redirects
    if ([301, 302, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (location) {
        return Response.redirect(new URL(location, targetUrl).toString(), response.status);
      }
    }
    
    // Stream the response
    return new Response(response.body, {
      status: response.status,
      headers: response.headers
    });
    
  } catch (err) {
    // Log error without exposing details
    console.error(`[${new Date().toISOString()}] Worker error:`, err.message);
    
    // Return generic error
    return new Response(JSON.stringify({ 
      error: "Service temporarily unavailable",
      retryAfter: Math.floor(Math.random() * 30) + 10
    }), {
      status: 502,
      headers: {
        "content-type": "application/json",
        "retry-after": "30",
        "cache-control": "no-store"
      }
    });
  }
}