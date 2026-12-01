/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { areContentIdsEqual } from 'commons/content-id-utils';
import { SavedAttachment, UnsavedAttachment } from 'types/attachments';
import { MailsEditorV2 } from 'types/editor';

export type EditorAttachments = Pick<MailsEditorV2, 'savedAttachments' | 'unsavedAttachments'>;

const getUnsavedAttachmentKey = (attachment: UnsavedAttachment): string => {
	if (attachment.uploadId) {
		return `upload:${attachment.uploadId}`;
	}
	if (attachment.aid) {
		return `aid:${attachment.aid}`;
	}
	if (attachment.mid) {
		return `mid:${attachment.mid}`;
	}
	return `file:${attachment.filename}:${attachment.size}`;
};

type AttachmentDescriptor = Pick<
	SavedAttachment | UnsavedAttachment,
	'filename' | 'size' | 'contentId' | 'isInline'
>;

/**
 * Removes from the given saved attachments the one that best matches the descriptor.
 *
 * The part names cannot be used for the matching: the server rebuilds the whole message at
 * every save, putting the newly uploaded files before the ones already attached, so the
 * part names are renumbered. The content id of an inline attachment is stable (the server
 * keeps it), so it identifies the attachment: several pasted images share the same file
 * name and may share the size too.
 * For the other attachments the sizes cannot be compared strictly, because the client knows
 * the size of the file while the server reports the size of the decoded part. The file name
 * is therefore the key and the closest size breaks the ties.
 */
const removeBestMatch = (
	attachments: Array<SavedAttachment>,
	descriptor: AttachmentDescriptor
): void => {
	const { contentId } = descriptor;
	if (descriptor.isInline && contentId) {
		const index = attachments.findIndex(
			(attachment) =>
				attachment.isInline &&
				!!attachment.contentId &&
				areContentIdsEqual(attachment.contentId, contentId)
		);
		if (index >= 0) {
			attachments.splice(index, 1);
			return;
		}
	}
	let bestIndex = -1;
	let bestDistance = Infinity;
	attachments.forEach((attachment, index) => {
		if (attachment.filename !== descriptor.filename) {
			return;
		}
		const distance = Math.abs(attachment.size - descriptor.size);
		if (distance < bestDistance) {
			bestIndex = index;
			bestDistance = distance;
		}
	});
	if (bestIndex >= 0) {
		attachments.splice(bestIndex, 1);
	}
};

/**
 * Computes the attachments of an editor once a draft save has completed.
 *
 * The response of a save describes the message as it was when the request was built, but
 * the user may have changed the attachments while the request was in flight. Overwriting
 * the editor with the response would resurrect the attachments removed in the meantime and
 * drop the ones added in the meantime.
 *
 * @param sent - the attachments of the editor when the request was built
 * @param current - the attachments of the editor right now
 * @param saved - the attachments of the message returned by the server
 * @returns
 * - the saved attachments, which are the ones returned by the server except for those
 *   removed from the editor after the request was built. They are still on the server
 *   until the next save, which will not include them
 * - the unsaved attachments, which are the ones added after the request was built. The
 *   others have been consumed by the server (an upload can be used only once) and are
 *   now part of the saved ones
 */
export const reconcileAttachmentsAfterSave = ({
	sent,
	current,
	saved
}: {
	sent: EditorAttachments;
	current: EditorAttachments;
	saved: Array<SavedAttachment>;
}): EditorAttachments => {
	const sentUnsavedKeys = new Set(sent.unsavedAttachments.map(getUnsavedAttachmentKey));
	const currentUnsavedKeys = new Set(current.unsavedAttachments.map(getUnsavedAttachmentKey));
	const currentSavedPartNames = new Set(current.savedAttachments.map((att) => att.partName));

	const removedSaved = sent.savedAttachments.filter(
		(attachment) => !currentSavedPartNames.has(attachment.partName)
	);
	const removedUnsaved = sent.unsavedAttachments.filter(
		(attachment) => !currentUnsavedKeys.has(getUnsavedAttachmentKey(attachment))
	);

	const savedAttachments = [...saved];
	[...removedSaved, ...removedUnsaved].forEach((removed) =>
		removeBestMatch(savedAttachments, removed)
	);

	return {
		savedAttachments,
		unsavedAttachments: current.unsavedAttachments.filter(
			(attachment) => !sentUnsavedKeys.has(getUnsavedAttachmentKey(attachment))
		)
	};
};
