export function isWebUrl(input: string) {
  // Chromium can accept spaces in a host that the main process rejects.
  const authority = /^https?:\/\/([^/?#]*)/i.exec(input)?.[1]
  if (!authority || /\s|%20/i.test(authority) || !URL.canParse(input)) {
    return false
  }
  const { protocol } = new URL(input)
  return protocol === 'https:' || protocol === 'http:'
}

export function isSourceUrl(input: string) {
  return input.startsWith('view-source:') && isWebUrl(input.slice(12))
}

export function isPageUrl(input: string) {
  return isWebUrl(input) || isSourceUrl(input)
}

export function linkLabel(url: string) {
  if (isWebUrl(url)) {
    const { host, pathname, search, hash } = new URL(url)
    return host + (pathname === '/' && !search && !hash ? '' : pathname) + search + hash
  }
  return url.replace(/^mailto:/i, '')
}

export function addressLabel(url: string) {
  return isWebUrl(url) ? new URL(url).hostname.replace(/^www\./, '') : url
}

export function address(input: string) {
  const value = input.trim()
  if (isSourceUrl(value)) {
    return `view-source:${new URL(value.slice(12)).href}`
  }
  if (isWebUrl(value)) {
    return new URL(value).href
  }
  if (!/^(?:localhost|\[[\da-f:]+\]|[^\s/:]+\.[^\s/:]+)(?::\d+)?(?:[/?#]|$)/i.test(value)) {
    return null
  }
  const local = /^(?:localhost|127\.|\[::1\])/i.test(value)
  const url = (local ? 'http://' : 'https://') + value
  return isWebUrl(url) ? new URL(url).href : null
}

export function host(url: string) {
  if (isSourceUrl(url)) {
    return `view-source:${linkLabel(url.slice(12))}`
  }
  return isWebUrl(url) ? new URL(url).host.replace(/^www\./, '') : ''
}

export function cleanUrl(input: string) {
  if (isSourceUrl(input)) {
    return input
  }
  const url = new URL(input)
  // Keep the original encoding of unrelated parameters, including signed URLs.
  const kept = url.search
    .slice(1)
    .split('&')
    .filter(pair => !/^(?:utm_[^=]+|reference|fbclid|gclid)=/i.test(pair))
  url.search = kept.join('&')
  return url.href
}
