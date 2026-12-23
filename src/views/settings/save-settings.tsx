/*
 * SPDX-FileCopyrightText: 2024 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { Identity, updateAccount, updateSettings } from '@zextras/carbonio-shell-ui';
import { ApiManager, legacyXmlSoapFetch } from '@zextras/carbonio-ui-soap-lib';
import { isArray, map } from 'lodash';

import { MAIL_APP_ID } from 'constants/index';
import { escapeXml } from 'helpers/xml';

type AccountSettings = {
	[key: string]: string | number | Array<string | number> | undefined;
};

type AccountSettingsPrefs = AccountSettings;
type AccountSettingsAttrs = AccountSettings;
type IdentityAttrs = AccountSettings;

type PropsMods = Record<string, { app: string; value: unknown }>;
type PrefsMods = Record<string, unknown> & AccountSettingsPrefs;
type AttrsMods = Record<string, unknown> & AccountSettingsAttrs;

type IdentityMods = {
	modifyList?: Record<string, { id: string; prefs: Partial<IdentityAttrs> }>;
	deleteList?: string[];
	createList?: { prefs: Partial<IdentityAttrs> }[];
};

interface Mods extends Record<string, Record<string, unknown> | undefined> {
	props?: PropsMods;
	prefs?: PrefsMods;
	attrs?: AttrsMods;
	identity?: IdentityMods;
}

export type SaveSettingsResponse = {
	CreateIdentityResponse?: {
		identity: [Identity];
	}[];
};

function getRequestForProps(props: PropsMods | undefined, appId: string): string {
	return props
		? `<ModifyPropertiesRequest xmlns="urn:zimbraAccount">${map(
				props,
				(prop, key) =>
					`<prop name="${escapeXml(key)}" zimlet="${escapeXml(prop.app ?? appId)}">${escapeXml(String(prop.value))}</prop>`
			)}</ModifyPropertiesRequest>`
		: '';
}

function getRequestForPrefs(prefs: PrefsMods | undefined): string {
	return prefs
		? `<ModifyPrefsRequest xmlns="urn:zimbraAccount">${map(
				prefs,
				(value, key) => `<pref name="${escapeXml(key)}">${escapeXml(String(value))}</pref>`
			).join('')}</ModifyPrefsRequest>`
		: '';
}

function getRequestForAmavisSendersListAttrs(attrs: AttrsMods | undefined): string {
	return attrs?.amavisWhitelistSender || attrs?.amavisBlacklistSender
		? `<ModifyWhiteBlackListRequest xmlns="urn:zimbraAccount">${
				attrs?.amavisWhitelistSender && isArray(attrs?.amavisWhitelistSender)
					? `<whiteList>${attrs?.amavisWhitelistSender
							.map((email) => `<addr>${escapeXml(email)}</addr>`)
							.join('')}</whiteList>`
					: ''
			}${
				attrs?.amavisBlacklistSender && isArray(attrs?.amavisBlacklistSender)
					? `<blackList>${attrs?.amavisBlacklistSender
							.map((email) => `<addr>${escapeXml(email)}</addr>`)
							.join('')}</blackList>`
					: ''
			}</ModifyWhiteBlackListRequest>`
		: '';
}

function getRequestForIdentities(identity: IdentityMods | undefined): string {
	return `${
		identity?.modifyList
			? map(
					identity.modifyList,
					(item) =>
						`<ModifyIdentityRequest xmlns="urn:zimbraAccount" requestId="0"><identity id="${escapeXml(
							item.id
						)}">${map(
							item.prefs,
							(value, key) => `<a name="${escapeXml(key)}">${escapeXml(String(value))}</a>`
						).join('')}</identity></ModifyIdentityRequest>`
				).join('')
			: ''
	}`;
}

export const saveSettings = (
	mods: Mods,
	appId = MAIL_APP_ID
): Promise<{
	CreateIdentityResponse?: {
		identity: [Identity];
	}[];
}> =>
	legacyXmlSoapFetch<string, SaveSettingsResponse>(
		'Batch',
		`<BatchRequest xmlns="urn:zimbra" onerror="stop">
				${getRequestForProps(mods.props, appId)}
                ${getRequestForPrefs(mods.prefs)}   
				${getRequestForAmavisSendersListAttrs(mods.attrs)}
				${getRequestForIdentities(mods.identity)}
		</BatchRequest>`
	).then((resp) => {
		updateSettings(mods);
		if (mods.identity) {
			const identities = {
				identitiesMods: mods.identity,
				newIdentities: resp.CreateIdentityResponse?.map((item) => item?.identity[0]) ?? []
			};
			updateAccount({ identities });
		}

		if (mods.prefs?.zimbraPrefMailPollingInterval !== undefined) {
			ApiManager.getApiManager().setPollingPreference(
				mods.prefs?.zimbraPrefMailPollingInterval as string
			);
		}

		return resp;
	});
