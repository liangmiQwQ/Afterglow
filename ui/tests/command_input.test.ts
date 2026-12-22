import assert from 'node:assert/strict'

import { it } from 'vite-plus/test'

import {
  commandAddress,
  credentialAddress,
  droppedText,
  localAddress,
  privateAddress,
  privateSearchPrefix,
  singleLine
} from '../src/command_input'
import { address } from '../src/workspace'

it('Email stays searchable while credentials cannot escape to the search provider', () => {
  for (const text of [
    'https://user:secret@example.org/',
    'https://user@example.org',
    'https://user:p%40ss@example.org/login',
    '//name@example.org',
    'user:pass@example.org',
    'user:p@ss@example.org/path'
  ]) {
    assert.equal(credentialAddress(text), true)
    assert.equal(privateAddress(text), true)
  }
  for (const text of [
    'user@example.org',
    'find @person',
    'https://example.org/@person',
    'http://localhost:8080/',
    'https://example.org/path:more'
  ]) {
    assert.equal(credentialAddress(text), false)
    assert.equal(privateAddress(text), false)
  }
})

it('Auth callback parameters and fragments stay out of speculative suggestions', () => {
  assert.equal(privateAddress('example.org/finish?code=one-time'), true)
  assert.equal(privateAddress('https://example.org/#access_token=private'), true)
  assert.equal(privateAddress('How do browsers work?'), false)
})

it('Internal locations and local paths stay out of automatic provider requests', () => {
  for (const url of [
    'chrome://webui-browser/',
    'chrome://user@settings',
    'chrome://crash/',
    'chrome-extension://abc/page',
    'file:///test/local'
  ]) {
    assert.equal(localAddress(url), true)
    assert.equal(privateAddress(url), true)
    assert.equal(address(url), null)
  }
  assert.equal(address('CHROME://Discards'), 'chrome://discards')
  assert.equal(address('chrome://settings/content'), 'chrome://settings/content')
  assert.equal(localAddress('chrome extension settings'), false)
})

it('The Command Bar opens absolute, mounted and home paths without suggesting them remotely', () => {
  for (const [input, url] of [
    ['/Users/xxx/Documents/file.pdf', 'file:///Users/xxx/Documents/file.pdf'],
    ['/Volumes/NAS/100% #1?.pdf', 'file:///Volumes/NAS/100%25%20%231%3F.pdf'],
    ['~/Documents/sea🌊.pdf', 'file:///Users/test/Documents/sea%F0%9F%8C%8A.pdf'],
    ['/tmp/a%20b', 'file:///tmp/a%2520b'],
    ['file:///tmp/a%20b#page=2', 'file:///tmp/a%20b#page=2'],
    ['file://localhost/tmp/a b', 'file:///tmp/a%20b'],
    ['//nas/share', 'file:///nas/share']
  ] as const) {
    assert.equal(commandAddress(input, '/Users/test'), url, input)
    assert.equal(privateAddress(input), true, input)
    assert.equal(address(input), null, input)
  }
  for (const input of ['file://nas/share', 'file:relative', 'file:///tmp/a%00b', '~/no-home']) {
    assert.equal(commandAddress(input), null, input)
    assert.equal(privateAddress(input), true, input)
  }
})

it('An explicit LAN address navigates while an unknown bare device name remains searchable', () => {
  for (const [input, url] of [
    ['nas/', 'http://nas/'],
    ['router/admin', 'http://router/admin'],
    ['nas:5000', 'http://nas:5000/'],
    ['router:8080/admin', 'http://router:8080/admin'],
    ['NAS.local:5000/Area 4', 'http://nas.local:5000/Area%204'],
    ['router.lan', 'http://router.lan/'],
    ['router.home.arpa', 'http://router.home.arpa/'],
    ['192.168.1.1', 'http://192.168.1.1/'],
    ['10.0.0.1:8800', 'http://10.0.0.1:8800/'],
    ['172.31.0.1', 'http://172.31.0.1/'],
    ['[fd00::1]:5000', 'http://[fd00::1]:5000/'],
    ['https://nas:5001/', 'https://nas:5001/'],
    ['https://router.lan/admin?key=a', 'https://router.lan/admin?key=a']
  ] as const) {
    assert.equal(commandAddress(input), url, input)
    assert.equal(privateAddress(input), true, input)
  }
  for (const input of ['nas', 'router', 'nas storage', '2026/12/20', 'https://bad host/']) {
    assert.equal(commandAddress(input), null, input)
  }
  assert.equal(commandAddress('nas:99999'), null)
  assert.equal(privateAddress('nas:99999'), true)
  assert.equal(commandAddress('nas.local.example.org'), 'https://nas.local.example.org/')
  assert.equal(commandAddress('172.32.0.1'), 'https://172.32.0.1/')
})

