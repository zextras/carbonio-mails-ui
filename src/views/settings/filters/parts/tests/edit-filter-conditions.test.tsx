/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import React, { act } from 'react';

import { screen, within } from '@testing-library/react';
import { omit } from 'lodash';

import { setupTest, UserEvent } from '@test-setup';
import { Filter, FilterTestLists } from 'types/filters';
import { ModifyFilterModal } from 'views/settings/filters/parts/modify-filter/modify-filter-modal';

const FILTER_CONDITIONS = 'filter-conditions';
const CONTENT_TYPE = 'Content-Type';
const READ_RECEIPT_TYPE = 'message/disposition-notification';

const savedFilter = (tests: FilterTestLists): Filter => ({
	name: 'saved',
	active: true,
	filterTests: [{ condition: 'anyof', ...tests }],
	filterActions: [{ actionKeep: [{}] }]
});

const conditions = (): HTMLElement => screen.getByTestId(FILTER_CONDITIONS);

/** Opens the select that shows `current` in the conditions and picks `option` */
const pick = async (user: UserEvent, current: string, option: string): Promise<void> => {
	await user.click(within(conditions()).getByText(current));
	await user.click(within(screen.getByTestId('dropdown-popper-list')).getByText(option));
};

/** Replaces the text of the input that holds `current` */
const retype = async (user: UserEvent, current: string, text: string): Promise<void> => {
	const input = within(conditions()).getByDisplayValue(current);
	await user.clear(input);
	await user.type(input, text);
};

const openSaved = (
	tests: FilterTestLists
): { user: UserEvent; onConfirm: ReturnType<typeof vi.fn> } => {
	const onConfirm = vi.fn();
	const { user } = setupTest(
		<ModifyFilterModal
			isIncoming
			onClose={vi.fn()}
			onModifyConfirm={onConfirm}
			selectedFilter={savedFilter(tests)}
		/>
	);
	return { user, onConfirm };
};

/** The tests of the saved rule, without its condition (anyof, allof) */
const save = async (
	user: UserEvent,
	onConfirm: ReturnType<typeof vi.fn>
): Promise<FilterTestLists> => {
	await act(async () => {
		await user.click(screen.getByRole('button', { name: 'Save' }));
	});
	const saved: Filter = onConfirm.mock.calls[0][0];
	return omit(saved.filterTests[0], 'condition');
};

