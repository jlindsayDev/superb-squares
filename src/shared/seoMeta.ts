export interface ShareMetaContext {
  origin: string;
  pathname: string;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Rewrites HTML social share metadata so link unfurlers (iMessage, Slack,
 * WhatsApp, Discord, X, Facebook) always receive absolute HTTPS og:image /
 * twitter:image / og:url URLs.
 */
export function injectShareMetaTags(html: string, ctx: ShareMetaContext): string {
  const cleanOrigin = ctx.origin.replace(/\/+$/, '');
  const cleanPath = ctx.pathname.startsWith('/') ? ctx.pathname : `/${ctx.pathname}`;
  const canonicalUrl = `${cleanOrigin}${cleanPath}`;
  const shareImageUrl = `${cleanOrigin}/og-hotshots.png`;

  const title = 'Palm Springs Hotshots – Super Bowl Squares';
  const siteName = 'Palm Springs Hotshots';
  const description =
    'Free-entry Super Bowl Squares community board with fixed team prizes and optional Palm Springs Hotshots fundraiser. No purchase necessary.';

  let out = html;

  out = out.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtmlAttr(title)}</title>`);
  out = out.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtmlAttr(description)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:site_name"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:site_name" content="${escapeHtmlAttr(siteName)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtmlAttr(description)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeHtmlAttr(shareImageUrl)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapeHtmlAttr(shareImageUrl)}" />`
  );

  const dynamicTags = [
    `    <link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`,
    `    <meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`,
  ].join('\n');

  if (!/property="og:url"/i.test(out)) {
    out = out.replace(/<\/head>/i, `${dynamicTags}\n  </head>`);
  }

  return out;
}
