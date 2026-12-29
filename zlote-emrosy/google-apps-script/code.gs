
/**
 * ZŁOTE EMROSY 2026
 * Google Sheets — synchronizacja głosów
 *
 * Dane przychodzą z Supabase przez żądanie POST.
 * Dostęp zabezpieczony sekretem WEBHOOK_SECRET.
 */

const CONFIG = {
  SPREADSHEET_ID: 'WPISZ_ID_ARCUSZA',
  WEBHOOK_SECRET: 'WPISZ_TUTAJ_DLUGI_LOSOWY_SEKRET',
  SHEET_NAME: 'Głosy'
};

/**
 * Główna funkcja odbierająca dane z Supabase.
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return response({
        success: false,
        message: 'Brak danych.'
      });
    }

    const payload = JSON.parse(e.postData.contents);

    // Weryfikacja sekretu
    if (payload.secret !== CONFIG.WEBHOOK_SECRET) {
      return response({
        success: false,
        message: 'Nieprawidłowy sekret.'
      });
    }

    // Sprawdzenie konfiguracji
    if (
      !CONFIG.SPREADSHEET_ID ||
      CONFIG.SPREADSHEET_ID === 'WPISZ_ID_ARCUSZA'
    ) {
      throw new Error('Nie ustawiono SPREADSHEET_ID.');
    }

    const spreadsheet = SpreadsheetApp.openById(
      CONFIG.SPREADSHEET_ID
    );

    let sheet = spreadsheet.getSheetByName(
      CONFIG.SHEET_NAME
    );

    if (!sheet) {
      sheet = spreadsheet.insertSheet(CONFIG.SHEET_NAME);
    }

    // Nagłówki
    const headers = [
      'Data',
      'Discord ID',
      'Nick Discord',
      'Kategoria ID',
      'Kategoria',
      'Nominowany ID',
      'Nominowany'
    ];

    if (sheet.getLastRow() === 0) {
      sheet.appendRow(headers);
      sheet.setFrozenRows(1);
    }

    const user = payload.user || {};
    const votes = payload.votes || [];

    if (!Array.isArray(votes) || votes.length === 0) {
      return response({
        success: false,
        message: 'Brak głosów do zapisania.'
      });
    }

    const timestamp = new Date();

    const rows = votes.map(vote => [
      timestamp,
      user.discord_id || '',
      user.username || '',
      vote.category_id || '',
      vote.category_name || '',
      vote.nominee_id || '',
      vote.nominee_name || ''
    ]);

    // Zapis całej paczki jednym działaniem
    const startRow = sheet.getLastRow() + 1;

    sheet
      .getRange(startRow, 1, rows.length, headers.length)
      .setValues(rows);

    return response({
      success: true,
      message: 'Głosy zapisane.',
      count: rows.length
    });

  } catch (error) {
    return response({
      success: false,
      message: error.message
    });
  }
}

/**
 * Odpowiedź JSON.
 */
function response(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Test połączenia z arkuszem.
 * Uruchom ręcznie w Apps Script.
 */
function testConnection() {
  const spreadsheet = SpreadsheetApp.openById(
    CONFIG.SPREADSHEET_ID
  );

  Logger.log('Połączono z arkuszem: ' + spreadsheet.getName());
}
