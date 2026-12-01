/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { t } from '@zextras/carbonio-shell-ui';
import type { TFunction } from 'i18next';

import { FilesUploadError } from 'api/errors/files-upload-error';
import { TIMEOUTS } from 'constants/index';
import * as composeErrors from 'helpers/compose-errors';
import type { SnackbarErrorProps, UploadErrorInfo } from 'helpers/compose-errors';

// The mocked translation function of the shell returns the key of the message
const translate = t as unknown as TFunction;
const getComposeErrorSnackbarProps = (error: unknown): SnackbarErrorProps =>
	composeErrors.getComposeErrorSnackbarProps(error, translate);
const getUploadErrorMessage = (fileName: string, info?: UploadErrorInfo): string =>
	composeErrors.getUploadErrorMessage(fileName, translate, info);
const getSmartlinkErrorMessage = (error?: unknown): string =>
	composeErrors.getSmartlinkErrorMessage(error, translate);

const fault = (
	code: string,
	reason?: string,
	args?: Array<{ n: string; _content: string }>
): { Fault: unknown } => ({
	Fault: {
		Detail: { Error: { Code: code, a: args } },
		Reason: { Text: reason ?? '' }
	}
});

describe('getComposeErrorSnackbarProps', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	describe('server faults', () => {
		it.each([
			['mail.QUOTA_EXCEEDED', '', 'error.quota_exceeded'],
			['mail.SEND_FAILURE', 'SMTP server reported: MESSAGE_NOT_DELIVERED', 'error.send_failure'],
			['mail.TRY_AGAIN', '', 'error.mail_server_unreachable'],
			['mail.NO_SUCH_UPLOAD', '', 'error.attachment_expired'],
			['mail.SCAN_ERROR', '', 'error.attachment_scan_error'],
			['mail.UPLOAD_TOO_LARGE', '', 'error.attachment_too_large'],
			['mail.NO_SUCH_MSG', '', 'error.draft_not_found'],
			['mail.NO_SUCH_PART', '', 'error.attachment_part_not_found'],
			['mail.IMMUTABLE_OBJECT', '', 'error.draft_immutable'],
			['mail.NO_SUCH_BLOB', '', 'error.storage_read_failure'],
			['service.PERM_DENIED', '', 'error.permission_denied'],
			['service.AUTH_EXPIRED', '', 'error.session_expired'],
			['mail.MAINTENANCE', '', 'error.mailbox_unavailable'],
			['service.RESOURCE_UNREACHABLE', '', 'error.resource_unreachable']
		])('tells the user what happened when the server answers with %s', (code, reason, message) => {
			expect(getComposeErrorSnackbarProps(fault(code, reason))).toEqual({
				message,
				timeout: TIMEOUTS.COMPOSE_ERROR_TIMEOUT
			});
		});

		it.each([
			[
				'the quota service cannot be reached',
				'quota service unavailable: carbonio-storages is registered but not reachable',
				'error.quota_service_unavailable'
			],
			['the quota bookkeeping fails', 'system failure: Delete failed', 'error.quota_update_failed'],
			[
				'no SMTP server is available',
				'Unable to get SMTP session: No SMTP hosts available',
				'error.mail_server_unreachable'
			],
			[
				'the antivirus cannot scan an attachment because of its size',
				'system failure: ClamAV daemon size limit exceeded',
				'error.attachment_too_large_to_scan'
			],
			[
				'the mailbox cannot be locked',
				'system failure: com.zimbra.cs.mailbox.MailboxLock$LockFailedException: timeout',
				'error.mailbox_busy'
			],
			['the draft cannot be stored', 'IOException while saving draft', 'error.storage_unavailable']
		])('tells apart the generic service failure when %s', (_description, reason, message) => {
			expect(getComposeErrorSnackbarProps(fault('service.FAILURE', reason))).toEqual({
				message,
				timeout: TIMEOUTS.COMPOSE_ERROR_TIMEOUT
			});
		});

		it('keeps the generic message for a service failure it does not know', () => {
			expect(
				getComposeErrorSnackbarProps(fault('service.FAILURE', 'system failure: something else'))
			).toEqual({
				message: 'label.error_try_again',
				timeout: TIMEOUTS.SNACKBAR_DEFAULT_TIMEOUT
			});
		});

		it('tells that the message is too large when the request exceeds the server limit', () => {
			const result = getComposeErrorSnackbarProps(
				fault('service.INVALID_REQUEST', 'Request 20000000 bytes exceeded limit 15360000')
			);
			expect(result.message).toBe('error.message_too_big');
		});

		it('keeps the generic message for an invalid request that is not about the size', () => {
			const result = getComposeErrorSnackbarProps(
				fault('service.INVALID_REQUEST', 'invalid upload ID: no aid found')
			);
			expect(result.message).toBe('label.error_try_again');
		});

		it('names the attachment which has been rejected when the server tells which one', () => {
			getComposeErrorSnackbarProps(
				fault('mail.UPLOAD_REJECTED', '', [{ n: 'name', _content: 'invoice.pdf' }])
			);
			expect(t).toHaveBeenCalledWith('error.attachment_rejected_named', {
				defaultValue: 'The attachment "{{name}}" was rejected by the security check',
				name: 'invoice.pdf'
			});
		});

		describe('expired upload', () => {
			const attachments = [
				{ aid: 'server:aid-1', filename: 'report.pdf' },
				{ aid: 'server:aid-2', filename: 'photo.png' }
			];

			it('names the attachment whose upload the server did not find', () => {
				composeErrors.getComposeErrorSnackbarProps(
					fault('mail.NO_SUCH_UPLOAD', 'upload not found: server:aid-2', [
						{ n: 'uploadId', _content: 'server:aid-2' }
					]),
					translate,
					attachments
				);
				expect(t).toHaveBeenCalledWith('error.attachment_expired_named', {
					defaultValue:
						'The attachment "{{name}}" is no longer available on the server. Remove it and attach it again',
					name: 'photo.png'
				});
			});

			it('keeps the generic message when the upload does not belong to a known attachment', () => {
				const result = composeErrors.getComposeErrorSnackbarProps(
					fault('mail.NO_SUCH_UPLOAD', '', [{ n: 'uploadId', _content: 'server:other' }]),
					translate,
					attachments
				);
				expect(result.message).toBe('error.attachment_expired');
			});
		});

		it('keeps the generic message for a fault it does not know', () => {
			expect(getComposeErrorSnackbarProps(fault('some.other.error'))).toEqual({
				message: 'label.error_try_again',
				timeout: TIMEOUTS.SNACKBAR_DEFAULT_TIMEOUT
			});
		});
	});

	describe('recipients and size', () => {
		it('tells the message is too large when the server refuses it for its size', () => {
			const result = getComposeErrorSnackbarProps(
				fault('mail.MESSAGE_TOO_BIG', '', [{ n: 'maxSize', _content: '10485760' }])
			);
			expect(result).toEqual({
				message: 'error.message_too_big',
				timeout: TIMEOUTS.SNACKBAR_DEFAULT_TIMEOUT
			});
		});

		it('tells the recipient is invalid, with the specific timeout', () => {
			const result = getComposeErrorSnackbarProps(
				fault('mail.SEND_ABORTED_ADDRESS_FAILURE', '', [
					{ n: 'invalid', _content: 'abc@demo.zextras.io' }
				])
			);
			expect(t).toHaveBeenCalledWith('error.invalid_recipient', {
				defaultValue: 'The recipient address "{{invalidAddress}}" does not exist or is invalid',
				invalidAddress: 'abc@demo.zextras.io'
			});
			expect(result).toEqual({
				message: 'error.invalid_recipient',
				timeout: TIMEOUTS.INVALID_EMAIL_RECIPIENT_TIMEOUT
			});
		});

		it('reports all the invalid recipients when there is more than one', () => {
			const result = getComposeErrorSnackbarProps(
				fault('mail.SEND_ABORTED_ADDRESS_FAILURE', '', [
					{ n: 'invalid', _content: 'abc@demo.zextras.io' },
					{ n: 'invalid', _content: 'def@demo.zextras.io' }
				])
			);
			expect(t).toHaveBeenCalledWith('error.invalid_recipients', {
				defaultValue: 'The recipient addresses "{{invalidAddresses}}" do not exist or are invalid',
				invalidAddresses: 'abc@demo.zextras.io", "def@demo.zextras.io'
			});
			expect(result.timeout).toBe(TIMEOUTS.INVALID_EMAIL_RECIPIENT_TIMEOUT);
		});
	});

	describe('errors thrown by the request', () => {
		it.each(['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed'])(
			'recognizes the network failure reported by the browser as "%s"',
			(message) => {
				expect(getComposeErrorSnackbarProps(new TypeError(message)).message).toBe('error.network');
			}
		);

		it('does not mistake an error about a failed upload for a network failure', () => {
			expect(
				getComposeErrorSnackbarProps(new Error('File upload failed: no valid nodeId returned'))
					.message
			).toBe('label.error_try_again');
		});

		it('tells the network is not reachable when the request cannot be sent', () => {
			const result = getComposeErrorSnackbarProps(new TypeError('Failed to fetch'));
			expect(result).toEqual({
				message: 'error.network',
				timeout: TIMEOUTS.COMPOSE_ERROR_TIMEOUT
			});
		});

		it('tells the response is unexpected when the server does not answer with JSON', () => {
			const result = getComposeErrorSnackbarProps(
				new SyntaxError('Unexpected token \'<\', "<html>" is not valid JSON')
			);
			expect(result).toEqual({
				message: 'error.unexpected_response',
				timeout: TIMEOUTS.COMPOSE_ERROR_TIMEOUT
			});
		});

		it('does not blame the network for an error of the application', () => {
			const result = getComposeErrorSnackbarProps(
				new TypeError('Cannot read properties of undefined')
			);
			expect(result.message).toBe('label.error_try_again');
		});

		it('keeps the generic message for an unknown error', () => {
			expect(getComposeErrorSnackbarProps({})).toEqual({
				message: 'label.error_try_again',
				timeout: TIMEOUTS.SNACKBAR_DEFAULT_TIMEOUT
			});
			expect(getComposeErrorSnackbarProps(undefined).message).toBe('label.error_try_again');
		});
	});
});

