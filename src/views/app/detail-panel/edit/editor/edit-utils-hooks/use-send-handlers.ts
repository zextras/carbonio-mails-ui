/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { useCallback } from 'react';

import { useModal, useSnackbar } from '@zextras/carbonio-design-system';
import { t } from '@zextras/carbonio-shell-ui';

import { checkSubjectAndAttachment } from '../check-subject-attachment';
import { getErrorSnackbarProps } from './use-error-handler';
import { createEditBoard } from '../../edit-view-board';
import { ensureInlineImagesConverted } from '../plugins/inline-image-conversion-registry';
import { EDIT_VIEW_CLOSING_REASONS, EditViewActions, TIMEOUTS } from 'constants/index';
import {
	deleteEditor,
	useEditorAttachments,
	useEditorAutoSendTime,
	useEditorDraftSave,
	useEditorSend
} from 'store/editor';
import { getEditor } from 'store/editor/hooks/editors';
import { isDraftSaveRunning, waitForDraftSaveComplete } from 'store/editor/hooks/save-draft';
import { computeDraftSaveAllowedStatus } from 'store/editor/hooks/statuses';
import { EditViewClosingReasons } from 'types/editor';
import { SoapSendMsgFault } from 'types/soap/send-msg';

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
		(error?: SoapSendMsgFault): void => {
			const { message, timeout } = getErrorSnackbarProps(error);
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

	const onSendClick = useCallback((): void => {
		const onConfirmCallback = async (): Promise<void> => {
			// A reply or a forward can be sent without ever being edited, so the
			// signature's inline images may still be `data:` URIs. Convert them now,
			// while the editor is still mounted: it unmounts as soon as the send
			// countdown starts.
			await ensureInlineImagesConverted(editorId);
			sendMessage({
				onCountdownTick: onSendCountdownTick,
				onSendStart,
				onComplete: onSendComplete,
				onError: onSendError
			});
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
		onSendComplete,
		onSendCountdownTick,
		onSendError,
		onSendStart,
		sendMessage
	]);

	const showNotScheduled = useCallback((): void => {
		// replaces the generic error of the failed draft save
		createSnackbar({
			key: 'save-draft',
			replace: true,
			severity: 'error',
			label: t(
				'messages.snackbar.send_later_not_scheduled',
				'The message was not scheduled, please try again'
			),
			autoHideTimeout: TIMEOUTS.SNACKBAR_DEFAULT_TIMEOUT,
			hideButton: true
		});
	}, [createSnackbar]);

	const onSendLaterError = useCallback((): void => {
		// the time would schedule the message on the next save or send, while it reads as not scheduled
		setAutoSendTime(undefined);
		showNotScheduled();
		createEditBoard({
			action: EditViewActions.RESUME,
			actionTargetId: editorId
		});
	}, [editorId, setAutoSendTime, showNotScheduled]);

	const saveScheduledDraft = useCallback(
		(): void =>
			saveDraft({
				onComplete: () => deleteEditor({ id: editorId }),
				onError: onSendLaterError
			}),
		[editorId, onSendLaterError, saveDraft]
	);

	const onSendLaterClick = useCallback(
		(scheduledTime: number): void => {
			const onConfirmCallback = async (): Promise<void> => {
				await ensureInlineImagesConverted(editorId);
				if (isDraftSaveRunning(editorId)) {
					setAutoSendTime(scheduledTime);
					close(EDIT_VIEW_CLOSING_REASONS.MESSAGE_SEND_SCHEDULED);
					// the running save would refuse this one: start it once that save ends
					await waitForDraftSaveComplete(editorId);
					saveScheduledDraft();
					return;
				}
				const editor = getEditor({ id: editorId });
				if (editor && !computeDraftSaveAllowedStatus(editor).allowed) {
					// the board is still open: no need to close and reopen it
					showNotScheduled();
					return;
				}
				setAutoSendTime(scheduledTime);
				// started before closing: closing the editor may save the dirty draft, which would refuse this one
				saveScheduledDraft();
				close(EDIT_VIEW_CLOSING_REASONS.MESSAGE_SEND_SCHEDULED);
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
			saveScheduledDraft,
			setAutoSendTime,
			showNotScheduled
		]
	);

	return { onSendClick, onSendLaterClick };
};
