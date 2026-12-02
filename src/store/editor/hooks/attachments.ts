/*
 * SPDX-FileCopyrightText: 2023 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { useCallback } from 'react';

import { t } from '@zextras/carbonio-shell-ui';
import { omit, reject } from 'lodash';
import { v4 as uuid } from 'uuid';

import {
	uploadAttachmentsApi,
	UploadAttachmentsOptions,
	UploadCallbacks
} from 'api/upload-attachments-api';
import { TIMEOUTS } from 'constants/index';
import { composeAttachmentDownloadUrl } from 'helpers/attachments';
import { getUploadErrorMessage, UploadErrorInfo } from 'helpers/compose-errors';
import { fetchImageAsFile } from 'helpers/inline-images';
import { useUiUtilities } from 'hooks/use-ui-utilities';
import { composeCidUrlFromContentId } from 'store/editor/editor-transformations';
import {
	filterSavedStandardAttachment,
	filterUnsavedAttachmentsByUploadId,
	getSavedInlineAttachmentsByContentId
} from 'store/editor/editor-utils';
import { getEditor } from 'store/editor/hooks/editors';
import { SaveDraftOptions, useSaveDraftFromEditor } from 'store/editor/hooks/save-draft';
import { useEditorSetDirty } from 'store/editor/hooks/statuses';
import {
	buryInlineImage,
	canBuryInlineImage,
	getPendingInlineImage,
	rememberPendingInlineImage
} from 'store/editor/inline-image-graveyard';
import { useEditorsStore } from 'store/editor/store';
import {
	AttachmentUploadProcessStatus,
	SavedAttachment,
	UnsavedAttachment
} from 'types/attachments';
import { MailsEditorV2 } from 'types/editor';
import { BASE_64_CONVERSION_RATE } from 'views/app/detail-panel/edit/editor/edit-utils-hooks/constants';

const useNotifyUploadError = (): ((file: File, info?: UploadErrorInfo) => void) => {
	const { createSnackbar } = useUiUtilities();
	return useCallback(
		(file, info) => {
			createSnackbar({
				key: `upload-error`,
				replace: true,
				severity: 'error',
				label: getUploadErrorMessage(file.name, t, info),
				autoHideTimeout: TIMEOUTS.COMPOSE_ERROR_TIMEOUT
			});
		},
		[createSnackbar]
	);
};

/**
 * `editor.size` is the size of the last saved draft and is refreshed only by the next
 * save: until then, take away the saved attachments that are no longer part of the
 * message, otherwise they would still count towards the size limit.
 */
const takeOutOfEditorSize = (
	editorId: MailsEditorV2['id'],
	removedAttachments: Array<SavedAttachment>
): void => {
	if (removedAttachments.length === 0) return;
	const editor = getEditor({ id: editorId });
	if (!editor) return;
	const removedSize =
		removedAttachments.reduce((acc, att) => acc + att.size, 0) * BASE_64_CONVERSION_RATE;
	useEditorsStore.getState().setSize(editorId, Math.max(0, editor.size - removedSize));
};

type EditorAttachmentHook = {
	hasStandardAttachments: boolean;
	unsavedStandardAttachments: MailsEditorV2['unsavedAttachments'];
	savedStandardAttachments: MailsEditorV2['savedAttachments'];
	addStandardAttachments: (
		files: Array<File>,
		callbacks?: UploadCallbacks
	) => Array<UnsavedAttachment>;
	addUploadedAttachment: ({
		attachmentId,
		fileName,
		contentType,
		size
	}: {
		attachmentId: string;
		fileName: string;
		contentType: string;
		size: number;
	}) => UnsavedAttachment;
	addInlineAttachments: (
		files: Array<File>,
		options?: UploadCallbacks & {
			/**
			 * Saves the draft as soon as the uploads end, instead of waiting for the
			 * auto-save interval. Needed when the caller has to act on the resulting
			 * content ids without keeping a `data:` URI in the body meanwhile.
			 */
			saveImmediately?: boolean;
			onSaveComplete?: (
				inlineAttachments: Array<{
					contentId: string | undefined;
					cidUrl: string | undefined;
					downloadServiceUrl: string | undefined;
				}>
			) => void;
		}
	) => Array<UnsavedAttachment>;
	removeSavedAttachment: (partName: string) => void;
	removeUnsavedAttachment: (uploadId: string) => void;
	removeStandardAttachments: () => void;
	keepOnlyInlineAttachments: (usedCids: string[]) => void;
	/**
	 * Removes the inline attachments, saved or not, referred by the given cid urls: the
	 * images they belong to are gone from the body, so they must neither be sent nor be
	 * brought back by the response of a draft save which was already running.
	 */
	discardInlineAttachments: (cidUrls: string[]) => void;
};

