import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { GET, Ok, createApp } from 'ruzo'
import { createActions } from 'ruzo/standard-schema'
import { html, page, raw } from 'ruzo/web'
import type { HtmlValue } from 'ruzo/web'

const { Public } = createActions<{}>()
const unescape = (text: string) =>
  text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&')

describe('html', () => {
  it('escapes text between tags and in attributes, and nothing it wrote itself', () => {
    const evil = `<script>alert("1")</script> & 'x'`
    const escaped = '&lt;script&gt;alert(&quot;1&quot;)&lt;/script&gt; &amp; &#39;x&#39;'

    expect(String(html`<p title="${evil}" class='a ${evil}'>${evil}</p>`))
      .toBe(`<p title="${escaped}" class='a ${escaped}'>${escaped}</p>`)
  })

  it('never lets text leave its place', () => {
    fc.assert(fc.property(fc.string({ unit: 'binary' }), (text) => {
      const [, attribute = '', content = ''] = /^<a title="([^"]*)">([^<]*)<\/a>$/.exec(String(html`<a title="${text}">${text}</a>`)) ?? []
      expect([unescape(attribute), unescape(content)]).toEqual([text, text])
    }), { seed: 1 })
  })

  it('combines templates, lists and conditions', () => {
    const item = (name: string) => html`<li>${name}</li>`
    const hidden: string | undefined = undefined

    expect(String(html`<ul>${['a', '<b>'].map(item)}</ul>${hidden && item(hidden)}${hidden}${false}${null}${0}`)).toBe('<ul><li>a</li><li>&lt;b&gt;</li></ul>0')
    expect(String(html`<input name="a" ${html`checked`} ${false}>`)).toBe('<input name="a" checked >')
    expect(String(html`${raw('<hr>')}`)).toBe('<hr>')
  })

  it('understands documents with comments, scripts and unusual attributes', () => {
    const text = String(html`<!doctype html><!-- <a href=" --><script type="module">if (a < b) "</p>"</script >
      <style>a > b {}</style><a data-x='">' href = "/${1}" hidden>${2}</a><br/><textarea>${'</textarea>'}</textarea>`)
    expect(text).toContain(`href = "/1" hidden>2</a><br/><textarea>&lt;/textarea&gt;</textarea>`)
  })

  it.each<[string, () => unknown, string]>([
    ['an unquoted attribute', () => html`<a href=${'x'}>`, 'needs quotes around the value'],
    ['an event handler', () => html`<a onclick="go('${'x'}')">`, 'cannot insert a value into the script in onclick'],
    ['srcdoc', () => html`<iframe srcdoc="${'x'}"></iframe>`, 'cannot insert a value into srcdoc'],
    ['a script', () => html`<script>let a = ${'x'}</script>`, 'cannot insert a value into <script>'],
    ['a style', () => html`<STYLE>${'x'}</STYLE>`, 'cannot insert a value into <style>'],
    ['a comment', () => html`<!-- ${'x'} -->`, 'cannot insert a value into a comment'],
    ['the name of a tag', () => html`<${'x'}>`, 'cannot insert the name of a tag'],
    ['a part of a name', () => html`<h${1}>`, 'cannot insert a part of a name'],
    ['text between attributes', () => html`<a ${'onclick=x'}>`, 'Between attributes only html'],
    ['markup in an attribute', () => html`<a title="${html`<b>`}">`, 'An attribute can contain text'],
    ['a fragment that ends in a quote', () => html`<a title="`, 'ends inside a quoted attribute'],
    ['a fragment that ends in a tag', () => html`<a `, 'ends inside a tag'],
  ])('refuses %s', (_name, create, message) => {
    expect(create).toThrow(message)
  })

  it.each<[string, unknown, string]>([
    ['a Promise', Promise.resolve('a'), 'cannot show Promise; is an await missing?'],
    ['true', true, 'cannot show true'],
    ['an object', { a: 1 }, 'cannot show Object'],
    ['a Date', new Date(), 'cannot show Date'],
    ['a function', () => 'a', 'cannot show a function'],
    ['an object that looks like markup', { toString: () => '<b>' }, 'cannot show Object'],
  ])('refuses %s as a value', (_name, value, message) => {
    expect(() => html`<p>${value as HtmlValue}</p>`).toThrow(message)
  })
})

it('raw takes only text', () => {
  expect(() => raw(undefined as never)).toThrow('raw() expects markup as text, not undefined')
})

describe('page', () => {
  const answer = async (body: unknown) => {
    const show = Public.returns({ 200: page }).handle(() => Ok(body) as never)
    const app = createApp({ routes: { a: { show: GET('/') } }, controllers: { a: { show } }, services: () => ({}), onError: () => {} })
    return app.fetch(new Request('http://test/'))
  }

  it('sends markup as HTML', async () => {
    const response = await answer(html`<p>ü</p>`)
    expect([response.status, response.headers.get('content-type'), await response.text()]).toEqual([200, 'text/html; charset=utf-8', '<p>ü</p>'])
  })

  it.each([['text', '<p>x</p>'], ['undefined', undefined], ['a Promise', Promise.resolve(html`x`)], ['an object', {}]])('refuses %s', async (_name, body) => {
    expect((await answer(body)).status).toBe(500)
  })
})
