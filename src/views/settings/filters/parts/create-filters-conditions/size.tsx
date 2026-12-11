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
	useState,
	useEffect,
	useCallback
} from 'react';

import { Input, Container } from '@zextras/carbonio-design-system';
import type { TFunction } from 'i18next';
import { includes } from 'lodash';

import type { FilterTestLists } from 'types/filters';
import { CreateFilterContext } from 'views/settings/filters/parts/create-filter-context';
import CustomSelect from 'views/settings/filters/parts/custom-select';
import {
	getSizeOptions,
	getSizeUnit,
	findDefaultValue,
	DEFAULT_SIZE,
	DEFAULT_SIZE_UNIT
} from 'views/settings/filters/parts/utils';

type ComponentProps = {
	t: TFunction;
	activeIndex: number;
	defaultValue?: FilterTestLists;
};

const splitSize = (s: string): { size: string; unit: string } => {
	const unit = s.slice(-1);
	return includes(['M', 'G', 'K'], unit) ? { size: s.slice(0, -1), unit } : { size: s, unit: '' };
};

const SizeCondition: FC<ComponentProps> = ({ t, activeIndex, defaultValue }): ReactElement => {
	const sizeOptions = useMemo(() => getSizeOptions(t), [t]);
	const sizeUnitsOptions = useMemo(() => getSizeUnit(t), [t]);
	// a new row, or a saved one without a number, starts as 1 MB
	const [initial] = useState(() => {
		const saved = splitSize(defaultValue?.sizeTest?.[0]?.s ?? '');
		return /\d/.test(saved.size)
			? { ...saved, fromSaved: true }
			: { size: DEFAULT_SIZE, unit: DEFAULT_SIZE_UNIT, fromSaved: false };
	});
	const [query, setQuery] = useState<{ numberComparison: string; negative?: string }>(() => ({
		numberComparison: defaultValue?.sizeTest?.[0]?.numberComparison ?? 'under',
		...(defaultValue?.sizeTest?.[0]?.negative ? { negative: '1' } : {})
	}));
	const [sizeUnit, setSizeUnit] = useState(initial.unit);
	const [size, setSize] = useState(initial.size);
	// the field never stays empty: leaving it empty brings back the last number typed
	const [lastSize, setLastSize] = useState(initial.size);
	// a saved size without a number is replaced by the default: the rule gets it too
	const [loadData, setLoadData] = useState(!!defaultValue && !initial.fromSaved);
	const { newFilters, setNewFilters } = useContext(CreateFilterContext);

	useEffect(() => {
		if (loadData) {
			const tmpFilters = newFilters.slice();
			tmpFilters[activeIndex] = {
				...tmpFilters[activeIndex],
				filterTests: [
					{
						sizeTest: [{ ...query, s: `${size}${sizeUnit}` }]
					}
				]
			};

			setNewFilters(tmpFilters);
			setLoadData(false);
		}
	}, [activeIndex, newFilters, setNewFilters, loadData, query, size, sizeUnit]);

	const handleQueryChange = useCallback((arg: { numberComparison: string }) => {
		setQuery(arg);
		setLoadData(true);
	}, []);

	const handleSizeUnitChange = useCallback((arg: string) => {
		setSizeUnit(arg);
		setLoadData(true);
	}, []);

	const handleSizeChange = useCallback((ev: React.ChangeEvent<HTMLInputElement>) => {
		setSize(ev.target.value);
		if (/\d/.test(ev.target.value)) setLastSize(ev.target.value);
		setLoadData(true);
	}, []);

	const handleSizeBlur = useCallback(() => {
		if (!/\d/.test(size)) {
			setSize(lastSize);
			setLoadData(true);
		}
	}, [lastSize, size]);

	const defaultSizeOption = useMemo(
		() =>
			defaultValue
				? findDefaultValue(
						sizeOptions,
						defaultValue?.sizeTest?.[0]?.negative
							? { numberComparison: defaultValue?.sizeTest?.[0]?.numberComparison, negative: '1' }
							: { numberComparison: defaultValue?.sizeTest?.[0]?.numberComparison }
					)
				: sizeOptions[0],
		[defaultValue, sizeOptions]
	);
	const defaultSizeUnitOption = useMemo(
		() => findDefaultValue(sizeUnitsOptions, initial.unit),
		[initial.unit, sizeUnitsOptions]
	);

	return (
		<>
			<Container minWidth="20%" maxWidth="20%" padding={{ right: 'small' }}>
				<CustomSelect
					items={sizeOptions}
					background="gray5"
					label=""
					onChange={handleQueryChange}
					defaultSelection={defaultSizeOption}
				/>
			</Container>
			<Container minWidth="20%" maxWidth="20%" padding={{ right: 'small' }}>
				<Input
					type="number"
					label={t('label.size', 'Size')}
					onChange={handleSizeChange}
					onBlur={handleSizeBlur}
					value={size}
					backgroundColor="gray5"
				/>
			</Container>
			<Container minWidth="20%" maxWidth="20%" padding={{ right: 'small' }}>
				<CustomSelect
					items={sizeUnitsOptions}
					background="gray5"
					label=""
					onChange={handleSizeUnitChange}
					defaultSelection={defaultSizeUnitOption}
				/>
			</Container>
		</>
	);
};

export default SizeCondition;
