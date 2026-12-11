/*
 * SPDX-FileCopyrightText: 2025 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { getUserSettings } from '@zextras/carbonio-shell-ui';
import { getFolder } from '@zextras/carbonio-ui-commons';
/* eslint-disable no-param-reassign */
import produce from 'immer';
import { filter, find, forEach, orderBy, toLower } from 'lodash';
import { StoreApi, UseBoundStore } from 'zustand';

import { parseMessageSortingOptions } from '../../../helpers/parseMessageSortingOptions';
import { API_REQUEST_STATUS } from 'constants/index';
import { getConversationDateInFolder, getMessagesParentForFolder } from 'helpers/conversations';
import { NormalizedPartialConversation } from 'normalizations/normalize-conversation';
import { NormalizedConversation } from 'types/conversations';
import { IncompleteMessage, MailMessage } from 'types/messages';
import { Participant } from 'types/participant';
import { EmailsStoreState } from 'types/search';
import { PartialIncompleteMessage } from 'views/sidebar/commons/types';

/**
 * Conversations in notifications list only their senders, and so do the messages of a modify notification
 * (e.g. a draft saved again): keep the other participants already known.
 * Notifications carry no recipients, so a recipient of a message that left the conversation stays until a
 * search or GetConv reloads it.
 */
function keepKnownRecipients(
	knownParticipants: Array<Participant>,
	notifiedParticipants: Array<Participant>
): Array<Participant> {
	const recipients = knownParticipants.filter(
		(known) =>
			known.type !== 'f' &&
			!find(notifiedParticipants, { type: known.type, address: known.address })
	);
	return [...notifiedParticipants, ...recipients];
}

// the messages of a conversation are shown newest first unless the user chose otherwise
function isConversationOrderDesc(): boolean {
	const order = getUserSettings()?.prefs?.zimbraPrefConversationOrder;
	return !order || order === 'dateDesc';
}

/**
 * Finds the conversation which now holds the given messages, other than the excluded one.
 * When a single-message conversation (negative id) receives a reply, the server deletes it and
 * creates a new conversation with an unrelated positive id containing the same message.
 */
function findConversationIdByMessageIds(
	state: Pick<EmailsStoreState, 'populatedItemsSlice'>,
	messageIds: Array<string>,
	excludedConversationId: string
): string | undefined {
	const { conversations, messages } = state.populatedItemsSlice;
	const byConversationMessages = find(
		conversations,
		(conversation) =>
			conversation.id !== excludedConversationId &&
			conversation.messageIds.some((messageId) => messageIds.includes(messageId))
	)?.id;
	if (byConversationMessages) {
		return byConversationMessages;
	}
	return messageIds
		.map((messageId) => messages[messageId]?.conversation)
		.find((id) => !!id && id !== excludedConversationId && !!conversations[id]);
}

function getReplacingConversationIdInSearch(
	state: EmailsStoreState,
	deletedConversationId: string
): string | undefined {
	if (!deletedConversationId.startsWith('-')) {
		return undefined;
	}
	const messageIds = state.populatedItemsSlice.conversations[deletedConversationId]?.messageIds;
	if (!messageIds?.length) {
		return undefined;
	}
	return findConversationIdByMessageIds(state, messageIds, deletedConversationId);
}

function deleteConversationsInSearch(
	state: EmailsStoreState,
	conversationIds: Array<string>
): void {
	const searchIds = state.searchIndexSlice.conversationListIndex;
	state.searchIndexSlice.conversationListIndex = searchIds.reduce<Array<string>>((acc, id) => {
		if (!conversationIds.includes(id)) {
			acc.push(id);
			return acc;
		}
		const replacingId = getReplacingConversationIdInSearch(state, id);
		if (
			replacingId &&
			!conversationIds.includes(replacingId) &&
			!acc.includes(replacingId) &&
			!searchIds.includes(replacingId)
		) {
			acc.push(replacingId);
		}
		return acc;
	}, []);
	conversationIds.forEach((id) => {
		delete state.populatedItemsSlice.conversations[id];
		delete state.populatedItemsSlice.conversationsStatus[id];
	});
}
function deleteMessagesInSearch(state: EmailsStoreState, messageIds: Array<string>): void {
	state.searchIndexSlice.messageListIndex = state.searchIndexSlice.messageListIndex.filter(
		(id) => !messageIds.includes(id)
	);
	messageIds.forEach((id) => {
		delete state.populatedItemsSlice.messages[id];
		delete state.populatedItemsSlice.messagesStatus[id];
		forEach(state.populatedItemsSlice.conversations, (conversation) => {
			state.populatedItemsSlice.conversations[conversation.id].messageIds = filter(
				conversation.messageIds,
				(messageId) => !messageIds.includes(messageId)
			);
		});
	});
}
function deleteMessagesFromConversation(ids: Array<string>, state: EmailsStoreState): void {
	forEach(state.populatedItemsSlice.conversations, (conversation) => {
		state.populatedItemsSlice.conversations[conversation.id].messageIds = filter(
			conversation.messageIds,
			(messageId) => !ids.includes(messageId)
		);
	});
}
function deleteMessagesInMessageIndexSlice(
	state: EmailsStoreState,
	messageIds: Array<string>
): void {
	const messageIdsSet = new Set(messageIds);
	state.messageIndexSlice.messageListIndex = state.messageIndexSlice.messageListIndex.filter(
		(id) => !messageIdsSet.has(id)
	);
}