describe('getUploadErrorMessage', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it.each([
		['the body declares 413', { uploadStatus: 413 }, 'error.upload_file_too_large'],
		['the proxy answers 413', { httpStatus: 413 }, 'error.upload_file_too_large'],
		['the body declares 403', { uploadStatus: 403 }, 'error.upload_file_type_not_allowed'],
		['the body declares 401', { uploadStatus: 401 }, 'error.session_expired'],
		['the session is expired', { faultCode: 'service.AUTH_EXPIRED' }, 'error.session_expired'],
		['the body declares 500', { uploadStatus: 500 }, 'error.upload_server_unavailable'],
		['the proxy answers 504', { httpStatus: 504 }, 'error.upload_server_unavailable'],
		[
			'the mailbox is in maintenance',
			{ faultCode: 'mail.MAINTENANCE' },
			'error.upload_server_unavailable'
		],
		['the server cannot be reached', { isNetworkError: true }, 'error.upload_network_error'],
		['the reason is unknown', {}, 'label.errors.upload_failed_generic']
	])('uses the right message when %s', (_description, info, message) => {
		expect(getUploadErrorMessage('report.pdf', info)).toBe(message);
	});

	it('names the file which failed', () => {
		getUploadErrorMessage('report.pdf', { uploadStatus: 413 });
		expect(t).toHaveBeenCalledWith('error.upload_file_too_large', {
			defaultValue: 'The file "{{filename}}" is too large to be uploaded',
			filename: 'report.pdf'
		});
	});

	it('uses the generic message when no details are available', () => {
		expect(getUploadErrorMessage('report.pdf')).toBe('label.errors.upload_failed_generic');
	});
});