export const useEditorAttachments = (editorId: MailsEditorV2['id']): EditorAttachmentHook => {
	const { debouncedSaveDraft, immediateSaveDraft } = useSaveDraftFromEditor(editorId);
	const { setDirty } = useEditorSetDirty(editorId);
	const notifyUploadError = useNotifyUploadError();

	const unsavedStandardAttachments = reject(
		useEditorsStore((state) => state.editors[editorId].unsavedAttachments),
		'isInline'
	);
	const savedStandardAttachments = reject(
		useEditorsStore((state) => state.editors[editorId].savedAttachments),
		(x) => x.isInline && x.contentId !== undefined
	);
	const removeStandardAttachmentsInvoker = useEditorsStore(
		(state) => state.clearStandardAttachments
	);
	const removeSavedAttachmentsInvoker = useEditorsStore((state) => state.removeSavedAttachment);
	const removeUnsavedAttachmentsInvoker = useEditorsStore((state) => state.removeUnsavedAttachment);

	const addGenericUnsavedAttachments = (
		files: Array<File>,
		areInline: boolean,
		callbacks?: UploadAttachmentsOptions
	): Array<UnsavedAttachment> => {
		const options: UploadAttachmentsOptions = {
			onUploadProgress: (file: File, uploadId: string, percentage: number): void => {
				const setUploadStatus = useEditorsStore.getState().setAttachmentUploadStatus;
				const status: AttachmentUploadProcessStatus = {
					status: 'running',
					progress: percentage
				};
				setUploadStatus(editorId, uploadId, status);
				callbacks?.onUploadProgress && callbacks.onUploadProgress(file, uploadId, percentage);
			},

			onUploadError: (
				file: File,
				uploadId: string,
				error: string,
				info?: UploadErrorInfo
			): void => {
				const setUploadStatus = useEditorsStore.getState().setAttachmentUploadStatus;
				const status: AttachmentUploadProcessStatus = {
					status: 'aborted',
					abortReason: error
				};
				notifyUploadError(file, info);
				setUploadStatus(editorId, uploadId, status);
				callbacks?.onUploadError && callbacks.onUploadError(file, uploadId, error, info);
			},

			onUploadComplete: (file: File, uploadId: string, attachmentId: string): void => {
				const setUploadCompleted = useEditorsStore.getState().setAttachmentUploadCompleted;
				setUploadCompleted(editorId, uploadId, attachmentId);
				callbacks?.onUploadComplete && callbacks.onUploadComplete(file, uploadId, attachmentId);
			},

			onUploadsEnd: (completedUploadsId, failedUploadsId): void => {
				callbacks?.onUploadsEnd && callbacks.onUploadsEnd(completedUploadsId, failedUploadsId);
			}
		};

		const uploadsResult = uploadAttachmentsApi(files, options);
		const { addUnsavedAttachments } = useEditorsStore.getState();

		const unsavedAttachments = uploadsResult.map<UnsavedAttachment>(
			({ file, uploadId, abortController }) => {
				const attachment: UnsavedAttachment = {
					filename: file.name,
					contentType: file.type,
					size: file.size,
					uploadId,
					isInline: areInline,
					uploadStatus: {
						status: 'running',
						progress: 0
					},
					uploadAbortController: abortController
				};
				areInline && (attachment.contentId = `${attachment.uploadId}@carbonio`);
				return attachment;
			}
		);
		addUnsavedAttachments(editorId, unsavedAttachments);

		return unsavedAttachments;
	};

	const addAndSaveGenericAttachments = (
		files: Array<File>,
		areInline: boolean,
		callbacks?: UploadAttachmentsOptions & {
			saveImmediately?: boolean;
			onSaveComplete?: (savedContentIds: Array<string>) => void;
		}
	): Array<UnsavedAttachment> => {
		const customizedCallbacks = {
			...omit(callbacks, 'saveImmediately'),
			onUploadsEnd: (completedUploadsId: Array<string>, failedUploadsId: Array<string>): void => {
				const editor = getEditor({ id: editorId });
				if (editor) {
					const uploadedUnsavedAttachments = filterUnsavedAttachmentsByUploadId(
						editor.unsavedAttachments,
						completedUploadsId
					);

					const uploadedContentIds: Array<string> = [];
					uploadedUnsavedAttachments.forEach((uploadedUnsavedAttachment) => {
						if (
							uploadedUnsavedAttachment.isInline === areInline &&
							uploadedUnsavedAttachment.contentId
						) {
							uploadedContentIds.push(uploadedUnsavedAttachment.contentId);
						}
					});

					const saveDraftOptions: SaveDraftOptions = {
						onComplete: (): void => {
							callbacks?.onSaveComplete && callbacks.onSaveComplete(uploadedContentIds);
						}
					};
					setDirty();
					if (callbacks?.saveImmediately) {
						debouncedSaveDraft.cancel();
						immediateSaveDraft(saveDraftOptions);
					} else {
						debouncedSaveDraft(saveDraftOptions);
					}
				}

				callbacks?.onUploadsEnd && callbacks.onUploadsEnd(completedUploadsId, failedUploadsId);
			}
		};

		return addGenericUnsavedAttachments(files, areInline, customizedCallbacks);
	};

	const addAndSaveUploadedAttachment = ({
		attachmentId,
		fileName,
		contentType,
		size
	}: {
		attachmentId: string;
		fileName: string;
		contentType: string;
		size: number;
	}): UnsavedAttachment => {
		const { addUnsavedAttachments } = useEditorsStore.getState();

		const unsavedAttachment = {
			filename: fileName,
			contentType,
			size,
			aid: attachmentId,
			// the attachments are identified by the upload id, also the ones which do not come from an upload
			uploadId: uuid(),
			isInline: false,
			uploadStatus: {
				status: 'completed',
				progress: 0
			}
		} satisfies UnsavedAttachment;
		addUnsavedAttachments(editorId, [unsavedAttachment]);
		setDirty();
		debouncedSaveDraft();

		return unsavedAttachment;
	};

	const addStandardAttachments = (
		files: Array<File>,
		callbacks?: UploadCallbacks
	): Array<UnsavedAttachment> => addAndSaveGenericAttachments(files, false, callbacks);

	const addUploadedAttachment = ({
		attachmentId,
		fileName,
		contentType,
		size
	}: {
		attachmentId: string;
		fileName: string;
		contentType: string;
		size: number;
	}): UnsavedAttachment =>
		addAndSaveUploadedAttachment({ attachmentId, fileName, contentType, size });

	const addInlineAttachments = (
		files: Array<File>,
		callbacks?: UploadCallbacks & {
			saveImmediately?: boolean;
			onSaveComplete?: (
				inlineAttachments: Array<{
					contentId: string | undefined;
					cidUrl: string | undefined;
					downloadServiceUrl: string | undefined;
				}>
			) => void;
		}
	): Array<UnsavedAttachment> => {
		const customizedCallbacks = {
			...omit(callbacks, 'onSaveComplete'),
			onSaveComplete: (savedContentIds: Array<string>): void => {
				const editor = getEditor({ id: editorId });
				if (!editor) {
					callbacks?.onSaveComplete && callbacks.onSaveComplete([]);
					return;
				}

				const savedInlineAttachments = getSavedInlineAttachmentsByContentId(
					savedContentIds,
					editor.savedAttachments
				);

				const inlineInfo = savedInlineAttachments.map((savedInlineAttachment) => ({
					contentId: savedInlineAttachment.contentId,
					cidUrl: savedInlineAttachment.contentId
						? (composeCidUrlFromContentId(savedInlineAttachment.contentId) ?? undefined)
						: undefined,
					downloadServiceUrl: composeAttachmentDownloadUrl(savedInlineAttachment)
				}));

				callbacks?.onSaveComplete && callbacks.onSaveComplete(inlineInfo);
			}
		};

		const unsavedAttachments = addAndSaveGenericAttachments(files, true, customizedCallbacks);
		// The upload is consumed by the draft save and the image is deleted from the draft by the next
		// save which does not include it: the file is what lets the undo of the body bring it back
		unsavedAttachments.forEach(({ contentId }, index) => {
			if (contentId) {
				rememberPendingInlineImage(editorId, contentId, files[index]);
			}
		});
		return unsavedAttachments;
	};
	const keepOnlyInlineAttachments = (usedCids: string[]): void => {
		const editor = getEditor({ id: editorId });
		if (!editor) return;

		const unusedInlineAttachments = editor.savedAttachments.filter((att) => {
			const cidUrl =
				att.isInline && att.contentId ? composeCidUrlFromContentId(att.contentId) : null;
			return cidUrl !== null && !usedCids.includes(cidUrl);
		});
		if (unusedInlineAttachments.length === 0) return;

		unusedInlineAttachments.forEach((att) => {
			useEditorsStore.getState().removeSavedAttachment(editorId, att.partName);
		});
		takeOutOfEditorSize(editorId, unusedInlineAttachments);
	};

	const discardInlineAttachments = (cidUrls: string[]): void => {
		if (cidUrls.length === 0) return;
		const editor = getEditor({ id: editorId });
		if (!editor) return;

		const isDiscarded = (att: Pick<SavedAttachment, 'isInline' | 'contentId'>): boolean => {
			const cidUrl =
				att.isInline && att.contentId ? composeCidUrlFromContentId(att.contentId) : null;
			return cidUrl !== null && cidUrls.includes(cidUrl);
		};

		editor.unsavedAttachments.filter(isDiscarded).forEach((att) => {
			// an upload which failed has nothing to bring back
			if (att.contentId && att.uploadStatus?.status !== 'aborted') {
				const file = getPendingInlineImage(editorId, att.contentId);
				file && buryInlineImage(editorId, att.contentId, file, file.size);
			}
			att.uploadId && useEditorsStore.getState().removeUnsavedAttachment(editorId, att.uploadId);
		});
		const discardedSaved = editor.savedAttachments.filter(isDiscarded);
		discardedSaved.forEach((att) => {
			if (att.contentId && canBuryInlineImage(att.size)) {
				// the file is still known while the draft has just persisted it. Otherwise it is downloaded
				// right now: the next save deletes the part from the draft on the server
				buryInlineImage(
					editorId,
					att.contentId,
					getPendingInlineImage(editorId, att.contentId) ??
						fetchImageAsFile(composeAttachmentDownloadUrl(att), () => att.filename),
					att.size
				);
			}
			useEditorsStore.getState().removeSavedAttachment(editorId, att.partName);
		});
		takeOutOfEditorSize(editorId, discardedSaved);
	};
	return {
		hasStandardAttachments: unsavedStandardAttachments.length + savedStandardAttachments.length > 0,
		unsavedStandardAttachments,
		savedStandardAttachments,
		removeUnsavedAttachment: (uploadId: string): void => {
			removeUnsavedAttachmentsInvoker(editorId, uploadId);
			setDirty();
			debouncedSaveDraft();
		},

		removeSavedAttachment: (partName: string): void => {
			const removedAttachment = getEditor({ id: editorId })?.savedAttachments.find(
				(att) => att.partName === partName
			);
			removeSavedAttachmentsInvoker(editorId, partName);
			takeOutOfEditorSize(editorId, removedAttachment ? [removedAttachment] : []);
			setDirty();
			debouncedSaveDraft();
		},
		removeStandardAttachments: (): void => {
			const removedAttachments = filterSavedStandardAttachment(
				getEditor({ id: editorId })?.savedAttachments ?? []
			);
			removeStandardAttachmentsInvoker(editorId);
			takeOutOfEditorSize(editorId, removedAttachments);
			setDirty();
			debouncedSaveDraft();
		},
		addStandardAttachments,
		addInlineAttachments,
		addUploadedAttachment,
		keepOnlyInlineAttachments,
		discardInlineAttachments
	};
};
