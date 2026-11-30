/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { getUserSettings } from '@zextras/carbonio-shell-ui';
import i18next, { type TFunction } from 'i18next';

import { getComposeErrorSnackbarProps, getUploadErrorMessage } from 'helpers/compose-errors';
import { withItalianFallback } from 'helpers/compose-errors-italian';

const setUserLocale = (locale: string): void => {
	vi.mocked(getUserSettings).mockReturnValue({
		prefs: { zimbraPrefLocale: locale }
	} as unknown as ReturnType<typeof getUserSettings>);
};

const createTranslate = async (
	translation: Record<string, unknown> = {},
	language = 'it'
): Promise<TFunction> => {
	const instance = i18next.createInstance();
	await instance.init({
		lng: language,
		fallbackLng: false,
		resources: { [language]: { translation } },
		interpolation: { escapeValue: false }
	});
	return instance.t;
};

describe('withItalianFallback', () => {
	afterEach(() => {
		vi.mocked(getUserSettings).mockReset();
	});

	it('uses the Italian text when the user speaks Italian and the key has no translation', async () => {
		setUserLocale('it');
		const t = withItalianFallback(await createTranslate());

		expect(t('error.network', 'Unable to reach the server')).toBe(
			'Impossibile raggiungere il server. Controlla la connessione e riprova'
		);
	});

	it('keeps the real translation when the key has one', async () => {
		setUserLocale('it');
		const t = withItalianFallback(
			await createTranslate({ error: { network: 'Server non raggiungibile' } })
		);

		expect(t('error.network', 'Unable to reach the server')).toBe('Server non raggiungibile');
	});

	it('uses the English default when the user does not speak Italian', async () => {
		setUserLocale('en');
		const t = withItalianFallback(await createTranslate({}, 'en'));

		expect(t('error.network', 'Unable to reach the server')).toBe('Unable to reach the server');
	});

	it('recognizes the regional variants of Italian', async () => {
		setUserLocale('it_CH');
		const t = withItalianFallback(await createTranslate());

		expect(t('error.permission_denied', 'No permission')).toBe(
			'Non hai i permessi per eseguire questa operazione'
		);
	});

	it('uses the English default for a key which has no Italian text', async () => {
		setUserLocale('it');
		const t = withItalianFallback(await createTranslate());

		expect(t('error.unknown_key', 'English default')).toBe('English default');
	});

	it.each([
		[
			1,
			"L'immagine non è stata aggiunta: il messaggio supererebbe la dimensione massima consentita (10 MB)"
		],
		[
			3,
			'Le immagini non sono state aggiunte: il messaggio supererebbe la dimensione massima consentita (10 MB)'
		]
	])(
		'chooses the singular or the plural Italian text according to the count (%d)',
		async (count, message) => {
			setUserLocale('it');
			const t = withItalianFallback(await createTranslate());

			expect(
				t('error.inline_images_exceed_max_size', {
					count,
					maxSize: '10 MB',
					defaultValue_one: 'The image was not added ({{maxSize}})',
					defaultValue_other: 'The images were not added ({{maxSize}})'
				})
			).toBe(message);
		}
	);

	it('replaces the interpolation variables in the Italian text', async () => {
		setUserLocale('it');
		const t = withItalianFallback(await createTranslate());

		expect(
			t('error.upload_file_too_large', {
				defaultValue: 'The file "{{filename}}" is too large',
				filename: 'report.pdf'
			})
		).toBe('Il file "report.pdf" è troppo grande per essere caricato');
	});
});

describe('error messages for an Italian user', () => {
	afterEach(() => {
		vi.mocked(getUserSettings).mockReset();
	});

	it('shows the Italian message for a server fault which has no translation yet', async () => {
		setUserLocale('it');
		const fault = { Fault: { Detail: { Error: { Code: 'mail.QUOTA_EXCEEDED' } } } };

		expect(getComposeErrorSnackbarProps(fault, await createTranslate()).message).toBe(
			'La tua casella ha superato la quota di spazio disponibile. Libera dello spazio e riprova'
		);
	});

	it('keeps the real Italian translation of the message about invalid recipients', async () => {
		setUserLocale('it');
		const fault = {
			Fault: {
				Detail: {
					Error: {
						Code: 'mail.SEND_ABORTED_ADDRESS_FAILURE',
						a: [{ n: 'invalid', _content: 'abc@demo.zextras.io' }]
					}
				}
			}
		};
		const translate = await createTranslate({
			error: { invalid_recipient: "L'indirizzo email {{invalidAddress}} non esiste o non è valido" }
		});

		expect(getComposeErrorSnackbarProps(fault, translate).message).toBe(
			"L'indirizzo email abc@demo.zextras.io non esiste o non è valido"
		);
	});

	it('names the file in the Italian message of a failed upload', async () => {
		setUserLocale('it');

		expect(
			getUploadErrorMessage('report.pdf', await createTranslate(), { uploadStatus: 403 })
		).toBe('Impossibile caricare il file "report.pdf": questo tipo di file non è consentito');
	});
});
