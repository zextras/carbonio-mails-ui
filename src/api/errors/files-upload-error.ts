/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * Thrown when the Files service answers an upload with a non-successful HTTP
 * status. The Files service replies with a plain text body, which is kept so
 * that callers can tell apart different causes of the same status (e.g. the
 * 422 for an over quota account and the one for a storage failure).
 */
export class FilesUploadError extends Error {
	public readonly status: number;

	public readonly body: string;

	public readonly fileName: string;

	constructor({ status, body, fileName }: { status: number; body: string; fileName: string }) {
		super(`File upload failed: HTTP ${status}`);
		this.name = 'FilesUploadError';
		this.status = status;
		this.body = body;
		this.fileName = fileName;
	}
}