function deleteMessagesInPopulatedItems(state: EmailsStoreState, messageIds: Array<string>): void {
	messageIds.forEach((id) => {
		delete state.populatedItemsSlice.messages[id];
	});
	deleteMessagesFromConversation(messageIds, state);
}
function deleteConversationsInConversationIndexSlice(
	state: EmailsStoreState,
	ids: Array<string>
): void {
	state.conversationIndexSlice.conversationListIndex =
		state.conversationIndexSlice.conversationListIndex.filter((id) => !ids.includes(id));
}

function deleteConversationsInPopulatedItems(state: EmailsStoreState, ids: Array<string>): void {
	ids.forEach((id) => {
		delete state.populatedItemsSlice.conversations[id];
	});
}
function handleNotifyDeleted(
	ids: Array<string>,
	useEmailsStore: UseBoundStore<StoreApi<EmailsStoreState>>
): void {
	useEmailsStore.setState(
		produce((state: EmailsStoreState) => {
			deleteConversationsInSearch(state, ids);
			deleteMessagesInSearch(state, ids);
			deleteMessagesInMessageIndexSlice(state, ids);
			deleteConversationsInConversationIndexSlice(state, ids);
			deleteMessagesInPopulatedItems(state, ids);
			deleteConversationsInPopulatedItems(state, ids);
		})
	);
}

/**
 * Updates the conversations in the application state with the modified conversation data.
 *
 * @param partialConversations - An array of normalized conversation objects containing the updates.
 * Each conversation must include an `id` and any other properties to merge with the existing state.
 *
 * @param useEmailsStore - A state management hook based on Zustand, which provides access
 * to and updates the `EmailsStoreState`. The store maintains the `populatedItemsSlice`
 * that tracks the conversation data.
 *
 * @remarks
 * - The `tags` property is explicitly replaced with the value from the `conversation` parameter.
 * - Other properties are merged into the existing data for the corresponding conversation.
 */
function handleNotifyConversationsModified(
	partialConversations: Array<NormalizedPartialConversation>,
	useEmailsStore: UseBoundStore<StoreApi<EmailsStoreState>>
): void {
	useEmailsStore.setState(
		produce(({ populatedItemsSlice }: EmailsStoreState) => {
			partialConversations.forEach((partialData) => {
				const existingConversation = populatedItemsSlice.conversations[partialData.id];
				if (existingConversation) {
					populatedItemsSlice.conversations[partialData.id] = {
						...existingConversation,
						...partialData,
						...(partialData.participants && {
							participants: keepKnownRecipients(
								existingConversation.participants,
								partialData.participants
							)
						})
					};
				}
			});
		})
	);
}

/**
 * Updates the messages in the application state with modified message data.
 *
 * @param partialMessages - An array of updated message objects, each containing an `id`
 * and other properties to update in the state.
 * @param useEmailsStore - A state management hook for accessing and updating the `EmailsStoreState`.
 */
function handleNotifyMessagesModified(
	partialMessages: Array<PartialIncompleteMessage>,
	useEmailsStore: UseBoundStore<StoreApi<EmailsStoreState>>
): void {
	useEmailsStore.setState(
		produce(({ populatedItemsSlice }: EmailsStoreState) => {
			partialMessages.forEach((partialData) => {
				const existingMessage = populatedItemsSlice.messages[partialData.id];
				if (existingMessage) {
					const { participants, ...changedFields } = partialData;
					populatedItemsSlice.messages[partialData.id] = {
						...existingMessage,
						...changedFields,
						...(participants?.length
							? {
									participants: keepKnownRecipients(
										existingMessage.participants ?? [],
										participants
									)
								}
							: {})
					};
				}
			});
		})
	);
}

