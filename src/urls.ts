export function isWebUrl(input: string) {
  if (!URL.canParse(input)) {
    return false
  }
  const { protocol } = new URL(input)
  return protocol === 'https:' || protocol === 'http:'
}

export function address(input: string) {
  const value = input.trim()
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
  return isWebUrl(url) ? new URL(url).host.replace(/^www\./, '') : ''
}

export function cleanUrl(input: string) {
  const url = new URL(input)
  // Keep the original encoding of unrelated parameters, including signed URLs.
  const kept = url.search
    .slice(1)
    .split('&')
    .filter(pair => !/^(?:utm_[^=]+|reference|fbclid|gclid)=/i.test(pair))
  url.search = kept.join('&')
  return url.href
}
