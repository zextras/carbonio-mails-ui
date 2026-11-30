/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { useCallback, useMemo } from 'react';

import { ErrorSoapBodyResponse } from '@zextras/carbonio-ui-soap-lib';
import { useTranslation } from 'react-i18next';

import { announce } from 'commons/announce';
import { TIMEOUTS } from 'constants/index';
import { useUiUtilities } from 'hooks/use-ui-utilities';
import { convActionEmailStoreAction } from 'store/emails/actions/conv-action-action';
import { msgActionEmailStoreAction } from 'store/emails/actions/msg-action-action';
import { getConversationById, getConversationMessages, getMessageById } from 'store/emails/store';

/** How long the snackbar of a removed tag offers Undo, as the other snackbars with Undo. */
const UNDO_SNACKBAR_TIMEOUT = 5000;

/** Each Undo snackbar has its own key: closing one late never closes the one that replaced it. */
let undoSnackbarCount = 0;

type HoldReason = 'pointer' | 'focus';

/**
 * Calls `onEnd` after `ms`, but not while something holds it (the pointer on the snackbar, the focus
 * in it): released, it starts again from `ms`, so there is always time to reach Undo.
 */
const holdableTimeout = (
	ms: number,
	onEnd: () => void
): {
	hold: (reason: HoldReason) => void;
	release: (reason: HoldReason) => void;
	cancel: () => void;
} => {
	const holds = new Set<HoldReason>();
	let timeout: ReturnType<typeof setTimeout> | undefined = setTimeout(onEnd, ms);
	let cancelled = false;
	const stop = (): void => {
		clearTimeout(timeout);
		timeout = undefined;
	};
	return {
		hold: (reason): void => {
			holds.add(reason);
			stop();
		},
		release: (reason): void => {
			holds.delete(reason);
			if (holds.size === 0 && timeout === undefined && !cancelled) {
				timeout = setTimeout(onEnd, ms);
			}
		},
		cancel: (): void => {
			cancelled = true;
			stop();
		}
	};
};

type TagPillActionsTarget = {
	/** A message: the tag changes on it only. A conversation: on every message of it. */
	kind: 'message' | 'conversation';
	ids: Array<string>;
};

export type TagPillActions = {
	/**
	 * Removes the tag, without confirmation; the snackbar offers Undo, and once the tag is back it says
	 * so and `onUndo` is called.
	 * `undoMessageIds`: Undo tags these messages only, those that had the tag (a conversation's messages
	 * don't all have each of its tags).
	 */
	removeTag: (tagName: string, options?: RemoveTagOptions) => void;
	/** Applies the tag; the snackbar says so, without Undo. */
	applyTag: (tagName: string) => void;
	/**
	 * A check in a tag menu of the target: a tag `applied` is removed as `removeTag` does, Undo on the
	 * messages that had it; otherwise it is applied.
	 */
	toggleMenuTag: (tag: { id: string; name: string }, applied: boolean) => void;
};

type RemoveTagOptions = {
	onUndo?: () => void;
	onError?: () => void;
	undoMessageIds?: Array<string>;
};

type StoredMessage = { id: string; tags?: Array<string> };

/** The messages of an item in the store, or undefined when some of them are not loaded. */
const loadedMessagesOf = (
	kind: TagPillActionsTarget['kind'],
	id: string
): Array<StoredMessage> | undefined => {
	if (kind === 'message') {
		const message: StoredMessage | undefined = getMessageById(id);
		return message && [message];
	}
	const messageIds = getConversationById(id)?.messageIds ?? [];
	const messages = getConversationMessages(id);
	return messageIds.length > 0 && messages.length === messageIds.length ? messages : undefined;
};

/**
 * The messages of the target that have the tag: where Undo puts it back. Empty when that is not known
 * for every item, and Undo then tags the whole target: an item not fully loaded, or with no message
 * that has the tag (the store is behind the server).
 */
export const getMessagesWithTag = (
	{ kind, ids }: TagPillActionsTarget,
	tagId: string
): Array<string> => {
	const perItem = ids.map(
		(id) => loadedMessagesOf(kind, id)?.filter((message) => message.tags?.includes(tagId)) ?? []
	);
	if (perItem.some((messages) => messages.length === 0)) {
		return [];
	}
	return perItem.flat().map((message) => message.id);
};

const isFault = (response: unknown): response is ErrorSoapBodyResponse =>
	typeof response === 'object' && response !== null && 'Fault' in response;

/** Whether the server did it: a fault, or a request that never got an answer, is a failure. */
const succeeded = (request: Promise<unknown>): Promise<boolean> =>
	request.then(
		(response) => !isFault(response),
		() => false
	);