/**
 * Handles the creation of notify messages by updating the application's email store state.
 *
 * This function processes incoming messages, updates the message slice, and ensures conversations
 * are updated with the new messages in the appropriate order.
 */
function handleNotifyMessagesCreated(
	messages: Array<MailMessage | IncompleteMessage>,
	useEmailsStore: UseBoundStore<StoreApi<EmailsStoreState>>
): void {
	const newMessageIds = messages.map((message) => message.id);

	function addMessagesToMessageSlice(state: EmailsStoreState): void {
		state.populatedItemsSlice.messages = messages.reduce((acc, msg) => {
			acc[msg.id] = msg;
			return acc;
		}, state.populatedItemsSlice.messages);
		state.messageIndexSlice.messageListIndex = Array.from(
			new Set([...newMessageIds, ...state.messageIndexSlice.messageListIndex])
		);
	}

	function getOrderedMessagesForConversation(
		convMessagesIds: Array<string>,
		message: IncompleteMessage
	): Array<string> {
		if (isConversationOrderDesc()) {
			return Array.from(new Set([message.id, ...convMessagesIds]));
		}
		return Array.from(new Set([...convMessagesIds, message.id]));
	}

	/**
	 * Returns the conversation list ordered by the date of each conversation in the given folder,
	 * the same date used by the server to sort the folder. Messages added outside the folder (e.g.
	 * drafts or sent replies) do not change it, so they don't move the conversation.
	 * Returns undefined when the folder is not sorted by date.
	 */
	function getOrderedConversationListIndex(
		state: EmailsStoreState,
		folderId: string,
		updatedConversationIds: Array<string>
	): Array<string> | undefined {
		const sortOrder = getUserSettings()?.prefs?.zimbraPrefSortOrder as string;
		const { sortType, sortDirection } = parseMessageSortingOptions(folderId, sortOrder);
		if (sortType !== 'date') {
			return undefined;
		}
		const folder = getFolder(folderId);
		const messagesParent = folder ? getMessagesParentForFolder(folder) : folderId;
		const { conversations, messages: storedMessages } = state.populatedItemsSlice;
		const conversationIds = Array.from(
			new Set([...state.conversationIndexSlice.conversationListIndex, ...updatedConversationIds])
		);
		return orderBy(
			conversationIds,
			(conversationId) => {
				const conversation = conversations[conversationId];
				if (!conversation) {
					return 0;
				}
				return getConversationDateInFolder(
					conversation,
					conversation.messageIds.map((messageId) => storedMessages[messageId]),
					messagesParent
				);
			},
			toLower(sortDirection) as 'asc' | 'desc'
		);
	}

	function addMessagesToConversation(state: EmailsStoreState): void {
		const updatedConversationIds: Array<string> = [];
		forEach(messages, (msg) => {
			const conversation = state.populatedItemsSlice.conversations?.[msg.conversation];
			if (msg?.conversation && msg?.id && msg?.parent && conversation) {
				const newMessages = conversation.messageIds.includes(msg.id)
					? conversation.messageIds
					: getOrderedMessagesForConversation(conversation.messageIds, msg);

				const conv = {
					[msg.conversation]: {
						...conversation,
						messageIds: newMessages,
						fragment: msg?.fragment ?? '',
						date: msg.date
					}
				};

				state.populatedItemsSlice.conversations = {
					...state.populatedItemsSlice.conversations,
					...conv
				};
				updatedConversationIds.push(msg.conversation);
			}
		});

		const regex = /\/folder\/([^/]+)(?:\/|$)/;
		const match = regex.exec(globalThis.location.pathname);
		const folderId = match?.[1] ? decodeURIComponent(match[1]) : undefined;
		if (folderId && updatedConversationIds.length > 0) {
			const orderedConversationListIndex = getOrderedConversationListIndex(
				state,
				folderId,
				updatedConversationIds
			);
			if (orderedConversationListIndex) {
				state.conversationIndexSlice.conversationListIndex = orderedConversationListIndex;
			}
		}
	}

	useEmailsStore.setState(
		produce((state: EmailsStoreState) => {
			addMessagesToMessageSlice(state);
			addMessagesToConversation(state);
		})
	);
}

