/*
 * SPDX-FileCopyrightText: 2024 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import type { TFunction } from 'i18next';

import type { FilterActions } from 'types/filters';
import {
	findDefaultValue,
	firstRowTest,
	getButtonInfo,
	hasConditionToFillIn,
	mergeRowsByKind
} from 'views/settings/filters/parts/utils';

type OptionalFlag = {
	flagName?: string;
};
type ComplexType = {
	label: string;
	value: { actionFlag: Array<OptionalFlag> };
};
describe('Utils', () => {
	describe('findDefaultValue', () => {
		it('returns default value', () => {
			const items = [
				{ label: 'A', value: '1' },
				{ label: 'B', value: '2' }
			];
			expect(findDefaultValue(items, '1')).toBe(items[0]);
		});

		it('returns undefined when no match', () => {
			const items = [
				{ label: 'A', value: '1' },
				{ label: 'B', value: '2' }
			];
			expect(findDefaultValue(items, '3')).toBeUndefined();
		});

		it('returns match when complex object', () => {
			const items = [
				{ label: 'A', value: { test: 'a' } },
				{ label: 'B', value: { test: 'b' } }
			];
			expect(findDefaultValue(items, { test: 'a' })).toEqual({ label: 'A', value: { test: 'a' } });
		});

		it('returns undefined when no match and complex object', () => {
			const items = [
				{ label: 'A', value: { test: 'a' } },
				{ label: 'B', value: { test: 'b' } }
			];
			expect(findDefaultValue(items, { test: 'c' })).toBeUndefined();
		});

		it('returns undefined when target undefined', () => {
			const items = [
				{ label: 'A', value: { test: 'a' } },
				{ label: 'B', value: { test: 'b' } }
			];
			expect(findDefaultValue(items, undefined)).toBeUndefined();
		});

		// This test just documents the current behavior, but I don't think it's desired
		it('should return first option even when no exact match', () => {
			const options: Array<ComplexType> = [
				{ label: 'label 1', value: { actionFlag: [{ flagName: '1' }] } },
				{ label: 'label 2', value: { actionFlag: [{ flagName: '2' }] } }
			];
			expect(findDefaultValue(options, { actionFlag: [{}] })).toBe(options[0]);
		});
	});

	describe('mergeRowsByKind', () => {
		it('joins the rows of the same kind and keeps the others apart', () => {
			const rows = [
				{ headerTest: [{ header: 'subject', value: 'a' }] },
				{ bodyTest: [{ value: 'b' }] },
				{ headerTest: [{ header: 'subject', value: 'c' }], condition: 'anyof' }
			];
			expect(mergeRowsByKind(rows, 'condition')).toEqual({
				headerTest: [
					{ header: 'subject', value: 'a' },
					{ header: 'subject', value: 'c' }
				],
				bodyTest: [{ value: 'b' }]
			});
		});

		it('drops the row id when a kind is joined', () => {
			const rows = [
				{ actionTag: [{ tagName: 't1' }], id: '1' },
				{ actionTag: [{ tagName: 't2' }], id: '2' }
			];
			expect(mergeRowsByKind(rows, 'id')).toEqual({
				actionTag: [{ tagName: 't1' }, { tagName: 't2' }]
			});
		});
	});

	describe('firstRowTest', () => {
		it('returns the first test of the row, or undefined without tests', () => {
			expect(firstRowTest({ meTest: [{ header: 'to', negative: true }] })).toEqual({
				header: 'to',
				negative: true
			});
			expect(firstRowTest(undefined)).toBeUndefined();
		});
	});
	describe('hasConditionToFillIn', () => {
		it.each([
			['a size with a unit and no number', { sizeTest: [{ numberComparison: 'under', s: 'K' }] }],
			[
				'a date the picker could not read',
				{ dateTest: [{ dateComparison: 'before', d: 'Invalid date' }] }
			]
		])('is true for %s', (_, tests) => {
			expect(hasConditionToFillIn({ condition: 'anyof', ...tests })).toBe(true);
		});

		it.each([
			['a size with a unit', { sizeTest: [{ numberComparison: 'under', s: '10K' }] }],
			[
				'a date as the server returns it',
				{ dateTest: [{ dateComparison: 'before', d: 1796601600 }] }
			]
		])('is false for %s', (_, tests) => {
			expect(hasConditionToFillIn({ condition: 'anyof', ...tests })).toBe(false);
		});
	});

	describe('getButtonInfo', () => {
		const t = ((_key: string, defaultValue: string) => defaultValue) as unknown as TFunction;
		const REQUIRED = 'Fill in the required fields to create the filter';
		const filledTests = { condition: 'anyof', headerTest: [{ header: 'subject', value: 'x' }] };
		const markRead: FilterActions = [{ actionFlag: [{ flagName: 'read' }] }];

		it.each([
			['the filter name', '', filledTests, markRead],
			['a condition', 'My filter', { condition: 'anyof' }, markRead],
			['the tag', 'My filter', filledTests, [{ actionTag: [{ tagName: '' }] }]],
			[
				'the destination folder',
				'My filter',
				filledTests,
				[{ actionFileInto: [{ folderPath: '' }] }]
			],
			['the redirect address', 'My filter', filledTests, [{ actionRedirect: [{ a: '' }] }]]
		])('disables the button with the same message when %s is empty', (_, name, tests, actions) => {
			const info = getButtonInfo(
				name,
				{ filterActions: actions as FilterActions, filterTests: [tests] },
				t
			);
			expect(info).toEqual([true, REQUIRED]);
		});

		it('enables Create, or Save when editing, once every required field is filled in', () => {
			const filters = { filterActions: markRead, filterTests: [filledTests] };
			expect(getButtonInfo('My filter', filters, t)).toEqual([false, 'Create']);
			expect(getButtonInfo('My filter', filters, t, false)).toEqual([false, 'Save']);
		});
	});
});
