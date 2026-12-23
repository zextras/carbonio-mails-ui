/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import type { Mock } from 'vitest';

import { getCreatedSignatureId, signatureRequest } from 'api/get-signatures-soap-api';

describe('signatureRequest', () => {
	beforeEach(() => {
		globalThis.fetch = vi.fn();
	});

	it('throws the reason of the fault of the batch', async () => {
		(globalThis.fetch as Mock).mockResolvedValueOnce({
			json: async () => ({
				Body: { BatchResponse: { Fault: [{ Reason: { Text: 'signature name already exists' } }] } }
			})
		});

		await expect(
			signatureRequest({
				itemsAdd: [{ label: 'new', description: 'text' }],
				account: { name: 'user@example.com' }
			})
		).rejects.toThrow('signature name already exists');
	});

	it('escapes the XML special characters of the signature names, ids and the account', async () => {
		(globalThis.fetch as Mock).mockResolvedValueOnce({
			json: async () => ({ Body: { BatchResponse: {} } })
		});

		await signatureRequest({
			itemsAdd: [{ label: `Gabriele's <sig>`, description: 'text' }],
			itemsEdit: [{ id: `id'2`, label: 'R&D', description: 'text' }],
			itemsDelete: [{ id: `id'3`, index: 0 }],
			account: { name: 'a&b@example.com' }
		});

		const { body } = (globalThis.fetch as Mock).mock.calls[0][1];
		expect(body).toContain(`<signature name='Gabriele&apos;s &lt;sig&gt;'>`);
		expect(body).toContain(`<signature id='id&apos;2' name='R&amp;D'>`);
		expect(body).toContain(`<signature id='id&apos;3'/>`);
		expect(body).toContain('<account by="name">a&amp;b@example.com</account>');
		const document = new DOMParser().parseFromString(body.trim(), 'application/xml');
		expect(document.querySelector('parsererror')).toBeNull();
	});
});

describe('getCreatedSignatureId', () => {
	it('returns the id of the created signature with that name, from any create response', () => {
		const response = {
			Body: {
				BatchResponse: {
					CreateSignatureResponse: [
						{ signature: [{ id: 'id-1', name: 'first' }] },
						{ signature: [{ id: 'id-2', name: 'second' }] }
					]
				}
			}
		};

		expect(getCreatedSignatureId(response, 'second')).toBe('id-2');
		expect(getCreatedSignatureId(response, 'missing')).toBeUndefined();
		expect(getCreatedSignatureId({ Body: { BatchResponse: {} } }, 'second')).toBeUndefined();
	});
});
