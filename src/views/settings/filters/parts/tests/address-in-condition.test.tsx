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
import CreateFilterModal from 'views/settings/filters/parts/create-filter-modal';
import { ModifyFilterModal } from 'views/settings/filters/parts/modify-filter/modify-filter-modal';

const FILTER_CONDITIONS = 'filter-conditions';
const CONTACTS = 'contacts';
const FREQUENT = 'my frequent e-mails';

/** Opens the select that shows `current` in the conditions and picks `option` */
const pick = async (user: UserEvent, current: string, option: string): Promise<void> => {
	await user.click(within(screen.getByTestId(FILTER_CONDITIONS)).getByText(current));
	await user.click(within(screen.getByTestId('dropdown-popper-list')).getByText(option));
};

/** Picks each [current, option] in order */
const pickAll = (user: UserEvent, steps: Array<[string, string]>): Promise<void> =>
	steps.reduce<Promise<void>>(
		(previous, [current, option]) => previous.then(() => pick(user, current, option)),
		Promise.resolve()
	);

/** The tests of the saved rule, without its condition (anyof, allof) */
const savedTests = (onConfirm: ReturnType<typeof vi.fn>): FilterTestLists => {
	const saved: Filter = onConfirm.mock.calls[0][0];
	return omit(saved.filterTests[0], 'condition');
};

