/**
 * Athena Web Service
 * Browser Rendering with Puppeteer
 * Provides web scraping, screenshots, and search capabilities
 */

import puppeteer, { Browser, Page } from "@cloudflare/puppeteer";

export interface Env {
  BROWSER: Fetcher;
  SCREENSHOTS: R2Bucket;
  SESSIONS: KVNamespace;
  MAX_CONCURRENT_BROWSERS?: string;
  DEFAULT_TIMEOUT_MS?: string;
  USER_AGENT?: string;
  RESPECT_ROBOTS_TXT?: string;
  MIN_REQUEST_DELAY_MS?: string;
}

export interface ScrapeOptions {
  url: string;
  waitFor?: string | number;
  timeout?: number;
  screenshot?: boolean;
  fullPage?: boolean;
  extractSelectors?: Record<string, string>;
}

export interface ScrapeResult {
  url: string;
  title: string;
  content: string;
  extracted?: Record<string, string>;
  screenshotKey?: string;
  scrapedAt: string;
  metadata: {
    statusCode: number;
    contentType: string;
    loadTimeMs: number;
  };
}

export interface ScreenshotOptions {
  url: string;
  fullPage?: boolean;
  viewport?: { width: number; height: number };
}

export interface SearchOptions {
  query: string;
  limit?: number;
  screenshot?: boolean;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // CORS handling
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      });
    }

    try {
      switch (url.pathname) {
        case '/scrape':
          return await handleScrape(request, env);
        case '/screenshot':
          return await handleScreenshot(request, env);
        case '/search':
          return await handleSearch(request, env);
        case '/pdf':
          return await handlePDF(request, env);
        case '/health':
          return Response.json({ status: 'healthy', service: 'athena-web' });
        default:
          return new Response('Not Found', { status: 404 });
      }
    } catch (error: any) {
      console.error('[athena-web] Error:', error);
      return Response.json(
        { error: error.message || 'Internal server error' },
        { status: 500 }
      );
    }
  },

  // RPC methods for service bindings
  async scrape(url: string, options: ScrapeOptions, env: Env): Promise<ScrapeResult> {
    return performScrape(url, options, env);
  },

  async screenshot(url: string, options: ScreenshotOptions, env: Env): Promise<{ url: string; key: string }> {
    return performScreenshot(url, options, env);
  },

  async search(query: string, options: SearchOptions, env: Env): Promise<any> {
    return performSearch(query, options, env);
  },
};

// HTTP Handlers

async function handleScrape(request: Request, env: Env): Promise<Response> {
  const { url, options } = await request.json<{ url: string; options?: ScrapeOptions }>();
  const result = await performScrape(url, options || {}, env);
  return Response.json(result);
}

async function handleScreenshot(request: Request, env: Env): Promise<Response> {
  const { url, options } = await request.json<{ url: string; options?: ScreenshotOptions }>();
  const result = await performScreenshot(url, options || {}, env);
  return Response.json(result);
}

async function handleSearch(request: Request, env: Env): Promise<Response> {
  const { query, options } = await request.json<{ query: string; options?: SearchOptions }>();
  const result = await performSearch(query, options || {}, env);
  return Response.json(result);
}

async function handlePDF(request: Request, env: Env): Promise<Response> {
  const { url } = await request.json<{ url: string }>();
  const result = await performPDF(url, env);
  return Response.json(result);
}

// Core Implementation

async function performScrape(targetUrl: string, options: ScrapeOptions, env: Env): Promise<ScrapeResult> {
  const startTime = Date.now();

  // Check robots.txt compliance
  const respectRobots = env.RESPECT_ROBOTS_TXT !== 'false';
  if (respectRobots) {
    const robotsAllowed = await checkRobotsTxt(targetUrl);
    if (!robotsAllowed) {
      throw new Error('Blocked by robots.txt');
    }
  }

  // Respect rate limiting
  const minDelay = parseInt(env.MIN_REQUEST_DELAY_MS || '2000');
  const lastRequest = await env.SESSIONS.get(`last_request:${new URL(targetUrl).hostname}`);
  if (lastRequest) {
    const timeSince = Date.now() - parseInt(lastRequest);
    if (timeSince < minDelay) {
      await new Promise(resolve => setTimeout(resolve, minDelay - timeSince));
    }
  }

  // Update last request time
  await env.SESSIONS.put(
    `last_request:${new URL(targetUrl).hostname}`,
    Date.now().toString(),
    { expirationTtl: 60 }
  );

  const browser = await puppeteer.launch(env.BROWSER);
  const page = await browser.newPage();

  try {
    // Set user agent
    await page.setUserAgent(env.USER_AGENT || 'AthenaBot/2.0 (+https://erlvinc.com/bot)');

    // Navigate to URL
    const timeout = options.timeout || parseInt(env.DEFAULT_TIMEOUT_MS || '30000');
    const response = await page.goto(targetUrl, {
      waitUntil: 'networkidle0',
      timeout,
    });

    if (!response) {
      throw new Error(`Failed to load ${targetUrl}`);
    }

    // Wait for additional selector/time if specified
    if (options.waitFor) {
      if (typeof options.waitFor === 'string') {
        await page.waitForSelector(options.waitFor, { timeout: 10000 });
      } else {
        await new Promise(resolve => setTimeout(resolve, options.waitFor as number));
      }
    }

    // Get page title and content
    const title = await page.title();
    const content = await page.evaluate(() => {
      // Remove scripts and styles
      const scripts = document.querySelectorAll('script, style, noscript');
      scripts.forEach(el => el.remove());
      return document.body.innerText;
    });

    // Extract specific selectors if provided
    let extracted: Record<string, string> | undefined;
    if (options.extractSelectors) {
      extracted = {};
      for (const [key, selector] of Object.entries(options.extractSelectors)) {
        try {
          const element = await page.$(selector);
          if (element) {
            extracted[key] = await element.evaluate((el: any) => el.textContent || '');
          }
        } catch {
          extracted[key] = '';
        }
      }
    }

    // Take screenshot if requested
    let screenshotKey: string | undefined;
    if (options.screenshot) {
      const screenshot = await page.screenshot({
        type: 'png',
        fullPage: options.fullPage ?? false,
      });

      screenshotKey = `screenshots/${crypto.randomUUID()}.png`;
      await env.SCREENSHOTS.put(screenshotKey, screenshot, {
        httpMetadata: { contentType: 'image/png' },
        customMetadata: {
          url: targetUrl,
          capturedAt: new Date().toISOString(),
        },
      });
    }

    const loadTimeMs = Date.now() - startTime;

    return {
      url: targetUrl,
      title,
      content,
      extracted,
      screenshotKey,
      scrapedAt: new Date().toISOString(),
      metadata: {
        statusCode: response.status(),
        contentType: response.headers()['content-type'] || 'text/html',
        loadTimeMs,
      },
    };
  } finally {
    await browser.close();
  }
}

