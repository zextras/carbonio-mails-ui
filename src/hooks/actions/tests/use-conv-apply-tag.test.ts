/*
 * SPDX-FileCopyrightText: 2024 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { act, screen } from '@testing-library/react';
import { FOLDERS, useTagStore } from '@zextras/carbonio-ui-commons';
import { find, forEach } from 'lodash';

import { setupHook } from '@test-setup';
import { createSoapAPIInterceptor } from '@test-utils/network/msw/create-api-interceptor';
import {
	generateConversation,
	populateConversationInEmailStore
} from '__test__/generators/generateConversation';
import { FOLDERS_DESCRIPTORS } from 'constants/index';
import {
	useConvApplyTagDescriptor,
	useConvApplyTagSubDescriptors
} from 'hooks/actions/use-conv-apply-tag';
import { ConvActionRequest } from 'types/soap/conv-action';
import { MsgActionRequest } from 'types/soap/msg-action';

const tagA = { id: '1', name: 'a', label: 'a', color: 3 };
const tagB = { id: '2', name: 'b', label: 'b', color: 3 };
const tagC = { id: '3', name: 'c', label: 'c', color: 3 };

describe('useConvApplyTag', () => {
	const conv = generateConversation();
	describe('Descriptor', () => {
		it('Should return an object with specific id, icon, label and 2 functions', () => {
			useTagStore.setState({ tags: { [tagA.id]: tagA } });

			const { result } = setupHook(useConvApplyTagDescriptor, {
				initialProps: [{ ids: [conv.id], folderId: FOLDERS.INBOX, conversationTags: ['1'] }]
			});

			expect(result.current).toEqual({
				id: 'conversation-apply-tag',
				icon: 'TagsMoreOutline',
				label: 'Tag',
				items: [
					expect.objectContaining({
						execute: expect.any(Function),
						canExecute: expect.any(Function),
						color: 3,
						icon: expect.any(String),
						id: '1',
						label: 'a'
					})
				]
			});
		});
	});

	describe('SubDescriptors', () => {
		it('Should carry the custom color of the tag', () => {
			useTagStore.setState({ tags: { t1: { id: 't1', name: 'custom', rgb: '#abcdef' } } });
			const {
				result: { current: descriptor }
			} = setupHook(useConvApplyTagSubDescriptors, {
				initialProps: [{ ids: [conv.id], folderId: FOLDERS.INBOX, conversationTags: [] }]
			});
			expect(descriptor[0]).toEqual(expect.objectContaining({ id: 't1', rgb: '#abcdef' }));
		});

		it('Should return an object with specific icon if conversation does not contains the tag', () => {
			useTagStore.setState({ tags: { [tagA.id]: tagA } });
			const {
				result: { current: descriptor }
			} = setupHook(useConvApplyTagSubDescriptors, {
				initialProps: [{ ids: [conv.id], folderId: FOLDERS.INBOX, conversationTags: [] }]
			});
			expect(descriptor[0]).toEqual(
				expect.objectContaining({
					canExecute: expect.any(Function),
					execute: expect.any(Function),
					color: expect.any(Number),
					icon: 'Tag',
					id: expect.any(String),
					label: expect.any(String)
				})
			);
		});
		it('Should return an object with specific icon if conversation contains the tag', () => {
			useTagStore.setState({ tags: { [tagA.id]: tagA } });
			const {
				result: { current: descriptor }
			} = setupHook(useConvApplyTagSubDescriptors, {
				initialProps: [{ ids: [conv.id], folderId: FOLDERS.INBOX, conversationTags: ['1'] }]
			});
			expect(descriptor[0]).toEqual({
				canExecute: expect.any(Function),
				execute: expect.any(Function),
				color: expect.any(Number),
				icon: 'TagOutline',
				id: expect.any(String),
				label: expect.any(String)
			});
		});
		it('Should return a descriptor for every existing tag', () => {
			const tags = { [tagA.id]: tagA, [tagB.id]: tagB, [tagC.id]: tagC };
			useTagStore.setState({ tags });
			const {
				result: { current: descriptor }
			} = setupHook(useConvApplyTagDescriptor, {
				initialProps: [
					{ ids: [conv.id], folderId: FOLDERS.INBOX, conversationTags: ['1', '2', '3'] }
				]
			});

			expect(descriptor.items).toHaveLength(3);
			forEach(tags, (tag) => {
				const item = find(descriptor.items, (subDescriptor) => subDescriptor.id === tag.id);
				expect(item).toBeDefined();
			});
		});
		describe('canExecute', () => {
			it.each`
				folder                              | assertion
				${FOLDERS_DESCRIPTORS.INBOX}        | ${true}
				${FOLDERS_DESCRIPTORS.SENT}         | ${true}
				${FOLDERS_DESCRIPTORS.DRAFTS}       | ${true}
				${FOLDERS_DESCRIPTORS.TRASH}        | ${true}
				${FOLDERS_DESCRIPTORS.SPAM}         | ${false}
				${FOLDERS_DESCRIPTORS.USER_DEFINED} | ${true}
			`(`should return $assertion if the folder is $folder.desc`, ({ folder, assertion }) => {
				const tags = {
					'1': {
						id: '1',
						name: 'tag 1'
					}
				};

				useTagStore.setState({ tags });
				const {
					result: { current: descriptor }
				} = setupHook(useConvApplyTagSubDescriptors, {
					initialProps: [{ ids: [conv.id], folderId: folder.id, conversationTags: ['1'] }]
				});

				expect(descriptor[0].canExecute()).toEqual(assertion);
			});
		});
		describe('canExecute', () => {
			it('should call the API to remove the tag from the conversation', async () => {
				const tags = {
					'1': {
						id: '1',
						name: 'tag 1'
					}
				};

				useTagStore.setState({ tags });
				const interceptor = createSoapAPIInterceptor<ConvActionRequest>('ConvAction');
				const {
					result: { current: descriptor }
				} = setupHook(useConvApplyTagSubDescriptors, {
					initialProps: [{ ids: [conv.id], folderId: FOLDERS.INBOX, conversationTags: ['1'] }]
				});

				await act(async () => {
					descriptor[0].execute();
				});
				const requestParameter = await interceptor;
				expect(requestParameter.action.id).toBe(conv.id);
				expect(requestParameter.action.op).toBe('!tag');
				expect(requestParameter.action.l).toBeUndefined();
			});
			it('should call the API to add the tag from the conversation', async () => {
				const tags = {
					'1': {
						id: '1',
						name: 'tag 1'
					}
				};
				useTagStore.setState({ tags });
				const interceptor = createSoapAPIInterceptor<ConvActionRequest>('ConvAction');
				const {
					result: { current: descriptor }
				} = setupHook(useConvApplyTagSubDescriptors, {
					initialProps: [{ ids: [conv.id], folderId: FOLDERS.INBOX, conversationTags: [] }]
				});

				await act(async () => {
					descriptor[0].execute();
				});
				const requestParameter = await interceptor;
				expect(requestParameter.action.id).toBe(conv.id);
				expect(requestParameter.action.op).toBe('tag');
				expect(requestParameter.action.l).toBeUndefined();
			});
		});
		describe('feedback', () => {
			const client = { id: '1', name: 'Client' };

			it('applying says "applied", without Undo', async () => {
				useTagStore.setState({ tags: { '1': client } });
				createSoapAPIInterceptor<ConvActionRequest>('ConvAction');
				const {
					result: { current: descriptor }
				} = setupHook(useConvApplyTagSubDescriptors, {
					initialProps: [{ ids: ['20'], folderId: FOLDERS.INBOX, conversationTags: [] }]
				});

				act(() => {
					descriptor[0].execute();
				});

				expect(await screen.findByText('"Client" tag applied')).toBeInTheDocument();
				expect(screen.queryByRole('button', { name: /undo/i })).not.toBeInTheDocument();
			});

			it('removing offers Undo, which tags again only the messages that had the tag', async () => {
				useTagStore.setState({ tags: { '1': client } });
				await act(() =>
					populateConversationInEmailStore({
						conversationParams: { id: '20' },
						messageGeneratorParams: [
							{ id: '1', tags: ['1'] },
							{ id: '2', tags: [] }
						]
					})
				);
				const removal = createSoapAPIInterceptor<ConvActionRequest>('ConvAction');
				const {
					result: { current: descriptor },
					user
				} = setupHook(useConvApplyTagSubDescriptors, {
					initialProps: [{ ids: ['20'], folderId: FOLDERS.INBOX, conversationTags: ['1'] }]
				});

				act(() => {
					descriptor[0].execute();
				});
				expect((await removal).action).toEqual(
					expect.objectContaining({ id: '20', op: '!tag', tn: 'Client' })
				);
				expect(await screen.findByText('"Client" tag removed')).toBeInTheDocument();
				const undo = createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
				await user.click(screen.getByRole('button', { name: /undo/i }));
				expect((await undo).action).toEqual(
					expect.objectContaining({ id: '1', op: 'tag', tn: 'Client' })
				);
			});

			it('Undo on several conversations, one not loaded, tags them all again', async () => {
				useTagStore.setState({ tags: { '1': client } });
				await act(() =>
					populateConversationInEmailStore({
						conversationParams: { id: '20' },
						messageGeneratorParams: [{ id: '1', tags: ['1'] }]
					})
				);
				createSoapAPIInterceptor<ConvActionRequest>('ConvAction');
				const {
					result: { current: descriptor },
					user
				} = setupHook(useConvApplyTagSubDescriptors, {
					initialProps: [{ ids: ['20', '21'], folderId: FOLDERS.INBOX, conversationTags: ['1'] }]
				});
				act(() => {
					descriptor[0].execute();
				});
				await screen.findByText('"Client" tag removed');

				const undo = createSoapAPIInterceptor<ConvActionRequest>('ConvAction');
				await user.click(screen.getByRole('button', { name: /undo/i }));

				expect((await undo).action).toEqual(
					expect.objectContaining({ id: '20,21', op: 'tag', tn: 'Client' })
				);
			});
		});
	});
});
