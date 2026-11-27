import test from 'node:test';
import assert from 'node:assert/strict';
import { extractArticle, parseSitemap, parseFeed, querySelectorAll, parseHtml } from '../lib/extractor.js';
import { parseRobots, robotsAllows } from '../lib/crawler.js';

const HTML = `<html lang="en"><head><title>Site | Scholarship &amp; Arts</title>
<link rel="canonical" href="/news/scholarship"><meta property="og:image" content="/img/a.jpg">
<meta property="article:published_time" content="2026-03-02T08:00:00Z"><meta name="author" content="Jane Doe">
<script type="application/ld+json">{"@type":"NewsArticle","headline":"Scholarship for artists","dateModified":"2026-03-03T10:00:00Z"}</script></head>
<body><nav>Home About</nav><article><h1>Scholarship for artists</h1>
<p>${'The Ministry announced a new programme for young artists. '.repeat(6)}</p>
<div class="share">Share on social</div><p>Second paragraph &amp; more text ${'word '.repeat(40)}</p></article><footer>Footer</footer></body></html>`;

test('extractArticle pulls metadata and skips boilerplate', () => {
  const a = extractArticle(HTML, 'https://newtalentsg.co.rw/news/scholarship?utm=1');
  assert.equal(a.title, 'Scholarship for artists');
  assert.equal(a.author, 'Jane Doe');
  assert.equal(a.claimedPublishedAt, '2026-03-02T08:00:00.000Z');
  assert.equal(a.claimedModifiedAt, '2026-03-03T10:00:00.000Z');
  assert.equal(a.canonicalUrl, 'https://newtalentsg.co.rw/news/scholarship');
  assert.equal(a.featuredImage, 'https://newtalentsg.co.rw/img/a.jpg');
  assert.ok(!a.content.includes('Share on social') && !a.content.includes('Footer') && !a.content.includes('Home About'));
  assert.ok(a.content.includes('Second paragraph & more'));
  assert.equal(a.content.split('\n').length, 3);
});
test('selectors support descendant, class and attribute', () => {
  const root = parseHtml('<div class="a b"><section><p id="x" data-k="v">t</p></section></div>');
  assert.equal(querySelectorAll(root, 'div.a p#x').length, 1);
  assert.equal(querySelectorAll(root, 'p[data-k=v]').length, 1);
  assert.equal(querySelectorAll(root, '.zzz, section').length, 1);
});
test('sitemap and feed parsing', () => {
  const sm = parseSitemap('<urlset><url><loc>https://a.com/1</loc><lastmod>2026-01-01</lastmod></url></urlset>');
  assert.equal(sm.urls[0].loc, 'https://a.com/1');
  assert.equal(parseSitemap('<sitemapindex><sitemap><loc>https://a.com/s2.xml</loc></sitemap></sitemapindex>').sitemaps.length, 1);
  const feed = parseFeed('<rss><channel><item><title><![CDATA[Hi]]></title><link>https://a.com/p</link><pubDate>Mon, 02 Mar 2026 08:00:00 GMT</pubDate></item></channel></rss>');
  assert.equal(feed[0].title, 'Hi'); assert.equal(feed[0].loc, 'https://a.com/p');
});
test('robots.txt parsing', () => {
  const r = parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/ok\nCrawl-delay: 3\nSitemap: https://a.com/s.xml');
  assert.equal(robotsAllows(r, '/news'), true);
  assert.equal(robotsAllows(r, '/private/x'), false);
  assert.equal(robotsAllows(r, '/private/ok'), true);
  assert.equal(r.group.delay, 3);
  assert.equal(r.sitemaps[0], 'https://a.com/s.xml');
  assert.equal(robotsAllows(parseRobots('User-agent: *\nDisallow: /'), '/a'), false);
});
