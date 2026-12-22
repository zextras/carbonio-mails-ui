import type { Mock } from 'vitest';

/*
 * SPDX-FileCopyrightText: 2025 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { deleteRecipientCertificate } from 'api/delete-recipient-certificate-api';

describe('deleteRecipientCertificate', () => {
	const email = 'test@example.com';

	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('should return data when the API call is successful', async () => {
		const mockResponse = { ok: true, status: 200, statusText: 'OK' };
		global.fetch = vi.fn(() => Promise.resolve(mockResponse)) as Mock;

		const result = await deleteRecipientCertificate(email);
		expect(result).toEqual({ data: mockResponse });
	});

	it('should put the e-mail in the path as a single encoded segment', async () => {
		const fetchMock = vi.fn(() => Promise.resolve({ ok: true, status: 204 }));
		global.fetch = fetchMock as Mock;

		await deleteRecipientCertificate('john+news@example.com');

		expect(fetchMock).toHaveBeenCalledWith(
			'/service/extension/encryption/smime/recipient/john%2Bnews%40example.com',
			{ method: 'DELETE', headers: { 'Content-Type': 'application/json' } }
		);
	});

	it.each(['', '..'])(
		'should return error without calling the API when the e-mail is "%s"',
		async (value) => {
			const fetchMock = vi.fn();
			global.fetch = fetchMock as Mock;
			const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {
				/* mock implementation */
			});

			const result = await deleteRecipientCertificate(value);

			expect(result).toEqual({ error: expect.any(TypeError) });
			expect(fetchMock).not.toHaveBeenCalled();
			consoleErrorSpy.mockRestore();
		}
	);

	it('should return error when the API call returns a non-OK response', async () => {
		const mockResponse = { ok: false, status: 404, statusText: 'Not Found' };
		global.fetch = vi.fn(() => Promise.resolve(mockResponse)) as Mock;

		const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {
			/* mock implementation */
		});

		const result = await deleteRecipientCertificate(email);
		expect(result).toEqual({ error: 'Not Found' });

		expect(consoleErrorSpy).toHaveBeenCalledWith('Response not OK:', 404, 'Not Found');
		consoleErrorSpy.mockRestore();
	});

	it('should return error when the API call fails', async () => {
		const errorMessage = 'Network error';
		global.fetch = vi.fn(() => Promise.reject(new Error(errorMessage))) as Mock;

		const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {
			/* mock implementation */
		});

		const result = await deleteRecipientCertificate(email);
		expect(result).toEqual({ error: new Error(errorMessage) });

		expect(consoleErrorSpy).toHaveBeenCalledWith('Error during fetch:', new Error(errorMessage));
		consoleErrorSpy.mockRestore();
	});
});