describe('"Address in" filter condition', () => {
	describe('when creating a filter', () => {
		const createWith = async (
			steps: Array<[string, string]>
		): Promise<ReturnType<typeof vi.fn>> => {
			const onConfirm = vi.fn();
			const { user } = setupTest(
				<CreateFilterModal onClose={vi.fn()} onConfirm={onConfirm} isIncoming />
			);
			await user.pasteInto(screen.getByRole('textbox', { name: 'Filter Name*' }), 'any name');
			await pick(user, 'Subject', 'Address In');
			await pickAll(user, steps);
			await act(async () => {
				await user.click(screen.getByRole('button', { name: 'Create' }));
			});
			return onConfirm;
		};

		it.each<[string, Array<[string, string]>, FilterTestLists]>([
			['is me', [['in', 'is me']], { meTest: [{ header: 'FROM' }] }],
			['is not me', [['in', 'is not me']], { meTest: [{ header: 'FROM', negative: true }] }],
			['in contacts', [['From', 'To']], { addressBookTest: [{ header: 'TO' }] }],
			[
				'not in contacts',
				[['in', 'not in']],
				{ addressBookTest: [{ header: 'FROM', negative: true }] }
			],
			[
				'in my frequent e-mails',
				[[CONTACTS, FREQUENT]],
				{ contactRankingTest: [{ header: 'FROM' }] }
			],
			[
				'not in my frequent e-mails',
				[
					['in', 'not in'],
					[CONTACTS, FREQUENT]
				],
				{ contactRankingTest: [{ header: 'FROM', negative: true }] }
			]
		])('saves "%s" as the condition shown', async (_, steps, expected) => {
			const onConfirm = await createWith(steps);
			expect(savedTests(onConfirm)).toEqual(expected);
		});

		it('hides the contacts select for "is me" and shows it again for "in"', async () => {
			const { user } = setupTest(
				<CreateFilterModal onClose={vi.fn()} onConfirm={vi.fn()} isIncoming />
			);
			await pick(user, 'Subject', 'Address In');
			await pick(user, 'in', 'is me');
			const conditions = screen.getByTestId(FILTER_CONDITIONS);
			expect(within(conditions).queryByText(CONTACTS)).not.toBeInTheDocument();
			await pick(user, 'is me', 'in');
			expect(within(screen.getByTestId(FILTER_CONDITIONS)).getByText(CONTACTS)).toBeVisible();
		});
	});

	describe('when editing a saved filter', () => {
		const savedFilter = (tests: FilterTestLists): Filter => ({
			name: 'saved',
			active: true,
			filterTests: [{ condition: 'anyof', ...tests }],
			filterActions: [{ actionKeep: [{}] }]
		});
		const editWith = async (
			tests: FilterTestLists,
			steps: Array<[string, string]>
		): Promise<ReturnType<typeof vi.fn>> => {
			const onConfirm = vi.fn();
			const { user } = setupTest(
				<ModifyFilterModal
					isIncoming
					onClose={vi.fn()}
					onModifyConfirm={onConfirm}
					selectedFilter={savedFilter(tests)}
				/>
			);
			await pickAll(user, steps);
			await act(async () => {
				await user.click(screen.getByRole('button', { name: 'Save' }));
			});
			return onConfirm;
		};

		it.each<[string, FilterTestLists, Array<string>]>([
			['in contacts', { addressBookTest: [{ header: 'FROM' }] }, ['From', 'in', 'contacts']],
			[
				'not in my frequent e-mails',
				{ contactRankingTest: [{ header: 'TO', negative: true }] },
				['To', 'not in', FREQUENT]
			],
			['is not me', { meTest: [{ header: 'CC', negative: true }] }, ['CC', 'is not me']],
			['a lowercase header', { addressBookTest: [{ header: 'from' }] }, ['From', 'in', 'contacts']],
			['To or Cc, lowercase', { meTest: [{ header: 'to,cc' }] }, ['To or Cc', 'is me']]
		])('shows the saved condition: %s', async (_, tests, shown) => {
			setupTest(
				<ModifyFilterModal
					isIncoming
					onClose={vi.fn()}
					onModifyConfirm={vi.fn()}
					selectedFilter={savedFilter(tests)}
				/>
			);
			const conditions = screen.getByTestId(FILTER_CONDITIONS);
			shown.forEach((label) => expect(within(conditions).getByText(label)).toBeVisible());
		});

		it('hides the contacts select for a saved "is me" and shows it when it changes to "in"', async () => {
			const { user } = setupTest(
				<ModifyFilterModal
					isIncoming
					onClose={vi.fn()}
					onModifyConfirm={vi.fn()}
					selectedFilter={savedFilter({ meTest: [{ header: 'TO' }] })}
				/>
			);
			const conditions = screen.getByTestId(FILTER_CONDITIONS);
			expect(within(conditions).queryByText(CONTACTS)).not.toBeInTheDocument();
			await pick(user, 'is me', 'in');
			expect(within(screen.getByTestId(FILTER_CONDITIONS)).getByText(CONTACTS)).toBeVisible();
		});

		it.each<[string, FilterTestLists, Array<[string, string]>, FilterTestLists]>([
			[
				'only the header of "in contacts"',
				{ addressBookTest: [{ header: 'FROM' }] },
				[['From', 'To']],
				{ addressBookTest: [{ header: 'TO' }] }
			],
			[
				'only the header of "not in contacts"',
				{ addressBookTest: [{ header: 'TO', negative: true }] },
				[['To', 'CC']],
				{ addressBookTest: [{ header: 'CC', negative: true }] }
			],
			[
				'only the header of "is not me"',
				{ meTest: [{ header: 'from', negative: true }] },
				[['From', 'To']],
				{ meTest: [{ header: 'TO', negative: true }] }
			],
			[
				'"is me" to "in"',
				{ meTest: [{ header: 'TO' }] },
				[['is me', 'in']],
				{ addressBookTest: [{ header: 'TO' }] }
			],
			[
				'only "my frequent e-mails" to "contacts"',
				{ contactRankingTest: [{ header: 'to', negative: true }] },
				[[FREQUENT, 'contacts']],
				{ addressBookTest: [{ header: 'TO', negative: true }] }
			],
			[
				'only "in" to "not in" of "my frequent e-mails"',
				{ contactRankingTest: [{ header: 'TO' }] },
				[['in', 'not in']],
				{ contactRankingTest: [{ header: 'TO', negative: true }] }
			],
			[
				'"in" to "not in" of a header the From select does not offer',
				{ addressBookTest: [{ header: 'reply-to' }] },
				[['in', 'not in']],
				{ addressBookTest: [{ header: 'reply-to', negative: true }] }
			]
		])('changes %s and keeps the rest', async (_, tests, steps, expected) => {
			const onConfirm = await editWith(tests, steps);
			expect(savedTests(onConfirm)).toEqual(expected);
		});
	});
});
