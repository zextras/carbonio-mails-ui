/*
 * SPDX-FileCopyrightText: 2021 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import React, {
	FC,
	ReactElement,
	useMemo,
	useContext,
	useCallback,
	useState,
	useEffect
} from 'react';

import { Container } from '@zextras/carbonio-design-system';
import type { TFunction } from 'i18next';

import type { FilterTestLists } from 'types/filters';
import { CreateFilterContext } from 'views/settings/filters/parts/create-filter-context';
import CustomSelect from 'views/settings/filters/parts/custom-select';
import {
	getFromOptions,
	getInOptions,
	getFolderOptions,
	findDefaultValue,
	firstRowTest,
	InOption
} from 'views/settings/filters/parts/utils';

type ComponentProps = {
	t: TFunction;
	activeIndex: number;
	defaultValue?: FilterTestLists;
};

type Sender = InOption['value'];

const AddressInCondition: FC<ComponentProps> = ({ t, activeIndex, defaultValue }): ReactElement => {
	const fromOptions = useMemo(() => getFromOptions(t), [t]);
	const inOptions = useMemo(() => getInOptions(t), [t]);
	const folderOptions = useMemo(() => getFolderOptions(t), [t]);

	const savedHeader = useMemo(() => {
		const test = firstRowTest(defaultValue);
		return test && 'header' in test ? test.header : undefined;
	}, [defaultValue]);

	const defaultFromOption = useMemo(
		// a saved header can be in any case ("from", "to,cc")
		() =>
			defaultValue ? findDefaultValue(fromOptions, savedHeader?.toUpperCase()) : fromOptions[0],
		[fromOptions, defaultValue, savedHeader]
	);

	const defaultInOption = useMemo(() => {
		const test = firstRowTest(defaultValue);
		if (test) {
			if (defaultValue?.meTest) {
				return test.negative ? inOptions[3] : inOptions[2];
			}
			return test.negative ? inOptions[1] : inOptions[0];
		}
		return inOptions[0];
	}, [inOptions, defaultValue]);

	const defaultFolderOption = useMemo(
		() => (defaultValue?.contactRankingTest ? folderOptions[1] : folderOptions[0]),
		[folderOptions, defaultValue]
	);

	// the selects start from the saved condition, so that changing one of them keeps the others
	const [header, setHeader] = useState<string>(defaultFromOption?.value ?? savedHeader ?? 'FROM');
	const [sender, setSender] = useState<Sender>(defaultInOption.value);
	const [type, setType] = useState<string>(defaultFolderOption.value);
	const [loadData, setLoadData] = useState(false);

	const { newFilters, setNewFilters } = useContext(CreateFilterContext);
	useEffect(() => {
		if (loadData) {
			const tmpFilters = newFilters.slice();
			const testKind = sender.key === 'myTest' ? 'meTest' : type;

			tmpFilters[activeIndex] = {
				...tmpFilters[activeIndex],
				filterTests: [
					{
						[testKind]: [{ header, ...(sender.value.negative ? { negative: true } : {}) }]
					}
				]
			};
			setNewFilters(tmpFilters);
			setLoadData(false);
		}
	}, [activeIndex, newFilters, setNewFilters, loadData, header, sender, type]);

	const handleFromChange = useCallback((arg: string) => {
		setHeader(arg);
		setLoadData(true);
	}, []);

	const handleSenderChange = useCallback((arg: Sender) => {
		setSender(arg);
		setLoadData(true);
	}, []);

	const handleTypeChange = useCallback((arg: string) => {
		setType(arg);
		setLoadData(true);
	}, []);

	const showFolderOption = sender.key !== 'myTest';

	return (
		<>
			<Container minWidth="20%" maxWidth="20%" padding={{ right: 'small' }}>
				<CustomSelect
					items={fromOptions}
					background="gray5"
					label=""
					onChange={handleFromChange}
					defaultSelection={defaultFromOption}
				/>
			</Container>
			<Container minWidth="20%" maxWidth="20%" padding={{ right: 'small' }}>
				<CustomSelect
					items={inOptions}
					background="gray5"
					label=""
					onChange={handleSenderChange}
					defaultSelection={defaultInOption}
				/>
			</Container>
			{showFolderOption && (
				<Container minWidth="20%" maxWidth="20%" padding={{ right: 'small' }}>
					<CustomSelect
						items={folderOptions}
						background="gray5"
						label=""
						onChange={handleTypeChange}
						defaultSelection={defaultFolderOption}
					/>
				</Container>
			)}
		</>
	);
};

export default AddressInCondition;