/**
 * What tag pills do to the item they belong to: a message card of the reading pane, or a list row's
 * message or conversation (all its messages).
 */
export const useTagPillActions = ({ kind, ids }: TagPillActionsTarget): TagPillActions => {
	const [t] = useTranslation();
	const { createSnackbar } = useUiUtilities();

	const runTagAction = useCallback(
		(operation: 'tag' | '!tag', tagName: string): Promise<unknown> =>
			kind === 'message'
				? msgActionEmailStoreAction({ operation, ids, tagName })
				: convActionEmailStoreAction({ operation, ids, tagName }),
		[ids, kind]
	);

	const showError = useCallback(
		() =>
			createSnackbar({
				key: 'tag',
				replace: true,
				severity: 'error',
				label: t('label.error_try_again', 'Something went wrong, please try again'),
				autoHideTimeout: TIMEOUTS.SNACKBAR_DEFAULT_TIMEOUT,
				hideButton: true
			}),
		[createSnackbar, t]
	);

	/** The tag is on the target again: a menu check or an Undo. */
	const showApplied = useCallback(
		(tagName: string) => {
			const label = t('snackbar.tag_applied', {
				tag: tagName,
				defaultValue: '"{{tag}}" tag applied'
			});
			createSnackbar({
				key: 'tag',
				replace: true,
				severity: 'info',
				label,
				autoHideTimeout: TIMEOUTS.SNACKBAR_DEFAULT_TIMEOUT,
				hideButton: true
			});
			announce(label);
		},
		[createSnackbar, t]
	);

	const undoRemoval = useCallback(
		async (tagName: string, undoMessageIds: Array<string> | undefined, onUndo?: () => void) => {
			const removalsBefore = undoSnackbarCount;
			// Without the messages (not loaded), the tag goes back on the whole target
			const undo = undoMessageIds?.length
				? msgActionEmailStoreAction({ operation: 'tag', ids: undoMessageIds, tagName })
				: runTagAction('tag', tagName);
			if (await succeeded(undo)) {
				// A removal made meanwhile keeps its snackbar, and its Undo
				if (undoSnackbarCount === removalsBefore) {
					showApplied(tagName);
				}
				onUndo?.();
			} else {
				showError();
			}
		},
		[runTagAction, showApplied, showError]
	);

	const removeTag = useCallback<TagPillActions['removeTag']>(
		(tagName, options) => {
			succeeded(runTagAction('!tag', tagName)).then((ok) => {
				if (!ok) {
					showError();
					options?.onError?.();
					return;
				}
				// The snackbar's own timer doesn't wait for the pointer or the focus: this one does.
				undoSnackbarCount += 1;
				let close = (): void => undefined;
				const timer = holdableTimeout(UNDO_SNACKBAR_TIMEOUT, () => close());
				const label = t('snackbar.tag_removed', {
					tag: tagName,
					defaultValue: '"{{tag}}" tag removed'
				});
				const actionLabel = t('label.undo', 'Undo');
				close = createSnackbar({
					key: `tag-undo-${undoSnackbarCount}`,
					replace: true,
					severity: 'info',
					label,
					disableAutoHide: true,
					hideButton: false,
					actionLabel,
					onMouseEnter: () => timer.hold('pointer'),
					onMouseLeave: () => timer.release('pointer'),
					onFocus: () => timer.hold('focus'),
					onBlur: () => timer.release('focus'),
					onActionClick: () => {
						timer.cancel();
						undoRemoval(tagName, options?.undoMessageIds, options?.onUndo);
					}
				});
				// What a snackbar that is a status message would be read as: its text, then its button
				announce(`${label}. ${actionLabel}`);
			});
		},
		[createSnackbar, runTagAction, showError, t, undoRemoval]
	);

	const applyTag = useCallback<TagPillActions['applyTag']>(
		(tagName) => {
			succeeded(runTagAction('tag', tagName)).then((ok) => {
				if (ok) {
					showApplied(tagName);
				} else {
					showError();
				}
			});
		},
		[runTagAction, showApplied, showError]
	);

	const toggleMenuTag = useCallback<TagPillActions['toggleMenuTag']>(
		(tag, applied) =>
			applied
				? removeTag(tag.name, { undoMessageIds: getMessagesWithTag({ kind, ids }, tag.id) })
				: applyTag(tag.name),
		[applyTag, ids, kind, removeTag]
	);

	return useMemo(
		() => ({ removeTag, applyTag, toggleMenuTag }),
		[applyTag, removeTag, toggleMenuTag]
	);
};
