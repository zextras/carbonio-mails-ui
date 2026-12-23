/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import type { Mock } from 'vitest';

import { getPersonalCertificates } from 'api/get-personal-certificates-api';

const LIST_PATH = '/service/extension/encryption/smime/personal/list/';
const EMAIL = 'john@example.com';

describe('getPersonalCertificates', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('should request the whole list when no e-mail is given', async () => {
		const fetchMock = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve([]) }));
		global.fetch = fetchMock as Mock;

		await getPersonalCertificates();

		expect(fetchMock).toHaveBeenCalledWith(LIST_PATH, { method: 'GET' });
	});

	it('should put the e-mail in the path as a single encoded segment', async () => {
		const fetchMock = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve([]) }));
		global.fetch = fetchMock as Mock;

		await getPersonalCertificates('john+news@example.com');

		expect(fetchMock).toHaveBeenCalledWith(`${LIST_PATH}john%2Bnews%40example.com`, {
			method: 'GET'
		});
	});

	it.each(['', '..'])(
		'should return error without calling the API when the e-mail is "%s"',
		async (email) => {
			const fetchMock = vi.fn();
			global.fetch = fetchMock as Mock;
			const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {
				/* mock implementation */
			});

			const result = await getPersonalCertificates(email);

			expect(result).toEqual({ error: expect.any(TypeError) });
			expect(fetchMock).not.toHaveBeenCalled();
			consoleErrorSpy.mockRestore();
		}
	);

	it('should return the certificates when the API call is successful', async () => {
		const certificates = [
			{
				id: 1,
				email: EMAIL,
				notBefore: 1731912030000,
				notAfter: 1763448030000,
				serial: '658338337491899729292740349401868759960',
				issuer: `CN=${EMAIL}`,
				selected: true
			}
		];
		global.fetch = vi.fn(() =>
			Promise.resolve({ ok: true, json: () => Promise.resolve(certificates) })
		) as Mock;

		const result = await getPersonalCertificates(EMAIL);

		expect(result).toEqual({ data: certificates });
	});

	it('should return error when the API call returns a non-OK response', async () => {
		global.fetch = vi.fn(() =>
			Promise.resolve({ ok: false, status: 404, statusText: 'Not Found' })
		) as Mock;
		const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {
			/* mock implementation */
		});

		const result = await getPersonalCertificates(EMAIL);

		expect(result).toEqual({ error: 'Not Found' });
		expect(consoleErrorSpy).toHaveBeenCalledWith('Response not OK:', 404, 'Not Found');
		consoleErrorSpy.mockRestore();
	});

	it('should return error when the API call fails', async () => {
		const error = new Error('Network error');
		global.fetch = vi.fn(() => Promise.reject(error)) as Mock;
		const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {
			/* mock implementation */
		});

		const result = await getPersonalCertificates(EMAIL);

		expect(result).toEqual({ error });
		expect(consoleErrorSpy).toHaveBeenCalledWith('Error during fetch:', error);
		consoleErrorSpy.mockRestore();
	});
});
