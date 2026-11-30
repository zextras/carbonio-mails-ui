/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { act, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';

import { setupHook } from '@test-setup';
import { createSoapAPIInterceptor } from '@test-utils/network/msw/create-api-interceptor';
import { populateConversationInEmailStore } from '__test__/generators/generateConversation';
import { populateMessagesInEmailStore } from '__test__/generators/generateMessage';
import { getSetupServer } from '__test__/vitest-setup';
import { getMessagesWithTag, useTagPillActions } from 'hooks/use-tag-pill-actions';
import { updateConversations } from 'store/emails/store';
import { ConvActionRequest } from 'types/soap/conv-action';
import { MsgActionRequest } from 'types/soap/msg-action';

const MSG_ACTION_URL = '/service/soap/MsgActionRequest';
const PERSONAL_REMOVED = '"Personal" tag removed';
const PERSONAL = { id: '1', name: 'Personal' };

describe('useTagPillActions', () => {
	test('removing a tag from a message sends !tag for that message and offers Undo', async () => {
		const interceptor = createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
		const { result, user } = setupHook(useTagPillActions, {
			initialProps: [{ kind: 'message', ids: ['10'] }]
		});

		act(() => result.current.removeTag('Urgent'));

		const request = await interceptor;
		expect(request.action).toEqual(expect.objectContaining({ id: '10', op: '!tag', tn: 'Urgent' }));
		expect(await screen.findByText('"Urgent" tag removed')).toBeInTheDocument();

		const undo = createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
		await user.click(screen.getByRole('button', { name: /undo/i }));
		expect((await undo).action).toEqual(
			expect.objectContaining({ id: '10', op: 'tag', tn: 'Urgent' })
		);
	});

	test('Undo calls back after the tag is applied again', async () => {
		createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
		const onUndo = vi.fn();
		const { result, user } = setupHook(useTagPillActions, {
			initialProps: [{ kind: 'message', ids: ['10'] }]
		});

		act(() => result.current.removeTag('Urgent', { onUndo }));
		const undoButton = await screen.findByRole('button', { name: /undo/i });
		const undo = createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
		await user.click(undoButton);
		await undo;

		await vi.waitFor(() => expect(onUndo).toHaveBeenCalledTimes(1));
	});

	test('an Undo that succeeds says the tag is applied again, also to screen readers', async () => {
		createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
		const { result, user } = setupHook(useTagPillActions, {
			initialProps: [{ kind: 'message', ids: ['10'] }]
		});

		act(() => result.current.removeTag('Urgent'));
		const undoButton = await screen.findByRole('button', { name: /undo/i });
		const undo = createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
		await user.click(undoButton);
		await undo;

		expect(await screen.findByText('"Urgent" tag applied')).toBeInTheDocument();
		act(() => {
			vi.advanceTimersByTime(200);
		});
		expect(screen.getByRole('status')).toHaveTextContent(/^"Urgent" tag applied$/);
	});

	test('an Undo answered after another removal keeps the Undo of that removal', async () => {
		createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
		const onUndo = vi.fn();
		const { result, user } = setupHook(useTagPillActions, {
			initialProps: [{ kind: 'message', ids: ['10'] }]
		});

		act(() => result.current.removeTag('Urgent', { onUndo }));
		const undoButton = await screen.findByRole('button', { name: /undo/i });
		let answerUndo = (): void => undefined;
		const undoAnswered = new Promise<void>((resolve) => {
			answerUndo = resolve;
		});
		// Only the Undo (op "tag") waits: the next removal (op "!tag") is answered at once
		getSetupServer().use(
			http.post(MSG_ACTION_URL, async ({ request }) => {
				const body = (await request.json()) as {
					Body: { MsgActionRequest: MsgActionRequest };
				};
				if (body.Body.MsgActionRequest.action.op === 'tag') {
					await undoAnswered;
				}
				return HttpResponse.json({ Body: { MsgActionResponse: {} } });
			})
		);
		await user.click(undoButton);
		act(() => result.current.removeTag('Personal'));
		expect(await screen.findByText(PERSONAL_REMOVED)).toBeInTheDocument();

		answerUndo();
		await vi.waitFor(() => expect(onUndo).toHaveBeenCalledTimes(1));

		expect(screen.getByText(PERSONAL_REMOVED)).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /undo/i })).toBeInTheDocument();
		expect(screen.queryByText(/tag applied/)).not.toBeInTheDocument();
	});

	describe('the Undo snackbar', () => {
		const REMOVED = '"Urgent" tag removed';
		const advance = (ms: number): void => {
			act(() => {
				vi.advanceTimersByTime(ms);
			});
		};
		const removeUrgent = async (): Promise<ReturnType<typeof setupHook>['user']> => {
			createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
			const { result, user } = setupHook(useTagPillActions, {
				initialProps: [{ kind: 'message', ids: ['10'] }]
			});
			act(() => result.current.removeTag('Urgent'));
			await screen.findByText(REMOVED);
			return user;
		};

		test('is read by screen readers, with its UNDO', async () => {
			await removeUrgent();

			advance(200);

			expect(screen.getByRole('status')).toHaveTextContent(`${REMOVED}. Undo`);
		});

		test('a second removal is read alone', async () => {
			const { result } = setupHook(useTagPillActions, {
				initialProps: [{ kind: 'message', ids: ['10'] }]
			});
			createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
			act(() => result.current.removeTag('Urgent'));
			await screen.findByText(REMOVED);
			createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
			act(() => result.current.removeTag('Client'));
			await screen.findByText('"Client" tag removed');

			advance(200);

			expect(screen.getByRole('status')).toHaveTextContent(/^"Client" tag removed\. Undo$/);
		});

		test('is no longer in the page once read', async () => {
			await removeUrgent();
			advance(200);

			advance(5100);

			expect(screen.getByRole('status')).toBeEmptyDOMElement();
		});

		test('goes after 5 seconds', async () => {
			await removeUrgent();

			advance(5100);

			expect(screen.queryByText(REMOVED)).not.toBeInTheDocument();
		});

		test('waits while the pointer is on it, then gives 5 more seconds', async () => {
			const user = await removeUrgent();

			await user.hover(screen.getByText(REMOVED));
			advance(10000);
			expect(screen.getByRole('button', { name: /undo/i })).toBeVisible();

			await user.unhover(screen.getByText(REMOVED));
			advance(4000);
			expect(screen.getByText(REMOVED)).toBeInTheDocument();
			advance(1100);
			expect(screen.queryByText(REMOVED)).not.toBeInTheDocument();
		});

		test('waits while UNDO has the focus', async () => {
			await removeUrgent();

			act(() => screen.getByRole('button', { name: /undo/i }).focus());
			advance(10000);

			expect(screen.getByRole('button', { name: /undo/i })).toHaveFocus();
		});

		test('the pointer leaving does not start the time while UNDO still has the focus', async () => {
			const user = await removeUrgent();

			await user.hover(screen.getByText(REMOVED));
			act(() => screen.getByRole('button', { name: /undo/i }).focus());
			await user.unhover(screen.getByText(REMOVED));
			advance(10000);

			expect(screen.getByRole('button', { name: /undo/i })).toBeVisible();
		});
	});

	test('an Undo that fails shows the error and does not call back', async () => {
		createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
		const onUndo = vi.fn();
		const { result, user } = setupHook(useTagPillActions, {
			initialProps: [{ kind: 'message', ids: ['10'] }]
		});

		act(() => result.current.removeTag('Urgent', { onUndo }));
		const undoButton = await screen.findByRole('button', { name: /undo/i });
		getSetupServer().use(http.post(MSG_ACTION_URL, () => HttpResponse.error()));
		await user.click(undoButton);

		expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
		expect(onUndo).not.toHaveBeenCalled();
		act(() => {
			vi.advanceTimersByTime(200);
		});
		expect(screen.getByRole('status')).not.toHaveTextContent(/applied/);
	});

	test('removing a tag from a conversation sends !tag for the whole conversation', async () => {
		const interceptor = createSoapAPIInterceptor<ConvActionRequest>('ConvAction');
		const { result } = setupHook(useTagPillActions, {
			initialProps: [{ kind: 'conversation', ids: ['20'] }]
		});

		act(() => result.current.removeTag('Client'));

		expect((await interceptor).action).toEqual(
			expect.objectContaining({ id: '20', op: '!tag', tn: 'Client' })
		);
	});

	test('a failed removal shows the error and calls back, without Undo', async () => {
		getSetupServer().use(
			http.post(MSG_ACTION_URL, () =>
				HttpResponse.json({ Body: { Fault: { Reason: { Text: 'no such tag' } } } })
			)
		);
		const onError = vi.fn();
		const { result } = setupHook(useTagPillActions, {
			initialProps: [{ kind: 'message', ids: ['10'] }]
		});

		act(() => result.current.removeTag('Urgent', { onError }));

		expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
		expect(onError).toHaveBeenCalledTimes(1);
		expect(screen.queryByRole('button', { name: /undo/i })).not.toBeInTheDocument();
	});

	test('a removal that never reaches the server shows the error and calls back', async () => {
		getSetupServer().use(http.post(MSG_ACTION_URL, () => HttpResponse.error()));
		const onError = vi.fn();
		const { result } = setupHook(useTagPillActions, {
			initialProps: [{ kind: 'message', ids: ['10'] }]
		});

		act(() => result.current.removeTag('Urgent', { onError }));

		expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
		expect(onError).toHaveBeenCalledTimes(1);
	});

	test('a check in a tag menu applies the tag and says so, without Undo, also to screen readers', async () => {
		const apply = createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
		const { result } = setupHook(useTagPillActions, {
			initialProps: [{ kind: 'message', ids: ['10'] }]
		});

		act(() => result.current.toggleMenuTag(PERSONAL, false));

		expect((await apply).action).toEqual(
			expect.objectContaining({ id: '10', op: 'tag', tn: 'Personal' })
		);
		expect(await screen.findByText('"Personal" tag applied')).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /undo/i })).not.toBeInTheDocument();
		act(() => {
			vi.advanceTimersByTime(200);
		});
		expect(screen.getByRole('status')).toHaveTextContent(/^"Personal" tag applied$/);
	});

	test('an uncheck in a tag menu removes the tag with Undo, which tags again only the messages that had it', async () => {
		await act(() =>
			populateConversationInEmailStore({
				conversationParams: { id: '20' },
				messageGeneratorParams: [
					{ id: '10', tags: [] },
					{ id: '11', tags: [PERSONAL.id] }
				]
			})
		);
		const remove = createSoapAPIInterceptor<ConvActionRequest>('ConvAction');
		const { result, user } = setupHook(useTagPillActions, {
			initialProps: [{ kind: 'conversation', ids: ['20'] }]
		});

		act(() => result.current.toggleMenuTag(PERSONAL, true));

		expect((await remove).action).toEqual(
			expect.objectContaining({ id: '20', op: '!tag', tn: 'Personal' })
		);
		expect(await screen.findByText(PERSONAL_REMOVED)).toBeInTheDocument();
		const undo = createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
		await user.click(screen.getByRole('button', { name: /undo/i }));
		expect((await undo).action).toEqual(
			expect.objectContaining({ id: '11', op: 'tag', tn: 'Personal' })
		);
	});

	test('a check replaces the snackbar of the one before', async () => {
		createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
		const { result } = setupHook(useTagPillActions, {
			initialProps: [{ kind: 'message', ids: ['10'] }]
		});
		act(() => result.current.toggleMenuTag(PERSONAL, true));
		await screen.findByText(PERSONAL_REMOVED);

		createSoapAPIInterceptor<MsgActionRequest>('MsgAction');
		act(() => result.current.toggleMenuTag({ id: '2', name: 'Client' }, false));

		expect(await screen.findByText('"Client" tag applied')).toBeInTheDocument();
		await vi.waitFor(() => expect(screen.queryByText(PERSONAL_REMOVED)).not.toBeInTheDocument());
	});

	test('a toggle the server refuses shows the error', async () => {
		getSetupServer().use(
			http.post(MSG_ACTION_URL, () =>
				HttpResponse.json({ Body: { Fault: { Reason: { Text: 'no such tag' } } } })
			)
		);
		const { result } = setupHook(useTagPillActions, {
			initialProps: [{ kind: 'message', ids: ['10'] }]
		});

		act(() => result.current.toggleMenuTag(PERSONAL, false));

		expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
	});

	describe('where Undo puts the tag back', () => {
		const inStore = (fill: () => void): Promise<void> =>
			act(async () => {
				fill();
			});

		test('the messages of a conversation that have it', async () => {
			await inStore(() =>
				populateConversationInEmailStore({
					conversationParams: { id: '20' },
					messageGeneratorParams: [
						{ id: '1', tags: ['1'] },
						{ id: '2', tags: [] }
					]
				})
			);

			expect(getMessagesWithTag({ kind: 'conversation', ids: ['20'] }, '1')).toEqual(['1']);
		});

		test('the whole target when a message of the conversation is not loaded', async () => {
			await inStore(() => {
				const { conversation } = populateConversationInEmailStore({
					conversationParams: { id: '20' },
					messageGeneratorParams: [{ id: '1', tags: ['1'] }]
				});
				updateConversations([{ ...conversation, messageIds: ['1', '2'] }]);
			});

			expect(getMessagesWithTag({ kind: 'conversation', ids: ['20'] }, '1')).toEqual([]);
		});

		test('the whole target when no loaded message has it', async () => {
			await inStore(() =>
				populateConversationInEmailStore({
					conversationParams: { id: '20' },
					messageGeneratorParams: [{ id: '1', tags: [] }]
				})
			);

			expect(getMessagesWithTag({ kind: 'conversation', ids: ['20'] }, '1')).toEqual([]);
		});

		test('the selected messages that have it, or the whole target when one is not loaded', async () => {
			await inStore(() =>
				populateMessagesInEmailStore({
					messageGeneratorParams: [
						{ id: '10', tags: ['1'] },
						{ id: '11', tags: ['1'] }
					]
				})
			);

			expect(getMessagesWithTag({ kind: 'message', ids: ['10', '11'] }, '1')).toEqual(['10', '11']);
			expect(getMessagesWithTag({ kind: 'message', ids: ['10', '12'] }, '1')).toEqual([]);
		});
	});
});
