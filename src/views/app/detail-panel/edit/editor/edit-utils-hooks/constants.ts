/*
 * SPDX-FileCopyrightText: 2025 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

/**
 * Ratio between the size of a message part encoded in base64 and the size of the file it carries.
 * The server (like any MTA) encodes 57 bytes into a line of 76 characters plus CRLF, which is 78 bytes:
 * 78 / 57 ≈ 1.368 (measured on a 405264 bytes attachment: message size / file size = 1.372, the
 * extra 0.004 being the headers and the body, which are already part of the editor size).
 */
export const BASE_64_CONVERSION_RATE = 78 / 57;

export const EDITOR_ADD_ATTACHMENT_PROVIDER_TYPE = 'mails-editor-add-attachment-provider';
