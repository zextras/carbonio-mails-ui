/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { useCallback } from 'react';

import { useModal, useSnackbar } from '@zextras/carbonio-design-system';
import { ErrorSoapBodyResponse, t } from '@zextras/carbonio-shell-ui';

import { createEditBoard } from '../../edit-view-board';
import { checkSubjectAndAttachment } from '../check-subject-attachment';
import { ensureInlineImagesConverted } from '../plugins/inline-image-conversion-registry';
import { EDIT_VIEW_CLOSING_REASONS, EditViewActions, TIMEOUTS } from 'constants/index';
import { getComposeErrorSnackbarProps } from 'helpers/compose-errors';
import {
	deleteEditor,
	useEditorAttachments,
	useEditorAutoSendTime,
	useEditorDraftSave,
	useEditorSend
} from 'store/editor';
import { getEditor } from 'store/editor/hooks/editors';
import { computeDraftSaveAllowedStatus } from 'store/editor/hooks/statuses';
import { EditViewClosingReasons } from 'types/editor';
import { SaveDraftResponse } from 'types/soap/save-draft';

export const useSendHandlers = (
	editorId: string,
	closeController?: () => void
): {
	onSendClick: () => void;
	onSendLaterClick: (scheduledTime: number) => void;
} => {
	const { setAutoSendTime } = useEditorAutoSendTime(editorId);
	const { saveDraft } = useEditorDraftSave(editorId);
	const { send: sendMessage } = useEditorSend(editorId);
	const { hasStandardAttachments } = useEditorAttachments(editorId);
	const createSnackbar = useSnackbar();
	const { createModal, closeModal } = useModal();

	const close = useCallback(
		(reason?: EditViewClosingReasons): void => {
			if (reason !== EDIT_VIEW_CLOSING_REASONS.EXTERNAL_CLOSE_REQUEST) {
				closeController?.();
			}
		},
		[closeController]
	);

	const onSendCountdownTick = useCallback(
		(countdown: number, cancel: () => void): void => {
			createSnackbar({
				key: 'send',
				replace: true,
				severity: 'info',
				label: t('messages.snackbar.sending_mail_in_count', {
					count: countdown,
					defaultValue_one: 'Sending your message in {{count}} second',
					defaultValue_other: 'Sending your message in {{count}} seconds'
				}),
				disableAutoHide: true,
				hideButton: !cancel,
				actionLabel: t('label.undo', 'Undo'),
				onActionClick: (): void => {
					cancel();
					createEditBoard({
						action: EditViewActions.RESUME,
						actionTargetId: editorId
					});
				}
			});
		},
		[createSnackbar, editorId]
	);

	const onSendStart = useCallback((): void => {
		createSnackbar({
			key: `mail-${editorId}`,
			replace: true,
			severity: 'info',
			label: t('messages.snackbar.sending_in_progress', 'Sending message, please wait...'),
			disableAutoHide: true,
			hideButton: true
		});
	}, [createSnackbar, editorId]);

	const onSendError = useCallback(
		(error: SaveDraftResponse | ErrorSoapBodyResponse): void => {
			const { message, timeout } = getComposeErrorSnackbarProps(
				error,
				t,
				getEditor({ id: editorId })?.unsavedAttachments
			);
			createSnackbar({
				key: `mail-${editorId}`,
				replace: true,
				severity: 'error',
				label: message,
				autoHideTimeout: timeout,
				hideButton: true
			});
			createEditBoard({
				action: EditViewActions.RESUME,
				actionTargetId: editorId
			});
		},
		[createSnackbar, editorId]
	);

	const onSendComplete = useCallback((): void => {
		createSnackbar({
			key: `mail-${editorId}`,
			replace: true,
			severity: 'success',
			label: t('messages.snackbar.mail_sent', 'Message sent'),
			autoHideTimeout: TIMEOUTS.SNACKBAR_DEFAULT_TIMEOUT,
			hideButton: true
		});
		deleteEditor({ id: editorId });
	}, [createSnackbar, editorId]);

	const notifyNotSent = useCallback(
		(reason?: string): void => {
			createSnackbar({
				key: `mail-${editorId}`,
				replace: true,
				severity: 'error',
				label: reason
					? t('messages.snackbar.message_not_sent_reason', {
							reason,
							defaultValue: 'The message was not sent: {{reason}}'
						})
					: t('messages.snackbar.message_not_sent', 'The message was not sent'),
				autoHideTimeout: TIMEOUTS.SNACKBAR_DEFAULT_TIMEOUT,
				hideButton: true
			});
		},
		[createSnackbar, editorId]
	);

	const onSendClick = useCallback((): void => {
		const onConfirmCallback = async (): Promise<void> => {
			// A reply or a forward can be sent without ever being edited, so the
			// signature's inline images may still be `data:` URIs. Convert them now,
			// while the editor is still mounted: it unmounts as soon as the send
			// countdown starts.
			await ensureInlineImagesConverted(editorId);
			const { cancel, refusedReason } = sendMessage({
				onCountdownTick: onSendCountdownTick,
				onSendStart,
				onComplete: onSendComplete,
				onError: onSendError
			});
			// Nothing started (e.g. a draft save began while the confirmation was open):
			// the composer must stay open, otherwise the message would be lost silently
			if (!cancel) {
				notifyNotSent(refusedReason);
				return;
			}
			close(EDIT_VIEW_CLOSING_REASONS.MESSAGE_SENT);
		};
		checkSubjectAndAttachment({
			editorId,
			hasAttachments: hasStandardAttachments,
			onConfirmCallback,
			createModal,
			closeModal
		});
	}, [
		close,
		closeModal,
		createModal,
		editorId,
		hasStandardAttachments,
		notifyNotSent,
		onSendComplete,
		onSendCountdownTick,
		onSendError,
		onSendStart,
		sendMessage
	]);

	const onSendLaterClick = useCallback(
		(scheduledTime: number): void => {
			const onConfirmCallback = async (): Promise<void> => {
				await ensureInlineImagesConverted(editorId);
				const editor = getEditor({ id: editorId });
				if (!editor) {
					return;
				}
				const saveAllowedStatus = computeDraftSaveAllowedStatus(editor);
				if (!saveAllowedStatus.allowed) {
					notifyNotSent(saveAllowedStatus.reason);
					return;
				}

				const previousAutoSendTime = editor.autoSendTime;
				setAutoSendTime(scheduledTime);
				// The composer is closed once the scheduled time is stored in the draft
				saveDraft({
					onComplete: () => close(EDIT_VIEW_CLOSING_REASONS.MESSAGE_SEND_SCHEDULED),
					onError: () => setAutoSendTime(previousAutoSendTime)
				});
			};
			checkSubjectAndAttachment({
				editorId,
				hasAttachments: hasStandardAttachments,
				onConfirmCallback,
				createModal,
				closeModal
			});
		},
		[
			close,
			closeModal,
			createModal,
			editorId,
			hasStandardAttachments,
			notifyNotSent,
			saveDraft,
			setAutoSendTime
		]
	);

	return { onSendClick, onSendLaterClick };
};
