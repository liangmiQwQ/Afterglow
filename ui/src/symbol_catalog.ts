// Copyright 2026 The Chromium Authors
// Use of this source code is governed by a BSD-style license that can be
// Found in the LICENSE file.

import emoji from 'emojilib'

export function symbolTitle(value: string) {
  if (value.startsWith('sf:')) {
    return value
      .slice(3)
      .replace(/\.fill$/, '')
      .replaceAll('.', ' ')
  }
  return emoji[value]?.[0]?.replaceAll('_', ' ') ?? value
}

let names: string[] | undefined

export function findEmoji(query: string) {
  names ??= Object.keys(emoji)
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) {
    return names
  }
  const matches = names.filter(value => {
    const label = `${value} ${emoji[value]!.join(' ')}`.toLowerCase()
    return words.every(word => label.includes(word))
  })
  // Return commits the first result. Rank "rocket" above astronauts, for example.
  const phrase = words.join(' ')
  const exact = matches.findIndex(value => value === phrase || symbolTitle(value) === phrase)
  if (exact > 0) {
    matches.unshift(...matches.splice(exact, 1))
  }
  return matches
}
