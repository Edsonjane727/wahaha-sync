const { google } = require('googleapis');
const { Client } = require('@notionhq/client');
const fs = require('fs');
const path = require('path');

const NOTION_KEY = process.env.NOTION_KEY;
const NOTION_DB = process.env.NOTION_DB;
const SHEET_ID = '1_e4gzrRqm_a7FI7VfGsq2lUOLrtqc_Bh';
const GOOGLE_JSON = JSON.parse(process.env.GOOGLE_JSON);

const notion = new Client({ auth: NOTION_KEY });
const sheets = google.sheets('v4');
const people = google.people('v1');

async function getAuth() {
  const auth = new google.auth.GoogleAuth({
    credentials: GOOGLE_JSON,
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly', 'https://www.googleapis.com/auth/contacts']
  });
  return auth;
}

async function getSheetData(auth) {
  const res = await sheets.spreadsheets.values.get({
    auth,
    spreadsheetId: SHEET_ID,
    range: 'Sheet1!A2:D'
  });
  return res.data.values || [];
}

async function syncToNotion(rows) {
  for (const row of rows) {
    const [phone, name, memberId] = row;
    if (!phone || !name || !memberId) continue;

    const existing = await notion.databases.query({
      database_id: NOTION_DB,
      filter: { property: 'Member ID', rich_text: { equals: memberId } }
    });

    const properties = {
      'Name': { title: [{ text: { content: name } }] },
      'Phone': { phone_number: phone },
      'Member ID': { rich_text: [{ text: { content: memberId } }] }
    };

    if (existing.results.length > 0) {
      const pageId = existing.results[0].id;
      await notion.pages.update({ page_id: pageId, properties });
    } else {
      await notion.pages.create({
        parent: { database_id: NOTION_DB },
        properties
      });
    }
  }
}

async function syncToGoogleContacts(auth, rows) {
  for (const row of rows) {
    const [phone, name, memberId] = row;
    if (!phone || !name) continue;

    await people.people.createContact({
      auth,
      requestBody: {
        names: [{ givenName: name }],
        phoneNumbers: [{ value: phone }],
        memberships: [{ contactGroupMembership: { contactGroupResourceName: 'contactGroups/myContacts' } }],
        userDefined: [{ key: 'Member ID', value: memberId }]
      }
    }).catch(() => {}); // Ignore duplicates
  }
}

exports.handler = async () => {
  try {
    const auth = await getAuth();
    const rows = await getSheetData(auth);
    await syncToNotion(rows);
    await syncToGoogleContacts(auth, rows);
    return { statusCode: 200, body: 'Sync completed!' };
  } catch (error) {
    console.error(error);
    return { statusCode: 500, body: error.toString() };
  }
};
