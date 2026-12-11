/* eslint-disable @typescript-eslint/no-use-before-define */
/*
 * SPDX-FileCopyrightText: 2024 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import React, { act } from 'react';

import { screen, within } from '@testing-library/react';
import { map, mapValues, omit } from 'lodash';

import { setupTest } from '@test-setup';
import { getFilterRulesResponse } from 'api/tests/fixtures/get-filter-rules-response';
import { normalizeFilterRulesFromSoap } from 'normalizations/normalize-filter-rules';
import { AllFiltersTest, Filter } from 'types/filters';
import { ModifyFilterModal } from 'views/settings/filters/parts/modify-filter/modify-filter-modal';

const FILTER_NAME_LABEL = 'Filter Name*';
const ACTIONS_PANEL = 'actions-panel';
const FILTER_CONDITIONS = 'filter-conditions';
const REMOVE_ICON = 'icon: MinusOutline';

describe('modify filter modal', () => {
	it('should display modal with current saved actions', async () => {
		setupTest(
			<ModifyFilterModal
				isIncoming
				onClose={vi.fn()}
				selectedFilter={mockFilter({ name: 'Test Filter' })}
				onModifyConfirm={vi.fn()}
			/>
		);

		expect(screen.getByText('Keep in Inbox')).toBeVisible();
		expect(await screen.findByText(/Tag with/i)).toBeVisible();
		expect(screen.getByText('tag 1')).toBeVisible();
		expect(screen.getByText('Mark as')).toBeVisible();
		expect(screen.getByText('Flagged')).toBeVisible();
	});

	it('should display existing filter with current title when modifying', async () => {
		setupTest(
			<ModifyFilterModal
				isIncoming
				onClose={vi.fn()}
				onModifyConfirm={vi.fn()}
				selectedFilter={mockFilter({ name: 'Test Filter' })}
			/>
		);
		expect(screen.getByRole('textbox', { name: FILTER_NAME_LABEL })).toHaveValue('Test Filter');
	});
	it('should call onConfirm with old data if there are no changes', async () => {
		const onConfirm = vi.fn();
		const selectedFilter = mockFilter({ name: 'Test Filter' });
		const { user } = setupTest(
			<ModifyFilterModal
				isIncoming
				onClose={vi.fn()}
				onModifyConfirm={onConfirm}
				selectedFilter={selectedFilter}
			/>
		);

		const saveButton = screen.getByRole('button', {
			name: 'Save'
		});
		await act(async () => {
			await user.click(saveButton);
		});
		expect(onConfirm).toHaveBeenCalledWith(selectedFilter);
	});

	it('should call onConfirm with updated filter name after clicking save button', async () => {
		const onConfirm = vi.fn();
		const selectedFilter = mockFilter({ name: 'Test Filter' });
		const { user } = setupTest(
			<ModifyFilterModal
				isIncoming
				onClose={vi.fn()}
				onModifyConfirm={onConfirm}
				selectedFilter={selectedFilter}
			/>
		);

		const filterInputElement = screen.getByRole('textbox', {
			name: 'Filter Name*'
		});
		await user.clear(filterInputElement);
		await user.type(filterInputElement, 'My filter');
		const saveButton = screen.getByRole('button', {
			name: 'Save'
		});
		await act(async () => {
			await user.click(saveButton);
		});

		expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ name: 'My filter' }));
	});

	it('keeps the tests and actions the editor does not offer when saving', async () => {
		const onConfirm = vi.fn();
		const selectedFilter = savedRule(1);
		const { user } = setupTest(
			<ModifyFilterModal
				isIncoming
				onClose={vi.fn()}
				onModifyConfirm={onConfirm}
				selectedFilter={selectedFilter}
			/>
		);

		const filterInputElement = screen.getByRole('textbox', { name: FILTER_NAME_LABEL });
		await user.clear(filterInputElement);
		await user.type(filterInputElement, 'renamed');
		await act(async () => {
			await user.click(screen.getByRole('button', { name: 'Save' }));
		});

		const saved: Filter = onConfirm.mock.calls[0][0];
		expect(saved.name).toBe('renamed');
		expect(saved.filterActions[0]).toEqual(
			expect.objectContaining({
				actionLog: [{ level: 'info', _content: 'matched' }],
				actionNotify: [{ a: 'user2@example.com', su: 'notified', content: [{ _content: 'body' }] }],
				actionRedirect: [{ a: 'user2@example.com', copy: true }]
			})
		);
		expect(saved.filterTests[0]).toEqual(selectedFilter.filterTests[0]);
	});

	it.each([0, 2])('saves rule %s as the server sent it after a rename', async (rule) => {
		const onConfirm = vi.fn();
		const selectedFilter = savedRule(rule);
		const { user } = setupTest(
			<ModifyFilterModal
				isIncoming
				onClose={vi.fn()}
				onModifyConfirm={onConfirm}
				selectedFilter={selectedFilter}
			/>
		);

		const filterInputElement = screen.getByRole('textbox', { name: FILTER_NAME_LABEL });
		await user.clear(filterInputElement);
		await user.type(filterInputElement, 'renamed');
		await act(async () => {
			await user.click(screen.getByRole('button', { name: 'Save' }));
		});

		const saved: Filter = onConfirm.mock.calls[0][0];
		expect(saved.filterTests[0]).toEqual(selectedFilter.filterTests[0]);
		expect(saved.filterActions[0]).toEqual(
			mapValues(selectedFilter.filterActions[0], (actions) =>
				map(actions, (action) => omit(action, 'index'))
			)
		);
	});

	it('opens a rule whose tests leave out their optional fields', async () => {
		const selectedFilter: Filter = {
			name: 'sparse',
			active: true,
			filterTests: [
				{
					condition: 'anyof',
					headerTest: [{}],
					bodyTest: [{}],
					sizeTest: [{}],
					inviteTest: [{ negative: true }],
					attachmentTest: [{ negative: true }],
					meTest: [{ header: 'to' }]
				}
			],
			filterActions: [{ actionKeep: [{}] }]
		};
		setupTest(
			<ModifyFilterModal
				isIncoming
				onClose={vi.fn()}
				onModifyConfirm={vi.fn()}
				selectedFilter={selectedFilter}
			/>
		);

		expect(await screen.findByText('Edit sparse')).toBeVisible();
		expect(screen.getByRole('textbox', { name: FILTER_NAME_LABEL })).toHaveValue('sparse');
	});

	it('shows and saves the remaining actions after removing the first one', async () => {
		const onConfirm = vi.fn();
		const { user } = setupTest(
			<ModifyFilterModal
				isIncoming
				onClose={vi.fn()}
				onModifyConfirm={onConfirm}
				selectedFilter={savedRule(0)}
			/>
		);
		expect(await screen.findByText('Move Into Folder')).toBeVisible();

		await user.click(within(screen.getAllByTestId(ACTIONS_PANEL)[0]).getByTestId(REMOVE_ICON));

		const rows = screen.getAllByTestId(ACTIONS_PANEL);
		expect(rows).toHaveLength(2);
		expect(within(rows[0]).getByText('Tag with')).toBeVisible();
		expect(within(rows[1]).getByText('Mark as')).toBeVisible();
		expect(screen.queryByText('Move Into Folder')).not.toBeInTheDocument();

		await act(async () => {
			await user.click(screen.getByRole('button', { name: 'Save' }));
		});

		const saved: Filter = onConfirm.mock.calls[0][0];
		expect(saved.filterActions).toEqual([
			{
				actionTag: [{ tagName: 't1' }],
				actionFlag: [{ flagName: 'flagged' }],
				actionStop: [{}]
			}
		]);
	});

	it('saves the rows below a removed one after changing the kind of one and editing another', async () => {
		const onConfirm = vi.fn();
		const selectedFilter = savedRule(0);
		const { user } = setupTest(
			<ModifyFilterModal
				isIncoming
				onClose={vi.fn()}
				onModifyConfirm={onConfirm}
				selectedFilter={selectedFilter}
			/>
		);
		expect(await screen.findByDisplayValue('boss@example.com')).toBeVisible();

		await user.click(within(screen.getByTestId(FILTER_CONDITIONS)).getAllByTestId(REMOVE_ICON)[0]);
		await user.click(within(screen.getByTestId(FILTER_CONDITIONS)).getAllByText('From')[0]);
		await user.click(within(screen.getByTestId('dropdown-popper-list')).getByText('Subject'));
		const keywords = screen.getAllByRole('textbox', { name: 'Keyword*' });
		await user.type(keywords[0], 'new subject');
		await user.type(keywords[1], ' code');
		await act(async () => {
			await user.click(screen.getByRole('button', { name: 'Save' }));
		});

		const saved: Filter = onConfirm.mock.calls[0][0];
		expect(saved.filterTests[0]).toEqual({
			...omit(selectedFilter.filterTests[0], ['headerTest', 'addressTest', 'bodyTest']),
			headerTest: [expect.objectContaining({ header: 'subject', value: 'new subject' })],
			bodyTest: [expect.objectContaining({ value: 'secret code' })]
		});
	});

	it('saves the remaining conditions as edited after removing the first one', async () => {
		const onConfirm = vi.fn();
		const selectedFilter = savedRule(0);
		const { user } = setupTest(
			<ModifyFilterModal
				isIncoming
				onClose={vi.fn()}
				onModifyConfirm={onConfirm}
				selectedFilter={selectedFilter}
			/>
		);
		const keywords = (): Array<HTMLInputElement> =>
			screen.getAllByRole<HTMLInputElement>('textbox', { name: 'Keyword*' });
		expect(await screen.findByDisplayValue('secret')).toBeVisible();

		await user.click(within(screen.getByTestId(FILTER_CONDITIONS)).getAllByTestId(REMOVE_ICON)[0]);
		expect(keywords().map((input) => input.value)).toEqual(['boss@example.com', 'secret']);

		await user.type(keywords()[1], ' code');
		await act(async () => {
			await user.click(screen.getByRole('button', { name: 'Save' }));
		});

		const saved: Filter = onConfirm.mock.calls[0][0];
		expect(saved.filterTests[0]).toEqual({
			...omit(selectedFilter.filterTests[0], ['headerTest', 'bodyTest']),
			bodyTest: [expect.objectContaining({ value: 'secret code' })]
		});
	});

	it('keeps save disabled while an added condition row is empty', async () => {
		const onConfirm = vi.fn();
		const { user } = setupTest(
			<ModifyFilterModal
				isIncoming
				onClose={vi.fn()}
				onModifyConfirm={onConfirm}
				selectedFilter={mockFilter({ name: 'Test Filter' })}
			/>
		);
		expect(await screen.findByDisplayValue('invoice')).toBeVisible();

		await user.type(screen.getByRole('textbox', { name: FILTER_NAME_LABEL }), ' renamed');
		await user.click(
			within(screen.getByTestId(FILTER_CONDITIONS)).getByTestId('icon: PlusOutline')
		);

		expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

		await user.type(screen.getAllByRole('textbox', { name: 'Keyword*' })[1], 'receipt');
		await act(async () => {
			await user.click(screen.getByRole('button', { name: 'Save' }));
		});

		const saved: Filter = onConfirm.mock.calls[0][0];
		expect(saved.filterTests[0].headerTest).toEqual([
			{ header: 'subject', stringComparison: 'contains', value: 'invoice' },
			{ header: 'subject', stringComparison: 'contains', value: 'receipt' }
		]);
	});

	it('opens a rule saved without conditions with a condition row to fill in', async () => {
		const onConfirm = vi.fn();
		// as GetFilterRules returns a rule saved without tests: no condition either
		const selectedFilter: Filter = {
			...mockFilter({ name: 'Test Filter' }),
			filterTests: [{} as AllFiltersTest]
		};
		const { user } = setupTest(
			<ModifyFilterModal
				isIncoming
				onClose={vi.fn()}
				onModifyConfirm={onConfirm}
				selectedFilter={selectedFilter}
			/>
		);
		const keyword = await screen.findByRole('textbox', { name: 'Keyword*' });
		await user.type(screen.getByRole('textbox', { name: FILTER_NAME_LABEL }), ' renamed');

		expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

		await user.type(keyword, 'invoice');
		await act(async () => {
			await user.click(screen.getByRole('button', { name: 'Save' }));
		});

		const saved: Filter = onConfirm.mock.calls[0][0];
		expect(saved.filterTests[0]).toEqual({
			condition: 'anyof',
			headerTest: [{ header: 'subject', stringComparison: 'contains', value: 'invoice' }]
		});
	});

	it.each([
		[
			{ numberComparison: 'over', s: '10M' },
			{ numberComparison: 'over', s: '20M' }
		],
		[
			// the server sends negative as true, and the editor saves it back the same way
			{ numberComparison: 'over', negative: true, s: '10K' },
			{ numberComparison: 'over', negative: true, s: '20K' }
		]
	])(
		'keeps the unit and comparison of a saved "Size" condition %o when only its number changes',
		async (sizeTest, expected) => {
			const onConfirm = vi.fn();
			const selectedFilter: Filter = {
				...mockFilter({ name: 'Test Filter' }),
				filterTests: [{ condition: 'anyof', sizeTest: [sizeTest] }]
			} as Filter;
			const { user } = setupTest(
				<ModifyFilterModal
					isIncoming
					onClose={vi.fn()}
					onModifyConfirm={onConfirm}
					selectedFilter={selectedFilter}
				/>
			);
			const size = await screen.findByRole('spinbutton', { name: 'Size*' });
			expect(size).toHaveValue(10);

			await user.clear(size);
			await user.type(size, '20');
			await act(async () => {
				await user.click(screen.getByRole('button', { name: 'Save' }));
			});

			const saved: Filter = onConfirm.mock.calls[0][0];
			expect(saved.filterTests[0].sizeTest).toEqual([expected]);
		}
	);
});

/** A rule of the real GetFilterRules fixture, normalized as the settings load it */
function savedRule(index: number): Filter {
	const rules = normalizeFilterRulesFromSoap(getFilterRulesResponse.filterRules).filterRules[0];
	return rules.filterRule?.[index] as Filter;
}

function mockFilter({
	name,
	flagName = 'flagged',
	tagName = 'tag 1'
}: {
	name: string;
	flagName?: string;
	tagName?: string;
}): Filter {
	return {
		name,
		active: true,
		filterTests: [
			{
				condition: 'anyof',
				headerTest: [{ header: 'subject', stringComparison: 'contains', value: 'invoice' }]
			}
		],
		filterActions: [
			{
				actionKeep: [{}],
				actionTag: [{ tagName }],
				actionFlag: [{ flagName }]
			}
		]
	};
}
