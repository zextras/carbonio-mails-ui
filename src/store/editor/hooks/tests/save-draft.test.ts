/*
 * SPDX-FileCopyrightText: 2024 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { act, screen } from '@testing-library/react';
import * as shell from '@zextras/carbonio-shell-ui';
import { HttpResponse } from 'msw';

import { setupHook } from '@test-setup';
import {
	APIInterceptor,
	createAPIInterceptor
} from '@test-utils/network/msw/create-api-interceptor';
import { setupEditorStore } from '__test__/generators/editor-store';
import { generateNewMessageEditor } from 'store/editor/editor-generators';
import { useEditorDraftSave, useSaveDraftFromEditor } from 'store/editor/hooks/save-draft';
import { MailsEditorV2 } from 'types/editor';

const setSaveDraftDelaySetting = (value: string | undefined): void => {
	vi.spyOn(shell, 'getUserSettings').mockImplementation(
		vi.fn(() => ({
			attrs: {},
			prefs: {
				zimbraPrefAutoSaveDraftInterval: value
			},
			props: []
		}))
	);
};

const unSetSaveDraftDelaySetting = (): void => {
	setSaveDraftDelaySetting(undefined);
};
const setupSaveDraftTest = (): { editor: MailsEditorV2 } => {
	const editor = generateNewMessageEditor();
	setupEditorStore({ editors: [editor] });
	return {
		editor
	};
};
const setupSaveDraftApi = (): { saveDraftApi: APIInterceptor } => ({
	saveDraftApi: createAPIInterceptor('post', '/service/soap/SaveDraftRequest', HttpResponse.json())
});

const expectedCallsAfterSeconds = async ({
	seconds,
	api,
	calls
}: {
	seconds: number;
	api: APIInterceptor;
	calls: number;
}): Promise<void> => {
	await vi.advanceTimersByTimeAsync(seconds * 1000);
	expect(api.getCalledTimes()).toBe(calls);
};

describe('useEditorDraftSave', () => {
	it('should return an object with specific data and callbacks', () => {
		const { editor } = setupSaveDraftTest();
		const { result: hookResult } = setupHook(useEditorDraftSave, {
			initialProps: [editor.id]
		});

		expect(hookResult.current).toEqual({
			status: {
				allowed: true
			},
			saveDraft: expect.anything()
		});
	});

	describe('Immediate save draft', () => {
		it('calls the SaveDraft immediately', async () => {
			const { editor } = setupSaveDraftTest();
			const { result: hookResult } = setupHook(useSaveDraftFromEditor, {
				initialProps: [editor.id]
			});
			const { saveDraftApi } = setupSaveDraftApi();

			act(() => hookResult.current.immediateSaveDraft());
			// Well, "Almost!" immediately
			await vi.advanceTimersByTimeAsync(100);
			expect(saveDraftApi.getCalledTimes()).toBe(1);
		});
	});
	describe('Save draft failure', () => {
		const respondWithFault = (code: string, reason: string): void => {
			createAPIInterceptor(
				'post',
				'/service/soap/SaveDraftRequest',
				HttpResponse.json({
					Body: { Fault: { Detail: { Error: { Code: code } }, Reason: { Text: reason } } }
				})
			);
		};

		it('tells the user the reason when the server reports a known error', async () => {
			const { editor } = setupSaveDraftTest();
			const { result: hookResult } = setupHook(useSaveDraftFromEditor, {
				initialProps: [editor.id]
			});
			respondWithFault('service.FAILURE', 'quota service unavailable: not reachable');

			act(() => hookResult.current.immediateSaveDraft());
			await vi.advanceTimersByTimeAsync(100);

			expect(
				screen.getByText(
					'The storage quota service is temporarily unavailable. Please try again in a few moments'
				)
			).toBeInTheDocument();
			expect(screen.queryByText('Something went wrong, please try again')).not.toBeInTheDocument();
		});

		it('tells the user the reason when the response is not a valid JSON', async () => {
			const { editor } = setupSaveDraftTest();
			const { result: hookResult } = setupHook(useSaveDraftFromEditor, {
				initialProps: [editor.id]
			});
			createAPIInterceptor(
				'post',
				'/service/soap/SaveDraftRequest',
				new HttpResponse('<html>Bad Gateway</html>', { status: 502 })
			);

			act(() => hookResult.current.immediateSaveDraft());
			await vi.advanceTimersByTimeAsync(100);

			expect(
				screen.getByText(
					'The server sent an unexpected response. Please try again in a few moments'
				)
			).toBeInTheDocument();
		});

		it('keeps the generic message when the error is not known', async () => {
			const { editor } = setupSaveDraftTest();
			const { result: hookResult } = setupHook(useSaveDraftFromEditor, {
				initialProps: [editor.id]
			});
			respondWithFault('some.other.error', '');

			act(() => hookResult.current.immediateSaveDraft());
			await vi.advanceTimersByTimeAsync(100);

			expect(screen.getByText('Something went wrong, please try again')).toBeInTheDocument();
		});
	});
	describe('Debounced save draft', () => {
		it('calls the SaveDraft after 2s by default', async () => {
			unSetSaveDraftDelaySetting();
			const { editor } = setupSaveDraftTest();
			const { result: hookResult } = setupHook(useSaveDraftFromEditor, {
				initialProps: [editor.id]
			});
			const { saveDraftApi } = setupSaveDraftApi();

			act(() => hookResult.current.debouncedSaveDraft());
			await expectedCallsAfterSeconds({ seconds: 0, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 1, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 1, api: saveDraftApi, calls: 1 });
		});
		it('stops the previous save draft call when invoked again', async () => {
			unSetSaveDraftDelaySetting();
			const { editor } = setupSaveDraftTest();
			const { result: hookResult } = setupHook(useSaveDraftFromEditor, {
				initialProps: [editor.id]
			});
			const { saveDraftApi } = setupSaveDraftApi();

			act(() => hookResult.current.debouncedSaveDraft());
			await expectedCallsAfterSeconds({ seconds: 0, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 1, api: saveDraftApi, calls: 0 });
			act(() => hookResult.current.debouncedSaveDraft());
			await expectedCallsAfterSeconds({ seconds: 0, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 1, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 1, api: saveDraftApi, calls: 1 });
		});
	});

	describe('Save draft delay based on settings', () => {
		it('calls SaveDraft after 1s if save draft setting is 1s (less than default)', async () => {
			setSaveDraftDelaySetting('1s');
			const { editor } = setupSaveDraftTest();
			const { result: hookResult } = setupHook(useSaveDraftFromEditor, {
				initialProps: [editor.id]
			});
			const { saveDraftApi } = setupSaveDraftApi();

			act(() => hookResult.current.debouncedSaveDraft());
			await expectedCallsAfterSeconds({ seconds: 0, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 1, api: saveDraftApi, calls: 1 });
		});
		it('calls SaveDraft after 3s if save draft setting is 3s (more than default)', async () => {
			setSaveDraftDelaySetting('3s');
			const { editor } = setupSaveDraftTest();
			const { result: hookResult } = setupHook(useSaveDraftFromEditor, {
				initialProps: [editor.id]
			});
			const { saveDraftApi } = setupSaveDraftApi();

			act(() => hookResult.current.debouncedSaveDraft());
			await expectedCallsAfterSeconds({ seconds: 0, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 2, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 1, api: saveDraftApi, calls: 1 });
		});
		it('calls SaveDraft after 2s if save draft setting is not set', async () => {
			unSetSaveDraftDelaySetting();
			const { editor } = setupSaveDraftTest();
			const { result: hookResult } = setupHook(useSaveDraftFromEditor, {
				initialProps: [editor.id]
			});
			const { saveDraftApi } = setupSaveDraftApi();

			act(() => hookResult.current.debouncedSaveDraft());
			await expectedCallsAfterSeconds({ seconds: 0, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 1, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 2, api: saveDraftApi, calls: 1 });
		});

		it('calls SaveDraft after 2s (default) if save draft setting is 0s', async () => {
			setSaveDraftDelaySetting('0s');
			const { editor } = setupSaveDraftTest();
			const { result: hookResult } = setupHook(useSaveDraftFromEditor, {
				initialProps: [editor.id]
			});
			const { saveDraftApi } = setupSaveDraftApi();

			act(() => hookResult.current.debouncedSaveDraft());
			await expectedCallsAfterSeconds({ seconds: 0, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 1, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 1, api: saveDraftApi, calls: 1 });
		});
		it('calls SaveDraft after 2s if save draft setting is 0', async () => {
			setSaveDraftDelaySetting('0');
			const { editor } = setupSaveDraftTest();
			const { result: hookResult } = setupHook(useSaveDraftFromEditor, {
				initialProps: [editor.id]
			});
			const { saveDraftApi } = setupSaveDraftApi();

			act(() => hookResult.current.debouncedSaveDraft());
			await expectedCallsAfterSeconds({ seconds: 0, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 1, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 2, api: saveDraftApi, calls: 1 });
		});
		it('calls SaveDraft after 2m if save draft setting is 2m (minutes)', async () => {
			setSaveDraftDelaySetting('2m');
			const { editor } = setupSaveDraftTest();
			const { result: hookResult } = setupHook(useSaveDraftFromEditor, {
				initialProps: [editor.id]
			});
			const { saveDraftApi } = setupSaveDraftApi();

			act(() => hookResult.current.debouncedSaveDraft());
			await expectedCallsAfterSeconds({ seconds: 0, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 119, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 1, api: saveDraftApi, calls: 1 });
		});
		it('calls SaveDraft after 2s if save draft setting has no unit and is not 0', async () => {
			setSaveDraftDelaySetting('100');
			const { editor } = setupSaveDraftTest();
			const { result: hookResult } = setupHook(useSaveDraftFromEditor, {
				initialProps: [editor.id]
			});
			const { saveDraftApi } = setupSaveDraftApi();

			act(() => hookResult.current.debouncedSaveDraft());
			await expectedCallsAfterSeconds({ seconds: 0, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 1, api: saveDraftApi, calls: 0 });
			await expectedCallsAfterSeconds({ seconds: 2, api: saveDraftApi, calls: 1 });
		});
	});
});
