/*
 * SPDX-FileCopyrightText: 2024 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import {
	getOriginalHtmlContent,
	getOriginalTextContent,
	getQuotedTextFromOriginalContent,
	htmlEncode,
	trim
} from 'commons/get-quoted-text-util';

describe('Get Quoted Test Utils', () => {
	describe('trim', () => {
		it.each([
			[' My word ', 'My word'],
			['', ''],
			['     ', ''],
			[null, ''],
			['\u00a0\tMy  word\n\u3000', 'My  word']
		])('should remove only edge spaces', (input, expected) => {
			expect(trim(input)).toBe(expected);
		});
	});

	describe('HTML encode', () => {
		it('should return same input if text', () => {
			const originalHTML = 'aaaaa';
			expect(htmlEncode(originalHTML, false)).toBe(originalHTML);
		});

		it('should return encoded input if there is html', () => {
			const originalHTML = '<div>aaaaa</div>';
			expect(htmlEncode(originalHTML, false)).toBe('&lt;div&gt;aaaaa&lt;/div&gt;');
		});

		it('should encode extra spaces when includeSpaces true', () => {
			const originalHTML = '<div>Should encode  extra  spaces</div>';
			expect(htmlEncode(originalHTML, true)).toBe(
				'&lt;div&gt;Should encode &nbsp;extra &nbsp;spaces&lt;/div&gt;'
			);
		});

		it('should not encode spaces when no extra spaces', () => {
			const originalHTML = '<div>Should not encode space if one space</div>';
			expect(htmlEncode(originalHTML, true)).toBe(
				'&lt;div&gt;Should not encode space if one space&lt;/div&gt;'
			);
		});
		it('should not encode extra spaces when includeSpaces false', () => {
			const originalHTML = '<div>Should not care about  extra  spaces</div>';
			expect(htmlEncode(originalHTML, false)).toBe(
				'&lt;div&gt;Should not care about  extra  spaces&lt;/div&gt;'
			);
		});
	});
	describe('Get original text content', () => {
		it('should handle text', () => {
			const originalText = 'This is a test';
			expect(getOriginalTextContent(originalText)).toBe(originalText);
		});

		it('should return the text above an "Original Message" separator', () => {
			const text = 'Reply\n----- Original Message -----\nFrom: Anna\nQuoted';
			expect(getOriginalTextContent(text)).toBe('Reply\n');
		});

		it('should return every line above the separator when quoted and unquoted lines alternate', () => {
			const text = 'a\n> b\nc\n> d\n-- Original Message --\nquoted';
			expect(getOriginalTextContent(text)).toBe('a\n> b\nc\n> d\n');
		});

		it.each([
			['a date', 'On 03/07/2014 John wrote:'],
			['an address', 'John <john@example.com> wrote:'],
			[
				'a date and an address over two lines',
				'On Mon, Mar 3, 2014 at 10:00 AM, John Doe\n<john@example.com> wrote:'
			]
		])('should leave out an introduction line with %s', (_, introduction) => {
			const text = `Reply\n${introduction}\n> quoted`;
			expect(getOriginalTextContent(text)).toBe('Reply\n');
		});

		it('should keep an introduction line with neither a date nor an address', () => {
			const text = 'Reply\nJohn wrote:\n> quoted';
			expect(getOriginalTextContent(text)).toBe('Reply\nJohn wrote:\n');
		});

		it('should drop the blank space at the end of the reply', () => {
			const text = 'Reply   \n\n> quoted';
			expect(getOriginalTextContent(text)).toBe('Reply\n');
		});
	});

	describe('Get original html content', () => {
		it('should handle html with div', () => {
			const originalHTML = '<div>Test</div>';
			expect(getOriginalHtmlContent(originalHTML)).toBe('<div>Test</div>');
		});

		it('should remove single script tag', () => {
			const originalHTML = '<div>Test</div><script>alert("xss")</script><p>Content</p>';
			const result = getOriginalHtmlContent(originalHTML);
			expect(result).not.toContain('<script>');
			expect(result).not.toContain('alert');
			expect(result).toContain('Test');
			expect(result).toContain('Content');
		});

		it('should remove multiple script tags', () => {
			const originalHTML =
				'<div>Test</div><script>alert("xss1")</script><p>Content</p><script>alert("xss2")</script>';
			const result = getOriginalHtmlContent(originalHTML);
			expect(result).not.toContain('<script>');
			expect(result).not.toContain('alert');
			expect(result).toContain('Test');
			expect(result).toContain('Content');
		});

		it('should remove script tags with attributes', () => {
			const originalHTML =
				'<div>Test</div><script type="text/javascript" src="evil.js">alert("xss")</script>';
			const result = getOriginalHtmlContent(originalHTML);
			expect(result).not.toContain('<script');
			expect(result).not.toContain('alert');
			expect(result).toContain('Test');
		});

		it('should remove script tags with multiline content', () => {
			const originalHTML = `<div>Test</div><script>
				function malicious() {
					alert("xss");
				}
			</script><p>Content</p>`;
			const result = getOriginalHtmlContent(originalHTML);
			expect(result).not.toContain('<script>');
			expect(result).not.toContain('malicious');
			expect(result).toContain('Test');
			expect(result).toContain('Content');
		});

		it('should remove nested script-like content', () => {
			const originalHTML = '<div>Test</div><script>var x = "<div>fake</div>";</script><p>Real</p>';
			const result = getOriginalHtmlContent(originalHTML);
			expect(result).not.toContain('<script>');
			expect(result).not.toContain('var x');
			expect(result).toContain('Test');
			expect(result).toContain('Real');
		});

		it('should handle case-insensitive script tags', () => {
			const originalHTML = '<div>Test</div><SCRIPT>alert("xss")</SCRIPT><p>Content</p>';
			const result = getOriginalHtmlContent(originalHTML);
			expect(result).not.toContain('SCRIPT');
			expect(result).not.toContain('alert');
			expect(result).toContain('Test');
		});

		it('should handle empty script tags', () => {
			const originalHTML = '<div>Test</div><script></script><p>Content</p>';
			const result = getOriginalHtmlContent(originalHTML);
			expect(result).not.toContain('<script>');
			expect(result).toContain('Test');
			expect(result).toContain('Content');
		});

		it.each([
			'Forwarded Message',
			'Weitergeleitete Nachricht',
			'Original Message',
			'Originalnachricht'
		])('should remove start/stop quote blocks', (blockName) => {
			const originalHTML = `<div>Test div</div> --- ${blockName} --- <p>Test</p> ---  ${blockName}  ---`;
			expect(getOriginalHtmlContent(originalHTML)).toBe('<div>Test div</div>');
		});

		it.each([
			'Forwarded Message',
			'Weitergeleitete Nachricht',
			'Original Message',
			'Originalnachricht'
		])('should not remove Original Message if first in text', (blockName) => {
			const originalHTML = `--- ${blockName} --- <p>Test</p> ---  ${blockName}  ---`;
			expect(getOriginalHtmlContent(originalHTML)).toBe(originalHTML);
		});

		it('should handle html with hr element', () => {
			const originalHTML = '<div><hr/>Test</div>';
			expect(getOriginalHtmlContent(originalHTML)).toBe('<div><hr/>Test</div>');
		});
	});

	describe('Get quoted text from original content', () => {
		it('should return empty if body equal to original content', () => {
			const originalHTML = '<div>Test</div>';
			expect(getQuotedTextFromOriginalContent(originalHTML, originalHTML)).toBe('');
		});

		it('weird test. it is not clear what this function does but behaves like that', () => {
			const originalContent = '<div>Original content</div>';
			const body = '<div>Original content Something else</blockquote></div>';
			expect(getQuotedTextFromOriginalContent(body, originalContent)).toBe(
				'<div class="quoted_text">hing else</div>'
			);
		});

		it('should return empty string if body length is no more than original content + 5 characters', () => {
			const originalContent = '<div>Original content</div>';
			const body = originalContent + 'a'.repeat(5);
			expect(getQuotedTextFromOriginalContent(body, originalContent)).toBe('');
		});

		it.each(['a'.repeat(6), '<div class="aaa"></div>'])(
			'should return extra content in body if longer than 5 characters',
			(extraContent) => {
				const originalContent = '<div>Original content</div>';
				const body = originalContent + extraContent;
				expect(getQuotedTextFromOriginalContent(body, originalContent)).toBe(
					`<div class="quoted_text">${extraContent}</div>`
				);
			}
		);

		it.each(['OutlookMessageHeader', 'gmail_quote'])(
			'should return empty quoted div if it contains a div has',
			(className: string) => {
				const originalContent = '<div>Original content</div>';
				const extraContent = `<div class="${className}"></div>`;
				const body = originalContent + extraContent;
				expect(getQuotedTextFromOriginalContent(body, originalContent)).toBe(
					`<div class="quoted_text"></div>`
				);
			}
		);

		it('should return empty quoted div if it contains a div with class OutlookMessageHeader', () => {
			const originalContent = '<div>Original content</div>';
			const extraContent = '<div class="OutlookMessageHeader"></div>';
			const body = originalContent + extraContent;
			expect(getQuotedTextFromOriginalContent(body, originalContent)).toBe(
				`<div class="quoted_text"></div>`
			);
		});

		it('should return empty quoted div if it contains a div with OutlookMessageHeader and attributes', () => {
			const originalContent = '<div>Original content</div>';
			const extraContent =
				'<DIV class="OutlookMessageHeader" lang="it" dir="ltr" align="left"></DIV>';
			const body = originalContent + extraContent;
			expect(getQuotedTextFromOriginalContent(body, originalContent)).toBe(
				`<div class="quoted_text"></div>`
			);
		});

		it('should keep the text that follows the last tag after an OutlookMessageHeader', () => {
			const originalContent = '<div>Original content</div>';
			const body = `${originalContent}<div class="OutlookMessageHeader">From: Anna</div>Kind regards`;
			expect(getQuotedTextFromOriginalContent(body, originalContent)).toBe(
				'<div class="quoted_text">From: AnnaKind regards</div>'
			);
		});

		it('should return the parts that follow each "Original Message" separator', () => {
			const body =
				'<div>Reply</div><div>----- Original Message -----<br>First</div> <div>----- Original Message -----<br>Second</div>';
			expect(getQuotedTextFromOriginalContent(body, getOriginalHtmlContent(body))).toBe(
				'----- Original message -----<div><br>First <div></div></div><div><br>Second</div>'
			);
		});

		it('should return the content after the reply when the reply is nested in several divs', () => {
			const body =
				'<div><div>Reply</div></div><hr size="2" width="100%" align="center"><div><div>Quoted</div></div>';
			expect(getQuotedTextFromOriginalContent(body, getOriginalHtmlContent(body))).toBe(
				'<div class="quoted_text"><hr size="2" width="100%" align="center"><div><div>Quoted</div></div></div>'
			);
		});
	});

	describe('Long bodies', () => {
		// the largest body part the message is fetched with
		const BODY_LENGTH = 250_000;
		const MAX_DURATION_MS = 1000;
		const SEPARATOR_LINE = '<hr size="2" width="100%" align="center">';
		const repeatTo = (chunk: string): string => chunk.repeat(Math.ceil(BODY_LENGTH / chunk.length));

		beforeEach(() => {
			// the fake clock of the test setup does not move while synchronous code runs
			vi.useRealTimers();
		});

		const measure = (run: () => void): number => {
			const start = performance.now();
			run();
			return performance.now() - start;
		};

		it.each([
			['a line padded with spaces', `Name${' '.repeat(BODY_LENGTH)}Value`],
			['a long token followed by a word and a colon', `${repeatTo('abc123')} total:`],
			['a long token ending with a colon', `${repeatTo('A1b2')}:`],
			['a long number ending with a colon', `${repeatTo('1234567890')}:`],
			['an introduction line followed by a long line', `On Monday\n${repeatTo('x')}`],
			['many short quoted lines', `${repeatTo('a\n>\n')}-- Original Message --\nquoted`],
			[
				'a quoted separator label followed by blank space',
				`Reply\n> Original Message${' '.repeat(BODY_LENGTH)}x`
			],
			[
				'a quoted separator label followed by a dashed rule',
				`Reply\n> Original Message${'-'.repeat(BODY_LENGTH)}x`
			]
		])('should process a text body with %s within a second', (_, body) => {
			const duration = measure(() => {
				const originalText = getOriginalTextContent(body);
				getQuotedTextFromOriginalContent(body, originalText);
			});
			expect(duration).toBeLessThan(MAX_DURATION_MS);
		});

		it.each([
			['a paragraph padded with spaces', `<p>Name${' '.repeat(BODY_LENGTH)}Value:</p>`],
			['a long token followed by a word and a colon', `<p>${repeatTo('abc123')} total:</p>`],
			['a long number ending with a colon', `<p>${repeatTo('1234567890')}:</p>`],
			[
				'a quoted separator label followed by blank space',
				`<p>Reply</p>${SEPARATOR_LINE}<p>Original Message${' '.repeat(BODY_LENGTH)}x</p>`
			],
			[
				'a quoted separator label followed by a dashed rule',
				`<p>Reply</p>${SEPARATOR_LINE}<p>Original Message${'-'.repeat(BODY_LENGTH)}x</p>`
			],
			['many script tags without an end tag', repeatTo('<script')]
		])('should process an HTML body with %s within a second', (_, body) => {
			const duration = measure(() => {
				const originalContent = getOriginalHtmlContent(body);
				getQuotedTextFromOriginalContent(body, originalContent);
			});
			expect(duration).toBeLessThan(MAX_DURATION_MS);
		});
	});
});