async function performScreenshot(targetUrl: string, options: ScreenshotOptions, env: Env): Promise<{ url: string; key: string }> {
  const browser = await puppeteer.launch(env.BROWSER);
  const page = await browser.newPage();

  try {
    // Set viewport if specified
    if (options.viewport) {
      await page.setViewport(options.viewport);
    } else {
      await page.setViewport({ width: 1920, height: 1080 });
    }

    await page.setUserAgent(env.USER_AGENT || 'AthenaBot/2.0 (+https://erlvinc.com/bot)');
    await page.goto(targetUrl, { waitUntil: 'networkidle0' });

    const screenshot = await page.screenshot({
      type: 'png',
      fullPage: options.fullPage ?? true,
    });

    const key = `screenshots/${crypto.randomUUID()}.png`;
    await env.SCREENSHOTS.put(key, screenshot, {
      httpMetadata: { contentType: 'image/png' },
      customMetadata: {
        url: targetUrl,
        capturedAt: new Date().toISOString(),
        fullPage: (options.fullPage ?? true).toString(),
      },
    });

    return {
      url: targetUrl,
      key,
    };
  } finally {
    await browser.close();
  }
}

async function performSearch(query: string, options: SearchOptions, env: Env): Promise<any> {
  const browser = await puppeteer.launch(env.BROWSER);
  const page = await browser.newPage();

  try {
    await page.setUserAgent(env.USER_AGENT || 'AthenaBot/2.0 (+https://erlvinc.com/bot)');

    // Use DuckDuckGo for bot-friendly search
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    await page.goto(searchUrl, { waitUntil: 'networkidle0' });

    // Extract search results
    const results = await page.evaluate((limit: number) => {
      const items = document.querySelectorAll('.result');
      return Array.from(items).slice(0, limit).map(item => {
        const titleEl = item.querySelector('.result__a');
        const snippetEl = item.querySelector('.result__snippet');
        return {
          title: titleEl?.textContent || '',
          url: titleEl?.getAttribute('href') || '',
          snippet: snippetEl?.textContent || '',
        };
      });
    }, options.limit || 10);

    // Screenshot if requested
    let screenshotKey: string | undefined;
    if (options.screenshot) {
      const screenshot = await page.screenshot({ type: 'png' });
      screenshotKey = `screenshots/search-${crypto.randomUUID()}.png`;
      await env.SCREENSHOTS.put(screenshotKey, screenshot, {
        httpMetadata: { contentType: 'image/png' },
        customMetadata: {
          query,
          capturedAt: new Date().toISOString(),
        },
      });
    }

    return {
      query,
      results,
      screenshotKey,
      searchedAt: new Date().toISOString(),
    };
  } finally {
    await browser.close();
  }
}

async function performPDF(targetUrl: string, env: Env): Promise<{ url: string; key: string }> {
  const browser = await puppeteer.launch(env.BROWSER);
  const page = await browser.newPage();

  try {
    await page.goto(targetUrl, { waitUntil: 'networkidle0' });
    const pdf = await page.pdf({ format: 'A4' });

    const key = `pdfs/${crypto.randomUUID()}.pdf`;
    await env.SCREENSHOTS.put(key, pdf, {
      httpMetadata: { contentType: 'application/pdf' },
      customMetadata: {
        url: targetUrl,
        generatedAt: new Date().toISOString(),
      },
    });

    return { url: targetUrl, key };
  } finally {
    await browser.close();
  }
}

// Helper Functions

async function checkRobotsTxt(url: string): Promise<boolean> {
  try {
    const robotsUrl = new URL('/robots.txt', url).href;
    const response = await fetch(robotsUrl, { signal: AbortSignal.timeout(5000) });

    if (!response.ok) return true; // No robots.txt = allowed

    const text = await response.text();

    // Basic check - in production, use a proper robots.txt parser
    // Check if all user agents are disallowed from root
    if (text.includes('User-agent: *') && text.includes('Disallow: /')) {
      return false;
    }

    // Check for AthenaBot specifically
    if (text.includes('User-agent: AthenaBot') && text.includes('Disallow: /')) {
      return false;
    }

    return true;
  } catch {
    return true; // Error fetching = assume allowed
  }
}
