/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { useCallback } from 'react';

import { useSnackbar } from '@zextras/carbonio-design-system';
import { t as translate, useUserSettings } from '@zextras/carbonio-shell-ui';

import { withItalianFallback } from 'helpers/compose-errors-italian';
import { useEditorsStore } from 'store/editor';
import { selectUnsavedAttachmentsSize } from 'store/editor/store-selectors';
import { MailsEditorV2 } from 'types/editor';
import { BASE_64_CONVERSION_RATE } from 'views/app/detail-panel/edit/editor/edit-utils-hooks/constants';
import { humanFileSize } from 'views/app/detail-panel/preview/file-preview';

const SNACKBAR_TIMEOUT = 5000;

/**
 * Whether adding the given files would take the message over the maximum message
 * size. The files are counted like the server does (the size of the upload
 * multiplied by the base64 overhead) on top of the size of the last saved draft
 * and of the attachments that are not saved yet. `0` (or a missing value) means
 * that there is no limit.
 */
export const wouldExceedMaxMessageSize = ({
	editor,
	files,
	maxMessageSize
}: {
	editor: Pick<MailsEditorV2, 'size' | 'unsavedAttachments' | 'text'>;
	files: Array<Pick<File, 'size'>>;
	maxMessageSize: number;
}): boolean => {
	if (!Number.isFinite(maxMessageSize) || maxMessageSize <= 0) {
		return false;
	}
	const filesSize = files.reduce((acc, file) => acc + file.size, 0);
	const sizeWithFiles =
		editor.size + (selectUnsavedAttachmentsSize(editor) + filesSize) * BASE_64_CONVERSION_RATE;
	return sizeWithFiles > maxMessageSize;
};

/**
 * Returns a function that tells whether the given files can be added to the
 * message as inline images without going over the maximum message size
 * (`zimbraMtaMaxMessageSize`). When they cannot, it shows a snackbar and returns
 * `false`: the caller must not upload the files.
 *
 * Inline images are uploaded with the per-file limit only and the draft is saved
 * without any size check, so without this guard the server refuses the message
 * only when it is sent. The editor is read from the store at call time, so
 * images added in quick succession are all counted.
 */
export const useInlineImagesSizeGuard = (
	editorId: MailsEditorV2['id']
): ((files: Array<File>) => boolean) => {
	const maxMessageSize = parseInt(useUserSettings().attrs?.zimbraMtaMaxMessageSize as string, 10);
	const createSnackbar = useSnackbar();

	return useCallback(
		(files: Array<File>): boolean => {
			const editor = useEditorsStore.getState().editors[editorId];
			if (!editor || !wouldExceedMaxMessageSize({ editor, files, maxMessageSize })) {
				return true;
			}
			const t = withItalianFallback(translate);
			createSnackbar({
				key: `inline-images-exceed-max-size-${editorId}`,
				replace: true,
				severity: 'warning',
				hideButton: true,
				autoHideTimeout: SNACKBAR_TIMEOUT,
				label: t('error.inline_images_exceed_max_size', {
					count: files.length,
					maxSize: humanFileSize(maxMessageSize),
					defaultValue_one:
						'The image was not added: the message would exceed the maximum allowed size ({{maxSize}})',
					defaultValue_other:
						'The images were not added: the message would exceed the maximum allowed size ({{maxSize}})'
				})
			});
			return false;
		},
		[createSnackbar, editorId, maxMessageSize]
	);
};
