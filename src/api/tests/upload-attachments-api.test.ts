/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';

import { createAPIInterceptor } from '@test-utils/network/msw/create-api-interceptor';
import { uploadAttachmentApi } from 'api/upload-attachments-api';

const file = new File(['content'], 'myfile.txt', { type: 'text/plain' });

const uploadAndGetFailure = async (response: HttpResponse<any>): Promise<unknown> => {
	createAPIInterceptor('post', '/service/upload', response);
	const onUploadError = vi.fn();
	uploadAttachmentApi(file, { onUploadError });
	await waitFor(() => expect(onUploadError).toHaveBeenCalledTimes(1));
	return onUploadError.mock.calls[0][3];
};

describe('uploadAttachmentApi', () => {
	describe('when the upload fails', () => {
		it.each([413, 403, 401, 500])(
			'reports the status %d declared in the body of the response',
			async (status) => {
				const info = await uploadAndGetFailure(HttpResponse.text(`${status},'null'\n`));
				expect(info).toEqual({ uploadStatus: status });
			}
		);

		it('reports the status and the fault code of a rejected request', async () => {
			const info = await uploadAndGetFailure(
				new HttpResponse(null, {
					status: 500,
					headers: { 'X-Zimbra-Fault-Code': 'service.AUTH_EXPIRED' }
				})
			);
			expect(info).toEqual({
				httpStatus: 500,
				faultCode: 'service.AUTH_EXPIRED',
				isNetworkError: false
			});
		});

		it('reports that the server cannot be reached when there is no response', async () => {
			const info = await uploadAndGetFailure(HttpResponse.error());
			expect(info).toEqual({
				httpStatus: undefined,
				faultCode: undefined,
				isNetworkError: true
			});
		});
	});
});
