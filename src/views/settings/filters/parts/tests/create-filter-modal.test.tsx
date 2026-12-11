/* eslint-disable @typescript-eslint/no-use-before-define */
/*
 * SPDX-FileCopyrightText: 2023 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import React from 'react';

import { act, screen, within } from '@testing-library/react';

import { makeListItemsVisible, setupTest, UserEvent } from '@test-setup';
import { populateFoldersStore } from '@test-utils/store/folders';
import CreateFilterModal from 'views/settings/filters/parts/create-filter-modal';

const ACTIONS_PANEL = 'actions-panel';
const FILTER_CONDITIONS = 'filter-conditions';
const DROPDOWN_LIST = 'dropdown-popper-list';
const REMOVE_ICON = 'icon: MinusOutline';

const addAction = async (user: UserEvent): Promise<void> => {
	await user.click(within(screen.getByTestId(ACTIONS_PANEL)).getByTestId('icon: PlusOutline'));
};
const addCondition = async (user: UserEvent): Promise<void> => {
	await user.click(within(screen.getByTestId(FILTER_CONDITIONS)).getByTestId('icon: PlusOutline'));
};
const fillFilterName = async (user: UserEvent, filterName: string): Promise<void> => {
	const filterInputElement = screen.getByRole('textbox', {
		name: 'Filter Name*'
	});
	await user.pasteInto(filterInputElement, filterName);
};
const fillKeyword = async (user: UserEvent, keyword = 'Match', index = 0): Promise<void> => {
	await user.pasteInto(screen.getAllByRole('textbox', { name: 'Keyword*' })[index], keyword);
};
const SUBJECT_MATCH_TEST = {
	headerTest: [{ header: 'subject', stringComparison: 'contains', value: 'Match' }]
};

describe('create filter modal', () => {
	test('create button is disabled when filter name is empty', async () => {
		setupCreateFilterModal();

		const createButton = screen.getByRole('button', {
			name: 'Create'
		});
		expect(createButton).toBeDisabled();
	});
	test('create button is enabled when the filter name and the condition are filled in', async () => {
		const { user } = setupCreateFilterModal();
		const filterInputElement = screen.getByRole('textbox', {
			name: 'Filter Name*'
		});
		await user.pasteInto(filterInputElement, 'My filter');
		await fillKeyword(user);

		const createButton = screen.getByRole('button', {
			name: 'Create'
		});
		expect(createButton).toBeEnabled();
	});

	test('"Active filter" is unchecked by default', async () => {
		setupCreateFilterModal();

		const filterActiveUnChecked = within(screen.getByTestId('active-filter')).getByTestId(
			'icon: Square'
		);
		expect(filterActiveUnChecked).toBeVisible();
	});
	test('clicking "Active filter" should check the checkbox', async () => {
		const { user } = setupCreateFilterModal();

		const filterActiveUnChecked = within(screen.getByTestId('active-filter')).getByTestId(
			'icon: Square'
		);
		await act(() => user.click(filterActiveUnChecked));

		const filterActiveChecked = within(screen.getByTestId('active-filter')).getByTestId(
			'icon: CheckmarkSquare'
		);
		expect(filterActiveChecked).toBeVisible();
	});

	test('Filter conditions should be visible', async () => {
		const { user } = setupCreateFilterModal();

		await user.click(screen.getByText('Field'));

		const fieldAnyOption = within(screen.getByTestId(DROPDOWN_LIST)).getByText('any');
		const fieldAllOption = within(screen.getByTestId(DROPDOWN_LIST)).getByText('all');
		expect(fieldAnyOption).toBeInTheDocument();
		expect(fieldAllOption).toBeInTheDocument();
	});

	test('Move into folder action allows selecting junk folder', async () => {
		const closeModal = vi.fn();
		populateFoldersStore();
		const { user } = setupTest(
			<CreateFilterModal onClose={(): void => closeModal()} onConfirm={vi.fn()} isIncoming />
		);
		await user.click(screen.getByText('Keep in Inbox'));

		await user.click(screen.getByText('Move Into Folder'));
		const button = screen.getByRole('button', {
			name: 'Browse'
		});
		await act(async () => {
			await user.click(button);
		});

		makeListItemsVisible();
		act(() => {
			vi.advanceTimersByTime(500);
		});
		expect(screen.getByText(/junk/i)).toBeVisible();
	});

	it('should call onConfirm with the new filter when clicking create button', async () => {
		const onConfirm = vi.fn();
		const { user } = setupCreateFilterModal({ onConfirm });

		const filterInputElement = screen.getByRole('textbox', {
			name: 'Filter Name*'
		});
		await user.pasteInto(filterInputElement, 'My filter');
		await fillKeyword(user);

		const createButton = screen.getByRole('button', {
			name: 'Create'
		});
		await user.click(createButton);
		expect(onConfirm).toHaveBeenCalledWith({
			active: false,
			name: 'My filter',
			filterActions: [{ actionKeep: [{}], actionStop: [{}] }],
			filterTests: [{ ...SUBJECT_MATCH_TEST, condition: 'anyof' }]
		});
	});
	describe('onConfirm', () => {
		it('should create an "Active" filter', async () => {
			const onConfirm = vi.fn();
			const { user } = setupCreateFilterModal({ onConfirm });
			const filterInputElement = screen.getByRole('textbox', {
				name: 'Filter Name*'
			});
			await user.pasteInto(filterInputElement, 'My filter');
			await fillKeyword(user);
			const filterActiveUnChecked = within(screen.getByTestId('active-filter')).getByTestId(
				'icon: Square'
			);
			await act(() => user.click(filterActiveUnChecked));

			const createButton = screen.getByRole('button', {
				name: 'Create'
			});
			await user.click(createButton);

			expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ active: true }));
		});
		describe('Mark As', () => {
			it(' should create a filter with "read" when selecting Mark As by default', async () => {
				const onConfirm = vi.fn();
				const { user } = setupCreateFilterModal({ onConfirm });

				await fillFilterName(user, 'any name');
				await fillKeyword(user);
				const keepInInboxAction = screen.getByText('Keep in Inbox');
				await user.click(keepInInboxAction);
				await user.click(screen.getByText('Mark as'));

				const createButton = screen.getByRole('button', {
					name: 'Create'
				});
				await user.click(createButton);

				expect(onConfirm).toHaveBeenCalledWith(
					expect.objectContaining({
						filterActions: [{ actionFlag: [{ flagName: 'read' }], actionStop: [{}] }]
					})
				);
			});
			it('should display option "read" when switching to "Mark as" action', async () => {
				const { user } = setupCreateFilterModal();

				const keepInInboxAction = screen.getByText('Keep in Inbox');
				await user.click(keepInInboxAction);
				await user.click(screen.getByText('Mark as'));

				expect(screen.getByText('Read')).toBeVisible();
			});
			it('should create a filter with Mark As action Flagged', async () => {
				const onConfirm = vi.fn();
				const { user } = setupCreateFilterModal({ onConfirm });

				await fillFilterName(user, 'any name');
				await fillKeyword(user);
				await user.click(screen.getByText('Keep in Inbox'));
				await user.click(screen.getByText('Mark as'));
				await user.click(screen.getByText('Read'));
				await user.click(screen.getByText('Flagged'));

				const createButton = screen.getByRole('button', {
					name: 'Create'
				});
				await user.click(createButton);

				expect(onConfirm).toHaveBeenCalledWith(
					expect.objectContaining({
						filterActions: [
							{
								actionFlag: [
									{
										flagName: 'flagged'
									}
								],
								actionStop: [{}]
							}
						]
					})
				);
			});
			it('should create a filter with Mark As and Redirect To actions', async () => {
				const onConfirm = vi.fn();
				const { user } = setupCreateFilterModal({ onConfirm });

				await fillFilterName(user, 'any name');
				await fillKeyword(user);
				await user.click(screen.getByText('Keep in Inbox'));
				await user.click(screen.getByText('Mark as'));
				await user.click(screen.getByText('Read'));
				await user.click(screen.getByText('Flagged'));
				await addAction(user);
				await user.click(screen.getByText('Keep in Inbox'));
				await user.click(screen.getByText('Redirect to address'));
				const redirectToAddressInput = await screen.findByTestId('filter-action-row-contact-input');
				await user.type(redirectToAddressInput, 'redirectTo@email.com');
				await user.type(redirectToAddressInput, '[Enter]');
				const createButton = screen.getByRole('button', {
					name: 'Create'
				});
				await user.click(createButton);

				expect(onConfirm).toHaveBeenCalledWith(
					expect.objectContaining({
						filterActions: [
							{
								actionFlag: [
									{
										flagName: 'flagged'
									}
								],
								actionRedirect: [
									{
										a: 'redirectTo@email.com'
									}
								],
								actionStop: [{}]
							}
						]
					})
				);
			});
		});

		it('should create a filter with "from" condition', async () => {
			const onConfirm = vi.fn();
			const { user } = setupCreateFilterModal({ onConfirm });

			await fillFilterName(user, 'any name');
			await user.click(screen.getByText('Subject'));
			await user.click(screen.getByText('From'));
			await user.pasteInto(
				screen.getByRole('textbox', {
					name: 'Keyword*'
				}),
				'anyemail'
			);
			const createButton = screen.getByRole('button', {
				name: 'Create'
			});
			await user.click(createButton);

			expect(onConfirm).toHaveBeenCalledWith(
				expect.objectContaining({
					filterTests: [
						{
							addressTest: [
								{
									header: 'from',
									part: 'all',
									stringComparison: 'contains',
									value: 'anyemail'
								}
							],
							condition: 'anyof'
						}
					]
				})
			);
		});

		// FIXME: failing test
		it.skip('should create a filter with multiple "from" condition', async () => {
			const onConfirm = vi.fn();
			const { user } = setupCreateFilterModal({ onConfirm });

			await fillFilterName(user, 'any name');
			await user.click(screen.getByText('Subject'));
			await user.click(screen.getByText('From'));
			await user.pasteInto(
				screen.getByRole('textbox', {
					name: 'Keyword*'
				}),
				'anyemail'
			);
			await addCondition(user);
			await user.click(screen.getByText('Subject'));
			await user.click(within(screen.getByTestId(DROPDOWN_LIST)).getByText('From'));
			await user.pasteInto(
				screen.getAllByRole('textbox', {
					name: 'Keyword*'
				})[1],
				'anotheremail'
			);
			await user.click(
				screen.getByRole('button', {
					name: 'Create'
				})
			);

			expect(onConfirm).toHaveBeenCalledWith(
				expect.objectContaining({
					filterTests: [
						{
							addressTest: [
								{
									header: 'from',
									part: 'all',
									stringComparison: 'contains',
									value: 'anyemail'
								},
								{
									header: 'from',
									part: 'all',
									stringComparison: 'contains',
									value: 'anotheremail'
								}
							],
							condition: 'anyof'
						}
					]
				})
			);
		});

		it('should create a filter with multiple different condition', async () => {
			const onConfirm = vi.fn();
			const { user } = setupCreateFilterModal({ onConfirm });

			await fillFilterName(user, 'any name');
			await user.click(screen.getByText('Subject'));
			await user.click(screen.getByText('From'));
			await user.pasteInto(
				screen.getByRole('textbox', {
					name: 'Keyword*'
				}),
				'anyemail'
			);
			await addCondition(user);
			await user.pasteInto(
				screen.getAllByRole('textbox', {
					name: 'Keyword*'
				})[1],
				'anothervalue'
			);
			await user.click(
				screen.getByRole('button', {
					name: 'Create'
				})
			);

			expect(onConfirm).toHaveBeenCalledWith(
				expect.objectContaining({
					filterTests: [
						{
							addressTest: [
								{
									header: 'from',
									part: 'all',
									stringComparison: 'contains',
									value: 'anyemail'
								}
							],
							headerTest: [
								{
									header: 'subject',
									stringComparison: 'contains',
									value: 'anothervalue'
								}
							],
							condition: 'anyof'
						}
					]
				})
			);
		});

		it('should create a filter without the action removed by clicking MinusOutline', async () => {
			const onConfirm = vi.fn();
			const { user } = setupCreateFilterModal({ onConfirm });

			await fillFilterName(user, 'any name');
			await user.click(screen.getByText('Subject'));
			await user.click(screen.getByText('From'));
			await user.pasteInto(
				screen.getByRole('textbox', {
					name: 'Keyword*'
				}),
				'anyemail'
			);
			await addCondition(user);
			await user.pasteInto(
				screen.getAllByRole('textbox', {
					name: 'Keyword*'
				})[1],
				'anothervalue'
			);
			await user.click(
				within(screen.getByTestId(FILTER_CONDITIONS)).getAllByTestId(REMOVE_ICON)[1]
			);
			await user.click(
				screen.getByRole('button', {
					name: 'Create'
				})
			);

			expect(onConfirm).toHaveBeenCalledWith(
				expect.objectContaining({
					filterTests: [
						{
							addressTest: [
								{
									header: 'from',
									part: 'all',
									stringComparison: 'contains',
									value: 'anyemail'
								}
							],
							condition: 'anyof'
						}
					]
				})
			);
		});

		it('shows the remaining action after removing the first one', async () => {
			const { user } = setupCreateFilterModal();

			await user.click(screen.getByText('Keep in Inbox'));
			await user.click(within(screen.getByTestId(DROPDOWN_LIST)).getByText('Discard'));
			await addAction(user);
			await user.click(screen.getByText('Keep in Inbox'));
			await user.click(within(screen.getByTestId(DROPDOWN_LIST)).getByText('Tag with'));
			await user.click(within(screen.getAllByTestId(ACTIONS_PANEL)[0]).getByTestId(REMOVE_ICON));

			expect(screen.getAllByTestId(ACTIONS_PANEL)).toHaveLength(1);
			expect(within(screen.getByTestId(ACTIONS_PANEL)).getByText('Tag with')).toBeVisible();
			expect(screen.queryByText('Discard')).not.toBeInTheDocument();
		});

		it('shows and saves the remaining conditions after removing one in the middle', async () => {
			const onConfirm = vi.fn();
			const { user } = setupCreateFilterModal({ onConfirm });
			const keywords = (): Array<HTMLInputElement> =>
				screen.getAllByRole<HTMLInputElement>('textbox', { name: 'Keyword*' });
			const conditionButtons = (icon: string): Array<HTMLElement> =>
				within(screen.getByTestId(FILTER_CONDITIONS)).getAllByTestId(`icon: ${icon}`);

			await fillFilterName(user, 'any name');
			await user.type(keywords()[0], 'one');
			await addCondition(user);
			await user.type(keywords()[1], 'two');
			await user.click(conditionButtons('PlusOutline')[1]);
			await user.type(keywords()[2], 'three');
			await user.click(conditionButtons('MinusOutline')[1]);

			expect(keywords().map((input) => input.value)).toEqual(['one', 'three']);

			await user.clear(keywords()[1]);
			await user.type(keywords()[1], 'edited');

			expect(keywords().map((input) => input.value)).toEqual(['one', 'edited']);

			await user.click(screen.getByRole('button', { name: 'Create' }));

			expect(onConfirm).toHaveBeenCalledWith(
				expect.objectContaining({
					filterTests: [
						{
							headerTest: [
								{ header: 'subject', stringComparison: 'contains', value: 'one' },
								{ header: 'subject', stringComparison: 'contains', value: 'edited' }
							],
							condition: 'anyof'
						}
					]
				})
			);
		});

		it('should create a filter without action stop if "Do not process additional filter" checkbox is disabled', async () => {
			const onConfirm = vi.fn();
			const { user } = setupCreateFilterModal({ onConfirm });

			await fillFilterName(user, 'My Filter');
			await fillKeyword(user);
			await user.click(screen.getByTestId('checkbox'));
			await user.click(
				screen.getByRole('button', {
					name: 'Create'
				})
			);

			expect(onConfirm).toHaveBeenCalledWith({
				active: false,
				name: 'My Filter',
				filterActions: [expect.not.objectContaining({ actionStop: [{}] })],
				filterTests: [{ ...SUBJECT_MATCH_TEST, condition: 'anyof' }]
			});
		});
		// TODO
		// test('isIncoming should define if outgoing or incoming filters should be handled', async () => {
		// 	const closeModal = vi.fn();
		// 	const store = generateStore();
		// 	populateFoldersStore();
		// 	const { user } = setupTest(
		// 		<CreateFilterModal onClose={(): void => closeModal()} onConfirm={vi.fn()} isIncoming />,
		// 		{
		// 			store
		// 		}
		// 	);
		// });
	});
	describe('conditions to fill in', () => {
		const createButton = (): HTMLElement => screen.getByRole('button', { name: 'Create' });
		const HEADER_NAMED = 'Header Named';
		const selectRowKind = async (user: UserEvent, kind: string, index = 0): Promise<void> => {
			await user.click(
				within(screen.getByTestId(FILTER_CONDITIONS)).getAllByText('Subject')[index]
			);
			await user.click(within(screen.getByTestId(DROPDOWN_LIST)).getByText(kind));
		};

		it('keeps create disabled while the condition row is left as it opens', async () => {
			const { user } = setupCreateFilterModal();

			await fillFilterName(user, 'My filter');

			expect(createButton()).toBeDisabled();
		});

		it('says why create is disabled while a condition is empty', async () => {
			const { user } = setupCreateFilterModal();

			await fillFilterName(user, 'My filter');
			await user.hover(createButton());

			expect(
				await screen.findByText('Fill in every condition in order to save the filter')
			).toBeVisible();
		});

		it('keeps create disabled while the keyword is only spaces', async () => {
			const { user } = setupCreateFilterModal();

			await fillFilterName(user, 'My filter');
			await fillKeyword(user, '   ');

			expect(createButton()).toBeDisabled();
		});

		it('keeps create disabled while an added condition row is empty', async () => {
			const onConfirm = vi.fn();
			const { user } = setupCreateFilterModal({ onConfirm });

			await fillFilterName(user, 'My filter');
			await fillKeyword(user);
			await addCondition(user);

			expect(createButton()).toBeDisabled();

			await fillKeyword(user, 'Other', 1);
			await user.click(createButton());

			expect(onConfirm).toHaveBeenCalledWith(
				expect.objectContaining({
					filterTests: [
						{
							headerTest: [
								{ header: 'subject', stringComparison: 'contains', value: 'Match' },
								{ header: 'subject', stringComparison: 'contains', value: 'Other' }
							],
							condition: 'anyof'
						}
					]
				})
			);
		});

		it('enables create again after the empty condition row is removed', async () => {
			const onConfirm = vi.fn();
			const { user } = setupCreateFilterModal({ onConfirm });

			await fillFilterName(user, 'My filter');
			await fillKeyword(user);
			await addCondition(user);
			await user.click(
				within(screen.getByTestId(FILTER_CONDITIONS)).getAllByTestId(REMOVE_ICON)[1]
			);
			await user.click(createButton());

			expect(onConfirm).toHaveBeenCalledWith(
				expect.objectContaining({ filterTests: [{ ...SUBJECT_MATCH_TEST, condition: 'anyof' }] })
			);
		});

		it.each(['From', 'Body', HEADER_NAMED])(
			'keeps create disabled while a "%s" condition has no value',
			async (kind) => {
				const { user } = setupCreateFilterModal();

				await fillFilterName(user, 'My filter');
				await selectRowKind(user, kind);

				expect(createButton()).toBeDisabled();
			}
		);

		it.each([
			['Attachment', { attachmentTest: [{}] }],
			['Address In', { addressBookTest: [{ header: 'FROM', type: 'contacts' }] }],
			[
				'Read Receipt',
				{
					mimeHeaderTest: [
						{
							header: 'Content-Type',
							stringComparison: 'Contains',
							value: 'message/disposition-notification'
						}
					]
				}
			],
			['Calendar', { inviteTest: [{ method: [{ _content: 'anyreply' }] }] }],
			['Message', { conversationTest: [{ where: 'started' }] }],
			['Social', { linkedinTest: [{}] }]
		])('saves a "%s" condition as the row shows it', async (kind, tests) => {
			const onConfirm = vi.fn();
			const { user } = setupCreateFilterModal({ onConfirm });

			await fillFilterName(user, 'My filter');
			await selectRowKind(user, kind);
			await user.click(createButton());

			expect(onConfirm).toHaveBeenCalledWith(
				expect.objectContaining({ filterTests: [expect.objectContaining(tests)] })
			);
		});

		it.each([
			['Body', 'Keyword*'],
			['Date', 'Choose Date*'],
			[HEADER_NAMED, 'Header name*'],
			[HEADER_NAMED, 'Value*']
		])('marks the field a "%s" condition needs to be saved as required', async (kind, label) => {
			const { user } = setupCreateFilterModal();

			await selectRowKind(user, kind);

			expect(screen.getByText(label)).toBeVisible();
		});

		it('keeps create disabled until the header name of a "Header Named" condition is filled in', async () => {
			const onConfirm = vi.fn();
			const { user } = setupCreateFilterModal({ onConfirm });

			await fillFilterName(user, 'My filter');
			await selectRowKind(user, HEADER_NAMED);
			const headerName = screen.getByRole('textbox', { name: 'Header name*' });
			expect(headerName).toHaveValue('');
			await user.type(screen.getByRole('textbox', { name: 'Value*' }), 'yes');
			expect(createButton()).toBeDisabled();

			await user.type(headerName, 'X-Priority');
			await user.click(createButton());
			expect(onConfirm).toHaveBeenCalledWith(
				expect.objectContaining({
					filterTests: [
						expect.objectContaining({
							headerTest: [{ header: 'X-Priority', stringComparison: 'contains', value: 'yes' }]
						})
					]
				})
			);
		});

		describe('"Size" condition', () => {
			const sizeField = (): HTMLElement => screen.getByRole('spinbutton', { name: 'Size' });

			it('starts from 1 MB and saves it as it is', async () => {
				const onConfirm = vi.fn();
				const { user } = setupCreateFilterModal({ onConfirm });

				await fillFilterName(user, 'My filter');
				await selectRowKind(user, 'Size');

				expect(sizeField()).toHaveValue(1);
				expect(screen.getByText('MB')).toBeVisible();
				await user.click(createButton());
				expect(onConfirm).toHaveBeenCalledWith(
					expect.objectContaining({
						filterTests: [
							expect.objectContaining({ sizeTest: [{ numberComparison: 'under', s: '1M' }] })
						]
					})
				);
			});

			it('brings back the last number when the field is left empty', async () => {
				const onConfirm = vi.fn();
				const { user } = setupCreateFilterModal({ onConfirm });

				await fillFilterName(user, 'My filter');
				await selectRowKind(user, 'Size');
				await user.clear(sizeField());
				await user.type(sizeField(), '25');
				await user.clear(sizeField());
				expect(createButton()).toBeDisabled();
				await user.tab();

				expect(sizeField()).toHaveValue(25);
				expect(createButton()).toBeEnabled();
				await user.click(createButton());
				expect(onConfirm).toHaveBeenCalledWith(
					expect.objectContaining({
						filterTests: [
							expect.objectContaining({ sizeTest: [{ numberComparison: 'under', s: '25M' }] })
						]
					})
				);
			});
		});

		it('saves a "Date" condition with the date the row shows', async () => {
			const onConfirm = vi.fn();
			const { user } = setupCreateFilterModal({ onConfirm });

			await fillFilterName(user, 'My filter');
			await selectRowKind(user, 'Date');
			await user.click(createButton());

			expect(onConfirm).toHaveBeenCalledWith(
				expect.objectContaining({
					filterTests: [
						expect.objectContaining({
							dateTest: [{ dateComparison: 'before', d: expect.stringMatching(/^\d+$/) }]
						})
					]
				})
			);
		});
	});
});

const setupCreateFilterModal = ({
	onConfirm = vi.fn()
}: {
	onConfirm?: () => void;
} = {}): ReturnType<typeof setupTest> =>
	setupTest(<CreateFilterModal onClose={vi.fn()} onConfirm={onConfirm} isIncoming />);