describe('getSmartlinkErrorMessage', () => {
	const filesError = (status: number, body = ''): FilesUploadError =>
		new FilesUploadError({ status, body, fileName: 'big.iso' });

	it.each([
		['the session is not valid', filesError(401), 'error.session_expired'],
		['Files is not enabled for the user', filesError(403), 'error.files_not_allowed'],
		[
			'the destination folder is not available',
			filesError(404),
			'error.files_destination_not_found'
		],
		['the file is too large', filesError(413), 'error.files_upload_too_large'],
		[
			'the account is over quota',
			filesError(422, 'account is in over quota'),
			'error.files_quota_exceeded'
		],
		[
			'the storage fails with 422',
			filesError(422, 'Storages failed: unable to upload node'),
			'error.files_unavailable'
		],
		['the storage times out', filesError(424), 'error.files_unavailable'],
		['the service is saturated', filesError(503), 'error.files_unavailable'],
		['the service fails', filesError(500), 'error.files_unavailable']
	])('uses the right message when %s', (_description, error, message) => {
		expect(getSmartlinkErrorMessage(error)).toBe(message);
	});

	it.each([
		['NODE_WRITE_ERROR', 'error.files_link_not_allowed'],
		['LINK_LIMIT_EXCEEDED', 'error.files_link_limit_exceeded'],
		['UNAUTHENTICATED', 'error.session_expired']
	])('uses the right message when the link creation fails with %s', (errorCode, message) => {
		const error = Object.assign(new Error('GraphQL error'), {
			graphQLErrors: [{ extensions: { errorCode } }]
		});
		expect(getSmartlinkErrorMessage(error)).toBe(message);
	});

	it('tells the network is not reachable when the upload cannot be sent', () => {
		expect(getSmartlinkErrorMessage(new Error('File upload failed: Failed to fetch'))).toBe(
			'error.network'
		);
	});

	it('uses the generic message for an unknown error', () => {
		expect(getSmartlinkErrorMessage(new Error('Public link creation failed'))).toBe(
			'label.error_try_again'
		);
		expect(getSmartlinkErrorMessage()).toBe('label.error_try_again');
	});
});
