/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { getUserSettings } from '@zextras/carbonio-shell-ui';
import type { TFunction, TOptions } from 'i18next';

/**
 * Italian text of the error messages of the composer (upload, draft save, send,
 * inline images). They are used only while the translation repository does not
 * provide a real Italian translation of the same key: as soon as it does, the
 * real one wins and the entry can be deleted from here. A message which depends on
 * a count has the text for the singular (`one`) and the plural (`other`).
 */
const ITALIAN_ERROR_MESSAGES: Record<string, string | { one: string; other: string }> = {
	'error.message_too_big':
		'Il messaggio è troppo grande: supera la dimensione massima consentita. Rimuovi alcuni allegati o immagini e riprova',
	'error.session_expired': "La sessione è scaduta. Effettua di nuovo l'accesso",
	'error.network': 'Impossibile raggiungere il server. Controlla la connessione e riprova',
	'error.unexpected_response':
		'Il server ha inviato una risposta inattesa. Riprova tra qualche istante',
	'error.mail_server_unreachable':
		'Il server di posta è temporaneamente non raggiungibile. Riprova tra qualche istante',
	'error.mailbox_busy': 'La casella è occupata. Riprova tra qualche istante',
	'error.mailbox_unavailable': 'La casella è temporaneamente non disponibile. Riprova più tardi',
	'error.resource_unreachable':
		"Un server necessario per completare l'operazione non è raggiungibile. Riprova più tardi",
	'error.permission_denied': 'Non hai i permessi per eseguire questa operazione',
	'error.quota_exceeded':
		'La tua casella ha superato la quota di spazio disponibile. Libera dello spazio e riprova',
	'error.quota_service_unavailable':
		'Il servizio di quota dello storage è temporaneamente non disponibile. Riprova tra qualche istante',
	'error.quota_update_failed':
		'Non è stato possibile aggiornare la bozza perché il servizio di quota dello storage ha restituito un errore. Riprova tra qualche istante',
	'error.send_failure':
		"Il server di posta non è riuscito a consegnare il messaggio. Riprova più tardi o contatta l'amministratore",
	'error.storage_unavailable':
		"Non è stato possibile salvare il messaggio a causa di un errore dello storage. Riprova più tardi o contatta l'amministratore",
	'error.storage_read_failure':
		"Non è stato possibile leggere il contenuto del messaggio dallo storage. Riprova più tardi o contatta l'amministratore",
	'error.draft_not_found':
		'La bozza o uno dei suoi allegati non esiste più. Potrebbe essere stata eliminata o spostata',
	'error.draft_immutable':
		'Questo messaggio non può più essere modificato: probabilmente è già stato inviato',
	'error.attachment_expired':
		'Un allegato non è più disponibile sul server. Rimuovilo e aggiungilo di nuovo',
	'error.attachment_expired_named':
		'L\'allegato "{{name}}" non è più disponibile sul server. Rimuovilo e aggiungilo di nuovo',
	'error.attachment_part_not_found': 'Un allegato non è più disponibile nel messaggio originale',
	'error.attachment_rejected': 'Un allegato è stato rifiutato dal controllo di sicurezza',
	'error.attachment_rejected_named':
		'L\'allegato "{{name}}" è stato rifiutato dal controllo di sicurezza',
	'error.attachment_scan_error':
		"Non è stato possibile controllare gli allegati con l'antivirus. Riprova più tardi",
	'error.attachment_too_large': 'Un allegato supera la dimensione massima consentita',
	'error.attachment_too_large_to_scan':
		"Un allegato è troppo grande per essere controllato dall'antivirus. Rimuovilo e riprova",
	'error.upload_file_too_large': 'Il file "{{filename}}" è troppo grande per essere caricato',
	'error.upload_file_type_not_allowed':
		'Impossibile caricare il file "{{filename}}": questo tipo di file non è consentito',
	'error.upload_server_unavailable':
		'Caricamento non riuscito per il file "{{filename}}" perché il server non è disponibile. Riprova più tardi',
	'error.upload_network_error':
		'Caricamento non riuscito per il file "{{filename}}": impossibile raggiungere il server. Controlla la connessione e riprova',
	'error.files_not_allowed': "Non sei autorizzato a usare Files. Contatta l'amministratore",
	'error.files_destination_not_found':
		'Impossibile caricare il file su Files: la cartella di destinazione non è disponibile',
	'error.files_upload_too_large':
		'Il file "{{filename}}" è troppo grande per essere caricato su Files',
	'error.files_quota_exceeded':
		'Lo spazio di archiviazione è esaurito. Libera dello spazio e riprova',
	'error.files_unavailable':
		'Il servizio Files è temporaneamente non disponibile. Riprova più tardi',
	'error.files_link_not_allowed':
		'Impossibile creare il link pubblico: il file non esiste più oppure non hai il permesso di condividerlo',
	'error.files_link_limit_exceeded':
		'È stato raggiunto il numero massimo di link pubblici per questo file',
	'error.inline_images_exceed_max_size': {
		one: "L'immagine non è stata aggiunta: il messaggio supererebbe la dimensione massima consentita ({{maxSize}})",
		other:
			'Le immagini non sono state aggiunte: il messaggio supererebbe la dimensione massima consentita ({{maxSize}})'
	}
};

const isItalianUser = (): boolean =>
	!!getUserSettings()?.prefs?.zimbraPrefLocale?.toString().toLowerCase().startsWith('it');

/**
 * Decorates a translation function so that, for the users whose language is
 * Italian, the messages which have no real translation fall back to the Italian
 * text defined in this module instead of the English default.
 * The real translations always take precedence: the Italian text is passed to
 * i18next as the default value, which is used only for a missing key.
 */
export const withItalianFallback = (t: TFunction): TFunction => {
	// The overloads of TFunction cannot express an optional options argument which is
	// forwarded as it is: this is the only signature the decorator needs from it
	const translate = t as unknown as (key: string, options?: TOptions | string) => string;

	return ((key: string, options?: TOptions | string): string => {
		const italianMessage = isItalianUser() ? ITALIAN_ERROR_MESSAGES[key] : undefined;
		if (!italianMessage) {
			return translate(key, options);
		}
		const interpolations = typeof options === 'object' ? options : {};
		const defaults =
			typeof italianMessage === 'string'
				? { defaultValue: italianMessage }
				: {
						defaultValue: italianMessage.other,
						defaultValue_one: italianMessage.one,
						defaultValue_other: italianMessage.other
					};
		return translate(key, { ...interpolations, ...defaults });
	}) as TFunction;
};
