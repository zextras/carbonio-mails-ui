/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { TFunction } from 'i18next';

import { FilesUploadError } from 'api/errors/files-upload-error';
import { TIMEOUTS } from 'constants/index';
import { withItalianFallback } from 'helpers/compose-errors-italian';
import { UnsavedAttachment } from 'types/attachments';

export type SnackbarErrorProps = {
	message: string;
	timeout: number;
};

export type ComposeErrorAttachments = Array<Pick<UnsavedAttachment, 'aid' | 'filename'>>;

type FaultArgument = { n?: string; _content?: string };

/**
 * Details of an upload which has failed, as far as the upload API could tell.
 */
export type UploadErrorInfo = {
	/**
	 * Status declared in the body of the upload response (`<status>,'null'`).
	 * The upload servlet always answers with HTTP 200 and reports its own
	 * errors in the body
	 */
	uploadStatus?: number;
	/** Real HTTP status of the response, when the request has been rejected */
	httpStatus?: number;
	/** Code of the fault reported by the server in the `X-Zimbra-Fault-Code` header */
	faultCode?: string;
	/** True when no response has been received at all */
	isNetworkError?: boolean;
};

type FaultResponse = {
	Fault?: {
		Detail?: { Error?: { Code?: string; a?: Array<FaultArgument> } };
		Reason?: { Text?: string };
	};
};

/** The error thrown by Apollo when the Files service answers a GraphQL request with errors */
type ApolloLikeError = {
	graphQLErrors?: Array<{ extensions?: { errorCode?: string } }>;
	networkError?: { statusCode?: number };
};

const isNetworkFailure = (error: unknown): boolean => {
	if (typeof navigator !== 'undefined' && navigator.onLine === false) {
		return true;
	}
	// `fetch` rejects with a TypeError whose message depends on the browser
	// ("Failed to fetch" on Chrome, "NetworkError when attempting to fetch
	// resource." on Firefox, "Load failed" on Safari). Other TypeErrors are
	// programming errors, which must not be reported as network problems
	return (
		error instanceof Error &&
		/(?:^|:\s)(?:Failed to fetch|NetworkError[^:]*|Load failed|Network request failed)\.?$/i.test(
			error.message
		)
	);
};

const sessionExpiredMessage = (t: TFunction): string =>
	t('error.session_expired', 'Your session has expired. Please log in again');

/**
 * Describes the failures which the server reports with the generic
 * `service.FAILURE` code: the only way to tell them apart is the reason text.
 */
const getServiceFailureMessage = (reason: string, t: TFunction): string | undefined => {
	if (/quota service unavailable/i.test(reason)) {
		return t(
			'error.quota_service_unavailable',
			'The storage quota service is temporarily unavailable. Please try again in a few moments'
		);
	}
	if (/Delete failed/i.test(reason)) {
		return t(
			'error.quota_update_failed',
			'The draft could not be updated because the storage quota service failed. Please try again in a few moments'
		);
	}
	if (/No SMTP hosts available|Unable to get SMTP session/i.test(reason)) {
		return t(
			'error.mail_server_unreachable',
			'The mail server is temporarily unreachable. Please try again in a few moments'
		);
	}
	if (/ClamAV.*size limit/i.test(reason)) {
		return t(
			'error.attachment_too_large_to_scan',
			'An attachment is too large to be checked for viruses. Remove it and try again'
		);
	}
	if (/LockFailedException/i.test(reason)) {
		return t('error.mailbox_busy', 'The mailbox is busy. Please try again in a few moments');
	}
	if (/IOException while saving draft|Incoming blob not found/i.test(reason)) {
		return t(
			'error.storage_unavailable',
			'The message could not be saved because of a storage error. Please try again later or contact your administrator'
		);
	}
	return undefined;
};