// the virtual id of a single-message conversation, also of a shared account (<zid>:-<id>)
const VIRTUAL_CONVERSATION_ID = /(^|:)-\d+$/;

/**
 * When a single-message conversation (virtual negative id) receives its first reply, the server replaces
 * it with a new conversation. If the replaced one was loaded, the new one takes over its loaded state,
 * with the reply placed by the conversation order, so a view showing it keeps its messages as they are
 * (open or closed, scroll position) instead of loading it again: as when a reply joins any other
 * conversation. Returns the message ids of the new conversation in that order, or undefined when it
 * must be loaded again.
 */
function getMessageIdsTakingOverLoadedConversation(
	conversation: NormalizedConversation,
	storedConversations: Array<NormalizedConversation>,
	conversationsStatus: EmailsStoreState['populatedItemsSlice']['conversationsStatus']
): Array<string> | undefined {
	const replaced = storedConversations.find(
		(stored) =>
			VIRTUAL_CONVERSATION_ID.test(stored.id) &&
			conversationsStatus[stored.id] === API_REQUEST_STATUS.fulfilled &&
			stored.messageIds.some((messageId) => conversation.messageIds.includes(messageId))
	);
	if (!replaced) {
		return undefined;
	}
	const replies = conversation.messageIds.filter(
		(messageId) => !replaced.messageIds.includes(messageId)
	);
	// the dates of the replies are not stored yet: only a single reply newer than the replaced message
	// has a known place, anything else (an older message threaded with it) is loaded in the server's order
	if (replies.length !== 1 || conversation.date <= replaced.date) {
		return undefined;
	}
	return isConversationOrderDesc()
		? [...replies, ...replaced.messageIds]
		: [...replaced.messageIds, ...replies];
}

/**
 * Handles the creation of notify conversations by updating the application's email store state.
 * This function processes incoming conversations and updates the conversation slice and index
 * to include the new conversations.
 */
function handleNotifyConversationsCreated(
	conversations: Array<NormalizedConversation>,
	useEmailsStore: UseBoundStore<StoreApi<EmailsStoreState>>
): void {
	const newConversationIds = conversations.map((conv) => conv.id);
	// looked up on the plain state: scanning the draft would make immer proxy every stored conversation
	const storedConversations = Object.values(
		useEmailsStore.getState().populatedItemsSlice.conversations
	);
	const participantsById = conversations.reduce<
		Record<string, NormalizedConversation['participants']>
	>((acc, conversation) => {
		const messageIds = new Set(conversation.messageIds);
		acc[conversation.id] = storedConversations
			.filter((known) => known.messageIds.some((id) => messageIds.has(id)))
			.reduce(
				(participants, replaced) => keepKnownRecipients(replaced.participants, participants),
				conversation.participants
			);
		return acc;
	}, {});
	const { conversationsStatus } = useEmailsStore.getState().populatedItemsSlice;
	const takenOverMessageIdsById = conversations.reduce<Record<string, Array<string>>>(
		(acc, conversation) => {
			const messageIds = getMessageIdsTakingOverLoadedConversation(
				conversation,
				storedConversations,
				conversationsStatus
			);
			if (messageIds) {
				acc[conversation.id] = messageIds;
			}
			return acc;
		},
		{}
	);
	useEmailsStore.setState(
		produce(({ populatedItemsSlice, conversationIndexSlice }: EmailsStoreState) => {
			populatedItemsSlice.conversations = conversations.reduce((acc, conversation) => {
				acc[conversation.id] = {
					...conversation,
					participants: participantsById[conversation.id],
					messageIds: takenOverMessageIdsById[conversation.id] ?? conversation.messageIds
				};
				return acc;
			}, populatedItemsSlice.conversations);
			Object.keys(takenOverMessageIdsById).forEach((conversationId) => {
				populatedItemsSlice.conversationsStatus[conversationId] = API_REQUEST_STATUS.fulfilled;
			});
			conversationIndexSlice.conversationListIndex = Array.from(
				new Set([...newConversationIds, ...conversationIndexSlice.conversationListIndex])
			);
		})
	);
}

export const syncDataHandlerUtils = {
	findConversationIdByMessageIds,
	handleNotifyDeleted,
	handleNotifyMessagesModified,
	handleNotifyConversationsModified,
	handleNotifyConversationsCreated,
	handleNotifyMessagesCreated
};
