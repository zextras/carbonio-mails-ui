/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import React, { useCallback, useEffect, useMemo, useRef } from 'react';

import { $generateNodesFromDOM } from '@lexical/html';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { useUserSettings } from '@zextras/carbonio-shell-ui';
import { AccountSettingsPrefs } from '@zextras/carbonio-ui-soap-lib';
import {
	$getRoot,
	$getSelection,
	$insertNodes,
	$isElementNode,
	$isRangeSelection,
	$isTextNode,
	SKIP_DOM_SELECTION_TAG,
	SKIP_SELECTION_FOCUS_TAG,
	type EditorState,
	type LexicalEditor,
	type LexicalNode,
	type UpdateTag
} from 'lexical';

import { parseHtmlForImport } from './parse-html-for-import';
import { createSerializedHtmlCache } from './serialized-html-cache';
import { extractContentIdsFromHtml } from 'commons/content-id-utils';
import { UserPreferenceStyle } from 'helpers/user-preference-styles';
import {
	composeCidUrlFromContentId,
	replaceCidUrlWithServiceUrl
} from 'store/editor/editor-transformations';
import { useSaveDraftFromEditor } from 'store/editor/hooks/save-draft';
import { useEditorSetDirty } from 'store/editor/hooks/statuses';
import { useEditorAttachments, useEditorsStore, useInitialFocusTarget } from 'store/editor/index';
import { MailsEditorV2 } from 'types/editor';

type ControlledContentPluginProps = {
	editorId: MailsEditorV2['id'];
};

/**
 * Absolute character offset of the current caret from the document start, or
 * `null` when there is no range selection (e.g. the initial content load, when
 * the editor has never been focused). Used to preserve the caret across a full
 * content replacement, whose node keys change and make the old selection
 * un-reappliable.
 */
function $getCaretAbsoluteOffset(): number | null {
	const selection = $getSelection();
	if (!$isRangeSelection(selection)) {
		return null;
	}
	const { anchor } = selection;
	let node = anchor.getNode();
	let offset = anchor.type === 'text' ? anchor.offset : 0;
	if (anchor.type === 'element' && $isElementNode(node)) {
		const children = node.getChildren();
		for (let i = 0; i < anchor.offset && i < children.length; i += 1) {
			offset += children[i].getTextContentSize();
		}
	}
	// Add the text content of everything before `node` in document order.
	while (node.getKey() !== 'root') {
		let prev = node.getPreviousSibling();
		while (prev) {
			offset += prev.getTextContentSize();
			prev = prev.getPreviousSibling();
		}
		const parent = node.getParent();
		if (!parent) {
			break;
		}
		node = parent;
	}
	return offset;
}

type CaretPlacement = { remaining: number; placed: boolean };

/**
 * Walks `node` in document order, consuming `state.remaining` characters and
 * placing the caret once the target position is reached. Empty blocks can host
 * the caret only after the whole offset has been consumed, so an offset landing
 * in an empty compose area stays there instead of falling through to the next
 * text node (the signature / quoted content).
 */
function $placeCaretInNode(node: LexicalNode, state: CaretPlacement): void {
	if (state.placed) {
		return;
	}
	if ($isTextNode(node)) {
		const size = node.getTextContentSize();
		if (state.remaining <= size) {
			node.select(state.remaining, state.remaining);
			state.placed = true;
		} else {
			state.remaining -= size;
		}
		return;
	}
	if (!$isElementNode(node)) {
		return;
	}
	const children = node.getChildren();
	if (children.length > 0) {
		children.forEach((child) => $placeCaretInNode(child, state));
		return;
	}
	if (state.remaining <= 0) {
		node.selectStart();
		state.placed = true;
	}
}

/**
 * Places the caret `target` characters from the start of the freshly inserted
 * tree, falling back to the end when the content is now shorter than `target`.
 */
function $selectAtAbsoluteOffset(target: number): void {
	const root = $getRoot();
	const state: CaretPlacement = { remaining: target, placed: false };
	root.getChildren().forEach((child) => $placeCaretInNode(child, state));
	if (!state.placed) {
		root.selectEnd();
	}
}

function getUserPreferenceStyle(prefs: AccountSettingsPrefs): UserPreferenceStyle {
	return {
		font: prefs?.zimbraPrefHtmlEditorDefaultFontFamily,
		fontSize: prefs?.zimbraPrefHtmlEditorDefaultFontSize,
		color: prefs?.zimbraPrefHtmlEditorDefaultFontColor
	};
}

/**
 * Keeps the Lexical editor in controlled mode against the editor store.
 *
 * - Down (store -> editor): whenever `editor.text.richText` changes from an
 *   external source (signature, identity switch, reply/forward quote,
 *   smartlink, initial load) the new HTML is parsed into the editor with the
 *   `history-merge` tag so it is not treated as a user edit.
 * - Up (editor -> store): on every user change the HTML/plain text is written
 *   back to the store synchronously (so the store is always the source of
 *   truth), the draft save is debounced and unused inline attachments are
 *   pruned.
 *
 * An echo guard (`lastEmittedHtmlRef`) prevents the round trip from looping or
 * moving the caret.
 */