it('Local development URLs use the same scheme for navigation and saved addresses', () => {
  for (const [input, expected] of [
    ['192.168.1.1', 'http://192.168.1.1/'],
    ['192.168.1.1:5173/app', 'http://192.168.1.1:5173/app'],
    ['10.1.2.3:443', 'http://10.1.2.3:443/'],
    ['172.16.0.1:3000', 'http://172.16.0.1:3000/'],
    ['localhost?debug', 'http://localhost/?debug'],
    ['app.localhost:5173/preview', 'http://app.localhost:5173/preview'],
    ['API.dev.localhost.:3001', 'http://api.dev.localhost.:3001/'],
    ['127.0.0.2:3001', 'http://127.0.0.2:3001/'],
    ['[::1]:8000#ready', 'http://[::1]:8000/#ready'],
    ['[fd01::2]:5000', 'http://[fd01::2]:5000/'],
    ['nas.local:5000', 'http://nas.local:5000/'],
    ['https://app.localhost:5173/', 'https://app.localhost:5173/'],
    ['https://192.168.1.1/ui', 'https://192.168.1.1/ui'],
    ['app.localhost.example.org:5173', 'https://app.localhost.example.org:5173/'],
    ['192.168.1.1.example.org:3000', 'https://192.168.1.1.example.org:3000/'],
    ['example.org:80', 'https://example.org:80/']
  ] as const) {
    assert.equal(address(input), expected, input)
    assert.equal(commandAddress(input), expected, input)
  }
})

it('Spaces in copied addresses stay in the path or query and never change the authority', () => {
  assert.equal(commandAddress('https://example.org/Field note'), 'https://example.org/Field%20note')
  assert.equal(commandAddress('example.org/One%20two more'), 'https://example.org/One%20two%20more')
  assert.equal(commandAddress('localhost:8080/Area 4'), 'http://localhost:8080/Area%204')
  assert.equal(
    commandAddress('https://example.org/?label=Area 4#Deck 2'),
    'https://example.org/?label=Area%204#Deck%202'
  )
  assert.equal(privateAddress('example.org/callback?label=Area 4'), true)
  assert.equal(commandAddress('example.org other pages'), null)
  assert.equal(commandAddress('https://bad host/index'), null)
  assert.equal(commandAddress('how to use A/B tests'), null)
  assert.equal(commandAddress('https://name:pass@example.org/Field note'), null)
})

it('Dropped links use the first URI and retain URL parameters and fragments', () => {
  const url = 'https://example.org/Team/Index?section=1#header'
  assert.equal(droppedText(`# Link\r\n${url}\r\nhttps://other.example/\r\n`, 'Click'), url)
  assert.equal(droppedText('data:text/plain,example', 'Go'), '')
  assert.equal(droppedText('file:///tmp/private', 'Open'), '')
  assert.equal(droppedText('', 'file:///tmp/private'), '')
  assert.equal(droppedText('', '/tmp/private'), '')
  assert.equal(droppedText('https://name:pass@example.org', 'Sign in'), '')
  assert.equal(droppedText('', 'two\nwords'), 'two words')
  assert.equal(singleLine('  one\tword\r\ntwo  '), 'one word two')
})

it('Incognito suggestions accept typed words and exclude transferred text and addresses', () => {
  for (const text of ['reader', 'café near', 'naïve']) {
    assert.ok(privateSearchPrefix(text, 'insertText'))
    assert.equal(privateSearchPrefix(text, 'insertFromPaste'), false)
    assert.equal(privateSearchPrefix(text, 'insertFromDrop'), false)
    assert.equal(privateSearchPrefix(text, 'insertCompositionText'), false)
  }
  for (const text of [
    'a',
    'localhost',
    'example.org',
    'hello@example.org',
    'user:secret',
    '/tmp/private',
    'https://example.org/?q=reader',
    '654321'
  ]) {
    assert.equal(privateSearchPrefix(text, 'insertText'), false)
  }
})