const getFaultMessage = (
	error: unknown,
	t: TFunction,
	attachments: ComposeErrorAttachments
): string | undefined => {
	const fault = (error as FaultResponse | undefined)?.Fault;
	const code = fault?.Detail?.Error?.Code;
	const reason = fault?.Reason?.Text ?? '';

	switch (code) {
		case 'mail.QUOTA_EXCEEDED':
			return t(
				'error.quota_exceeded',
				'Your mailbox has exceeded its storage quota. Free up some space and try again'
			);
		case 'mail.SEND_FAILURE':
			return t(
				'error.send_failure',
				'The mail server could not deliver the message. Please try again later or contact your administrator'
			);
		case 'mail.TRY_AGAIN':
			return t(
				'error.mail_server_unreachable',
				'The mail server is temporarily unreachable. Please try again in a few moments'
			);
		case 'mail.NO_SUCH_UPLOAD': {
			// The fault only carries the id of the upload (the aid of the attachment), not its name
			const uploadId = fault?.Detail?.Error?.a?.find(
				(argument) => argument?.n === 'uploadId'
			)?._content;
			const name = uploadId
				? attachments.find((attachment) => attachment.aid === uploadId)?.filename
				: undefined;
			return name
				? t('error.attachment_expired_named', {
						defaultValue:
							'The attachment "{{name}}" is no longer available on the server. Remove it and attach it again',
						name
					})
				: t(
						'error.attachment_expired',
						'An attachment is no longer available on the server. Remove it and attach it again'
					);
		}
		case 'mail.UPLOAD_REJECTED': {
			const name = fault?.Detail?.Error?.a?.find((argument) => argument?.n === 'name')?._content;
			return name
				? t('error.attachment_rejected_named', {
						defaultValue: 'The attachment "{{name}}" was rejected by the security check',
						name
					})
				: t('error.attachment_rejected', 'An attachment was rejected by the security check');
		}
		case 'mail.SCAN_ERROR':
			return t(
				'error.attachment_scan_error',
				'The attachments could not be checked for viruses. Please try again later'
			);
		case 'mail.UPLOAD_TOO_LARGE':
			return t('error.attachment_too_large', 'An attachment exceeds the maximum allowed size');
		case 'mail.NO_SUCH_MSG':
			return t(
				'error.draft_not_found',
				'The draft or one of its attachments no longer exists. It may have been deleted or moved'
			);
		case 'mail.NO_SUCH_PART':
		case 'mail.NO_SUCH_ITEM':
			return t(
				'error.attachment_part_not_found',
				'An attachment is no longer available in the original message'
			);
		case 'mail.IMMUTABLE_OBJECT':
			return t(
				'error.draft_immutable',
				'This message can no longer be modified: it has probably already been sent'
			);
		case 'mail.NO_SUCH_BLOB':
			return t(
				'error.storage_read_failure',
				'The content of the message could not be read from the storage. Please try again later or contact your administrator'
			);
		case 'service.PERM_DENIED':
		case 'mail.CANNOT_CONTAIN':
			return t(
				'error.permission_denied',
				'You do not have the permission to perform this operation'
			);
		case 'service.AUTH_REQUIRED':
		case 'service.AUTH_EXPIRED':
			return sessionExpiredMessage(t);
		case 'mail.MAINTENANCE':
		case 'service.TEMPORARILY_UNAVAILABLE':
			return t(
				'error.mailbox_unavailable',
				'The mailbox is temporarily unavailable. Please try again later'
			);
		case 'service.RESOURCE_UNREACHABLE':
		case 'service.PROXY_ERROR':
			return t(
				'error.resource_unreachable',
				'A server needed to complete the operation is unreachable. Please try again later'
			);
		case 'service.INVALID_REQUEST':
			// The request body is over the limit the server accepts for a SOAP request
			return /exceeded limit/i.test(reason)
				? t(
						'error.message_too_big',
						'The message is too large: it exceeds the maximum allowed size. Remove some attachments or images and try again'
					)
				: undefined;
		case 'service.FAILURE':
			return getServiceFailureMessage(reason, t);
		default:
			return undefined;
	}
};

const getThrownErrorMessage = (error: unknown, t: TFunction): string | undefined => {
	if (isNetworkFailure(error)) {
		return t('error.network', 'Unable to reach the server. Check your connection and try again');
	}
	// The SOAP client parses every response as JSON: a reply generated by a proxy or
	// by a server filter (e.g. 502, 503, 504) is not JSON and makes the parsing fail
	if (error instanceof SyntaxError) {
		return t(
			'error.unexpected_response',
			'The server sent an unexpected response. Please try again in a few moments'
		);
	}
	return undefined;
};

/**
 * Returns the message (and its visibility time) to show to the user when a
 * draft save or a message send fails.
 *
 * @param error either the response of the server, which contains a SOAP fault, or
 * the error thrown by the request (network failure, response which is not valid JSON)
 * @param translate
 * @param attachments the unsaved attachments of the editor: the faults which refer to an
 * upload by its id are explained with the name of the file
 */
export function getComposeErrorSnackbarProps(
	error: unknown,
	translate: TFunction,
	attachments: ComposeErrorAttachments = []
): SnackbarErrorProps {
	const t = withItalianFallback(translate);
	const fault = (error as FaultResponse | undefined)?.Fault;
	const code = fault?.Detail?.Error?.Code;

	if (code === 'mail.SEND_ABORTED_ADDRESS_FAILURE') {
		const invalidAddresses = (fault?.Detail?.Error?.a ?? [])
			.map((argument) => argument?._content)
			.filter((content): content is string => !!content);

		return {
			message:
				invalidAddresses.length > 1
					? t('error.invalid_recipients', {
							defaultValue:
								'The recipient addresses "{{invalidAddresses}}" do not exist or are invalid',
							invalidAddresses: invalidAddresses.join('", "')
						})
					: t('error.invalid_recipient', {
							defaultValue:
								'The recipient address "{{invalidAddress}}" does not exist or is invalid',
							invalidAddress: invalidAddresses[0] ?? ''
						}),
			timeout: TIMEOUTS.INVALID_EMAIL_RECIPIENT_TIMEOUT
		};
	}

	if (code === 'mail.MESSAGE_TOO_BIG') {
		return {
			message: t(
				'error.message_too_big',
				'The message is too large: it exceeds the maximum allowed size. Remove some attachments or images and try again'
			),
			timeout: TIMEOUTS.SNACKBAR_DEFAULT_TIMEOUT
		};
	}

	const message = code ? getFaultMessage(error, t, attachments) : getThrownErrorMessage(error, t);
	if (message) {
		return { message, timeout: TIMEOUTS.COMPOSE_ERROR_TIMEOUT };
	}

	return {
		message: t('label.error_try_again', 'Something went wrong, please try again'),
		timeout: TIMEOUTS.SNACKBAR_DEFAULT_TIMEOUT
	};
}