export const ControlledContentPlugin = ({
	editorId
}: ControlledContentPluginProps): React.JSX.Element => {
	const [editor] = useLexicalComposerContext();
	const { prefs } = useUserSettings();
	const { setDirty } = useEditorSetDirty(editorId);
	const { debouncedSaveDraft } = useSaveDraftFromEditor(editorId);
	const { keepOnlyInlineAttachments, discardInlineAttachments } = useEditorAttachments(editorId);
	const initialFocusTarget = useInitialFocusTarget(editorId);

	const storeRichText = useEditorsStore((state) => state.editors[editorId]?.text.richText);

	// Last HTML we pushed to the store and last HTML applied to the editor,
	// both kept in store form so the down-sync can ignore our own echoes.
	const lastEmittedHtmlRef = useRef<string>();
	const currentHtmlRef = useRef<string>();
	// Inline images referred by the body at the previous change: the ones which are not
	// any more have been deleted by the user (or by an undo), and so their attachments
	// have to go too. Comparing against the previous state, instead of against the
	// attachments, leaves alone the images whose node is not in the body yet
	const previousCidsRef = useRef<Array<string>>([]);

	// Keeps the processed HTML of the top-level nodes that did not change.
	const serializedHtmlCache = useMemo(() => createSerializedHtmlCache(), []);

	// Up: editor -> store
	const onChange = useCallback(
		(editorState: EditorState, currentEditor: LexicalEditor): void => {
			// Only the top-level nodes that changed are exported again: doing it for
			// the whole document on every keystroke made long threads unusable.
			const { richText, plainText, usedCids } = serializedHtmlCache.serialize(
				currentEditor,
				editorState,
				getUserPreferenceStyle(prefs)
			);

			lastEmittedHtmlRef.current = richText;
			currentHtmlRef.current = richText;

			// First the images deleted now: their attachments are kept aside for the undo, which
			// `keepOnlyInlineAttachments` (that prunes without any memory of the previous body) would not do
			const removedCids = previousCidsRef.current.filter((cidUrl) => !usedCids.includes(cidUrl));
			if (removedCids.length > 0) {
				discardInlineAttachments(removedCids);
			}
			keepOnlyInlineAttachments(usedCids);
			previousCidsRef.current = usedCids;

			useEditorsStore.getState().setText(editorId, { plainText, richText });
			setDirty();
			debouncedSaveDraft();
		},
		[
			debouncedSaveDraft,
			discardInlineAttachments,
			editorId,
			keepOnlyInlineAttachments,
			prefs,
			serializedHtmlCache,
			setDirty
		]
	);

	// Down: store -> editor
	useEffect(() => {
		const incoming = storeRichText ?? '';
		if (incoming === lastEmittedHtmlRef.current || incoming === currentHtmlRef.current) {
			return;
		}

		const savedAttachments = useEditorsStore.getState().editors[editorId]?.savedAttachments ?? [];
		const html = replaceCidUrlWithServiceUrl(incoming, savedAttachments);

		/*
		 * Setting a selection below moves the browser focus onto the editor root
		 * (Lexical's reconciler focuses the root whenever it applies a selection
		 * and the root isn't already focused). That's undesirable whenever the
		 * initial focus is meant to land somewhere else (the "To" or Subject
		 * field).
		 *
		 * SKIP_SELECTION_FOCUS_TAG is safe to apply on every such sync: it only
		 * changes anything when the root doesn't already have focus, which is
		 * exactly the unwanted steal. SKIP_DOM_SELECTION_TAG is stronger (skips
		 * DOM selection syncing entirely) and is scoped to the very first sync
		 * only, so later syncs (e.g. switching identity/signature mid-compose)
		 * keep restoring the caret normally while the body has focus.
		 */
		const shouldFocusBody = initialFocusTarget === 'body';
		const isInitialLoad = currentHtmlRef.current === undefined;
		const tags: UpdateTag[] = ['history-merge'];
		if (!shouldFocusBody) {
			tags.push(SKIP_SELECTION_FOCUS_TAG);
			if (isInitialLoad) {
				tags.push(SKIP_DOM_SELECTION_TAG);
			}
		}

		editor.update(
			() => {
				// Capture the caret before wiping the content so it can be restored
				// onto the newly inserted (different-keyed) nodes.
				const previousOffset = $getCaretAbsoluteOffset();

				const dom = parseHtmlForImport(html);
				const nodes = $generateNodesFromDOM(editor, dom);
				const root = $getRoot();
				root.clear();
				root.select();
				$insertNodes(nodes);

				if (previousOffset == null) {
					// Initial load / never focused: open at the top instead of letting
					// `$insertNodes` leave the caret at the end (which scrolls the
					// composer down and hides the header/actions on small screens).
					root.selectStart();
				} else {
					$selectAtAbsoluteOffset(previousOffset);
				}
			},
			{ tag: tags }
		);

		currentHtmlRef.current = incoming;
		// The body loaded from the store does not reach `onChange` (it is a history-merge update): its
		// images are the baseline against which the first deletion is detected
		previousCidsRef.current = extractContentIdsFromHtml(incoming).flatMap((contentId) => {
			const cidUrl = composeCidUrlFromContentId(contentId);
			return cidUrl ? [cidUrl] : [];
		});
	}, [initialFocusTarget, editor, editorId, storeRichText]);

	return <OnChangePlugin onChange={onChange} ignoreSelectionChange />;
};