describe('Editing a saved filter condition', () => {
	describe('shows the saved condition', () => {
		it.each<[string, FilterTestLists, Array<string>, Array<string>]>([
			[
				'a size over 10 MB',
				{ sizeTest: [{ index: 0, numberComparison: 'over', s: '10M' }] },
				['over', 'MB'],
				['10']
			],
			[
				'a custom header',
				{
					headerTest: [
						{ index: 0, header: 'X-Project', stringComparison: 'contains', value: 'alpha' }
					]
				},
				['Header Named', 'contains'],
				['X-Project', 'alpha']
			],
			[
				'a read receipt that exists',
				{
					mimeHeaderTest: [
						{
							index: 0,
							header: CONTENT_TYPE,
							stringComparison: 'contains',
							value: READ_RECEIPT_TYPE
						}
					]
				},
				['Read Receipt', 'exists'],
				[]
			],
			[
				'a read receipt that does not exist',
				{
					mimeHeaderTest: [
						{
							index: 0,
							negative: true,
							header: CONTENT_TYPE,
							stringComparison: 'contains',
							value: READ_RECEIPT_TYPE
						}
					]
				},
				['Read Receipt', 'does not exist'],
				[]
			]
		])('%s', (_, tests, texts, values) => {
			openSaved(tests);
			texts.forEach((text) => expect(within(conditions()).getByText(text)).toBeVisible());
			values.forEach((value) =>
				expect(within(conditions()).getByDisplayValue(value)).toBeVisible()
			);
		});

		it('a condition the editor does not offer as a subject that contains the keyword', () => {
			openSaved({ importanceTest: [{ index: 0, imp: 'high' }] });
			expect(within(conditions()).getByText('contains')).toBeVisible();
		});
	});

	describe('saves only what the user changed', () => {
		it('a size over 10 MB changed to 20 stays over, in MB', async () => {
			const { user, onConfirm } = openSaved({
				sizeTest: [{ index: 0, numberComparison: 'over', s: '10M' }]
			});
			await retype(user, '10', '20');
			expect(await save(user, onConfirm)).toEqual({
				sizeTest: [{ numberComparison: 'over', s: '20M' }]
			});
		});

		it('a size over 10 MB changed to "not over" keeps 10 MB', async () => {
			const { user, onConfirm } = openSaved({
				sizeTest: [{ index: 0, numberComparison: 'over', s: '10M' }]
			});
			await pick(user, 'over', 'not over');
			expect(await save(user, onConfirm)).toEqual({
				sizeTest: [{ numberComparison: 'over', negative: true, s: '10M' }]
			});
		});

		it('a custom header keeps its name when the keyword changes', async () => {
			const { user, onConfirm } = openSaved({
				headerTest: [
					{ index: 0, header: 'X-Project', stringComparison: 'contains', value: 'alpha' }
				]
			});
			await retype(user, 'alpha', 'beta');
			expect(await save(user, onConfirm)).toEqual({
				headerTest: [{ header: 'X-Project', stringComparison: 'contains', value: 'beta' }]
			});
		});

		it('a custom header keeps its keyword when the name changes', async () => {
			const { user, onConfirm } = openSaved({
				headerTest: [{ index: 0, header: 'X-Project', stringComparison: 'is', value: 'alpha' }]
			});
			await retype(user, 'X-Project', 'X-Team');
			expect(await save(user, onConfirm)).toEqual({
				headerTest: [{ header: 'X-Team', stringComparison: 'is', value: 'alpha' }]
			});
		});

		it('a read receipt that exists changed to "does not exist"', async () => {
			const { user, onConfirm } = openSaved({
				mimeHeaderTest: [
					{
						index: 0,
						header: CONTENT_TYPE,
						stringComparison: 'contains',
						value: READ_RECEIPT_TYPE
					}
				]
			});
			await pick(user, 'exists', 'does not exist');
			expect(await save(user, onConfirm)).toEqual({
				mimeHeaderTest: [
					{
						// the editor writes the comparison as the server accepts it, in any case
						header: CONTENT_TYPE,
						stringComparison: 'Contains',
						value: READ_RECEIPT_TYPE,
						negative: true
					}
				]
			});
		});

		it('a subject that does not contain a keyword, case sensitive, keeps both when the keyword changes', async () => {
			const { user, onConfirm } = openSaved({
				headerTest: [
					{
						index: 0,
						negative: true,
						header: 'subject',
						caseSensitive: true,
						stringComparison: 'contains',
						value: 'invoice'
					}
				]
			});
			await retype(user, 'invoice', 'invoices');
			expect(await save(user, onConfirm)).toEqual({
				headerTest: [
					{
						header: 'subject',
						caseSensitive: true,
						stringComparison: 'contains',
						negative: true,
						value: 'invoices'
					}
				]
			});
		});

		it('a date keeps its day when only the comparison changes', async () => {
			const { user, onConfirm } = openSaved({
				dateTest: [{ index: 0, dateComparison: 'after', d: 1793664000 }]
			});
			await pick(user, 'after', 'not after');
			expect(await save(user, onConfirm)).toEqual({
				dateTest: [{ dateComparison: 'after', negative: true, d: '1793664000' }]
			});
		});

		it('a body that does not contain a keyword keeps it when the keyword changes', async () => {
			const { user, onConfirm } = openSaved({
				bodyTest: [{ index: 0, negative: true, value: 'secret' }]
			});
			await retype(user, 'secret', 'secrets');
			expect(await save(user, onConfirm)).toEqual({
				bodyTest: [{ negative: true, value: 'secrets' }]
			});
		});

		it('a From that does not contain a localpart keeps both when the keyword changes', async () => {
			const { user, onConfirm } = openSaved({
				addressTest: [
					{
						index: 0,
						negative: true,
						header: 'from',
						part: 'localpart',
						stringComparison: 'contains',
						value: 'boss'
					}
				]
			});
			await retype(user, 'boss', 'bosses');
			expect(await save(user, onConfirm)).toEqual({
				addressTest: [
					{
						header: 'from',
						part: 'localpart',
						stringComparison: 'contains',
						negative: true,
						value: 'bosses'
					}
				]
			});
		});

		it('a message not in conversations I participated keeps "is not" when the kind changes', async () => {
			const { user, onConfirm } = openSaved({
				conversationTest: [{ index: 0, negative: true, where: 'participated' }]
			});
			await pick(user, 'in conversations I participated', 'in conversation I started');
			expect(await save(user, onConfirm)).toEqual({
				conversationTest: [{ where: 'started', negative: true }]
			});
		});

		it('a subject saved as "Subject" stays a subject condition', async () => {
			const { user, onConfirm } = openSaved({
				headerTest: [{ index: 0, header: 'Subject', stringComparison: 'is', value: 'invoice' }]
			});
			expect(within(conditions()).getByText('Subject')).toBeVisible();
			await retype(user, 'invoice', 'invoices');
			expect(await save(user, onConfirm)).toEqual({
				headerTest: [{ header: 'subject', stringComparison: 'is', value: 'invoices' }]
			});
		});

		it("a row changed to another kind starts from that kind's defaults", async () => {
			const { user, onConfirm } = openSaved({
				bodyTest: [{ index: 0, negative: true, value: 'secret' }]
			});
			await pick(user, 'Body', 'Subject');
			await user.type(within(conditions()).getByRole('textbox', { name: /Keyword/ }), 'report');
			expect(await save(user, onConfirm)).toEqual({
				headerTest: [{ header: 'subject', stringComparison: 'contains', value: 'report' }]
			});
		});
	});
});
