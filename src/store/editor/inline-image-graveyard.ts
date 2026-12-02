/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { removeAngleBrackets } from 'commons/content-id-utils';
import { SavedAttachment } from 'types/attachments';
import { MailsEditorV2 } from 'types/editor';

/**
 * The bytes of the inline images deleted from a composer body, so that Ctrl+Z can bring them back.
 *
 * Deleting an image takes its attachment out of the editor, and the next draft save takes it out
 * of the draft on the server too: the message is rewritten in place and the parts are renumbered,
 * so neither the old download url nor the upload id can be used to get the image back. The undo
 * history of the body only knows the node, therefore the bytes are kept here, until the editor
 * is closed, and uploaded again as a new inline attachment when the node comes back.
 *
 * Two kinds of entries:
 * - pending: the file of an upload which the draft has not persisted yet. Once the draft holds
 *   the image the server has it, so the entry is dropped (it is downloaded if it gets deleted);
 * - buried: the image has been deleted. The file is either known or being downloaded.
 */
type BuriedImage = {
	size: number;
	image: File | Promise<File | undefined>;
};

/** Upper bound of the bytes kept for the deleted images of an editor, oldest ones go first. */
export const MAX_BURIED_BYTES = 20 * 1024 * 1024;

const pendingFiles = new Map<MailsEditorV2['id'], Map<string, File>>();
const buriedImages = new Map<MailsEditorV2['id'], Map<string, BuriedImage>>();

/** `cid:abc`, `<abc>` and `abc` are the same image. */
const toKey = (cidOrContentId: string): string =>
	removeAngleBrackets(cidOrContentId.replace(/^cid:/i, ''));

const getOrCreate = <T>(
	registry: Map<MailsEditorV2['id'], Map<string, T>>,
	editorId: MailsEditorV2['id']
): Map<string, T> => {
	let entries = registry.get(editorId);
	if (!entries) {
		entries = new Map();
		registry.set(editorId, entries);
	}
	return entries;
};

/** Keeps the file of an inline upload until the draft has persisted it. */
export const rememberPendingInlineImage = (
	editorId: MailsEditorV2['id'],
	contentId: string,
	file: File
): void => {
	getOrCreate(pendingFiles, editorId).set(toKey(contentId), file);
};

/** The file of an upload not persisted yet, if it is known. */
export const getPendingInlineImage = (
	editorId: MailsEditorV2['id'],
	cidOrContentId: string
): File | undefined => pendingFiles.get(editorId)?.get(toKey(cidOrContentId));

/** The draft holds these inline images now: the server has them, no need to keep the files. */
export const forgetPersistedInlineImages = (
	editorId: MailsEditorV2['id'],
	savedAttachments: Array<Pick<SavedAttachment, 'isInline' | 'contentId'>>
): void => {
	const pending = pendingFiles.get(editorId);
	if (!pending) {
		return;
	}
	savedAttachments.forEach(({ isInline, contentId }) => {
		if (isInline && contentId) {
			pending.delete(toKey(contentId));
		}
	});
	if (pending.size === 0) {
		pendingFiles.delete(editorId);
	}
};

const buriedBytes = (entries: Map<string, BuriedImage>): number =>
	Array.from(entries.values()).reduce((total, { size }) => total + size, 0);

/**
 * Whether an image of the given size can be kept: the ones which would not fit the
 * limit are not worth downloading, nobody could get them back anyway.
 */
export const canBuryInlineImage = (size: number): boolean => size <= MAX_BURIED_BYTES;

/**
 * Keeps a deleted image so that it can be restored. `image` may be a download still in
 * progress. The oldest entries are dropped when the editor holds more than {@link MAX_BURIED_BYTES}.
 */
export const buryInlineImage = (
	editorId: MailsEditorV2['id'],
	cidOrContentId: string,
	image: BuriedImage['image'],
	size: number
): void => {
	if (!canBuryInlineImage(size)) {
		return;
	}
	const entries = getOrCreate(buriedImages, editorId);
	const key = toKey(cidOrContentId);
	// Map keeps the insertion order: buried again means the newest
	entries.delete(key);
	entries.set(key, { image, size });
	// at least the image just buried stays
	while (buriedBytes(entries) > MAX_BURIED_BYTES && entries.size > 1) {
		const oldest = entries.keys().next().value;
		if (oldest === undefined) {
			break;
		}
		entries.delete(oldest);
	}
};

export const isInlineImageBuried = (
	editorId: MailsEditorV2['id'],
	cidOrContentId: string
): boolean => buriedImages.get(editorId)?.has(toKey(cidOrContentId)) ?? false;

/**
 * The file of a deleted image. It stays buried: the history of the body can bring the node back
 * more than once, and every time the image has to be uploaded again.
 * Resolves `undefined` when the image is not buried or could not be downloaded.
 */
export const getBuriedInlineImage = async (
	editorId: MailsEditorV2['id'],
	cidOrContentId: string
): Promise<File | undefined> => buriedImages.get(editorId)?.get(toKey(cidOrContentId))?.image;

/** The editor is gone: nothing can be undone any more. */
export const clearInlineImages = (editorId: MailsEditorV2['id']): void => {
	pendingFiles.delete(editorId);
	buriedImages.delete(editorId);
};