/**
 * Returns the message to show to the user when the upload of an attachment fails.
 * The reason is told only when the server (or the proxy) gave a hint about it.
 */
export function getUploadErrorMessage(
	fileName: string,
	translate: TFunction,
	info?: UploadErrorInfo
): string {
	const t = withItalianFallback(translate);
	const { uploadStatus, httpStatus, faultCode, isNetworkError } = info ?? {};

	if (uploadStatus === 413 || httpStatus === 413) {
		return t('error.upload_file_too_large', {
			defaultValue: 'The file "{{filename}}" is too large to be uploaded',
			filename: fileName
		});
	}
	if (uploadStatus === 403) {
		return t('error.upload_file_type_not_allowed', {
			defaultValue: 'The file "{{filename}}" cannot be uploaded: this type of file is not allowed',
			filename: fileName
		});
	}
	if (
		uploadStatus === 401 ||
		httpStatus === 401 ||
		faultCode === 'service.AUTH_EXPIRED' ||
		faultCode === 'service.AUTH_REQUIRED'
	) {
		return sessionExpiredMessage(t);
	}
	if (
		uploadStatus === 500 ||
		(httpStatus !== undefined && httpStatus >= 500) ||
		faultCode === 'mail.MAINTENANCE'
	) {
		return t('error.upload_server_unavailable', {
			defaultValue:
				'Upload failed for the file "{{filename}}" because the server is not available. Please try again later',
			filename: fileName
		});
	}
	if (isNetworkError) {
		return t('error.upload_network_error', {
			defaultValue:
				'Upload failed for the file "{{filename}}": unable to reach the server. Check your connection and try again',
			filename: fileName
		});
	}

	return t('label.errors.upload_failed_generic', {
		filename: fileName,
		defaultValue: 'Upload failed for the file "{{filename}}"'
	});
}

/**
 * Returns the message to show to the user when a file could not be turned into
 * a smartlink: either the upload to Files or the creation of the public link failed.
 *
 * @param error the error thrown by the upload to Files or by the `get-link` integration
 * (an Apollo error, which carries the GraphQL errors of the Files service)
 */
export function getSmartlinkErrorMessage(error: unknown, translate: TFunction): string {
	const t = withItalianFallback(translate);
	if (error instanceof FilesUploadError) {
		switch (true) {
			case error.status === 401:
				return sessionExpiredMessage(t);
			case error.status === 403:
				return t(
					'error.files_not_allowed',
					'You are not allowed to use Files. Please contact your administrator'
				);
			case error.status === 404:
				return t(
					'error.files_destination_not_found',
					'The file cannot be uploaded to Files: the destination folder is not available'
				);
			case error.status === 413:
				return t('error.files_upload_too_large', {
					defaultValue: 'The file "{{filename}}" is too large to be uploaded to Files',
					filename: error.fileName
				});
			case error.status === 422 && /over quota/i.test(error.body):
				return t(
					'error.files_quota_exceeded',
					'Your storage quota is full. Free up some space and try again'
				);
			case error.status === 422 || error.status === 424 || error.status >= 500:
				return t(
					'error.files_unavailable',
					'The Files service is temporarily unavailable. Please try again later'
				);
			default:
				break;
		}
	}

	const apolloError = error as ApolloLikeError | undefined;
	switch (apolloError?.graphQLErrors?.[0]?.extensions?.errorCode) {
		case 'NODE_WRITE_ERROR':
			return t(
				'error.files_link_not_allowed',
				'The public link cannot be created: the file no longer exists or you do not have the permission to share it'
			);
		case 'LINK_LIMIT_EXCEEDED':
			return t(
				'error.files_link_limit_exceeded',
				'The maximum number of public links for this file has been reached'
			);
		case 'UNAUTHENTICATED':
			return sessionExpiredMessage(t);
		default:
			break;
	}

	if (apolloError?.networkError?.statusCode === 401) {
		return sessionExpiredMessage(t);
	}

	if (isNetworkFailure(error)) {
		return t('error.network', 'Unable to reach the server. Check your connection and try again');
	}

	return t('label.error_try_again', 'Something went wrong, please try again');
}
