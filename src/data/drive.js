/**
 * Google Drive. PDF의 진짜 저장소. (docs/앱-청사진.md 6.2절)
 *
 * 서버가 없으므로 브라우저가 직접 Drive API를 부른다. 토큰은 Google Identity Services의
 * 토큰 클라이언트로 받고, 1시간이면 만료된다. refresh token은 다루지 않는다.
 *
 * 범위는 drive.file 하나다. 이 앱이 만들었거나 사용자가 Picker로 고른 파일만 보인다.
 *
 * 토큰 받기는 팝업을 연다. 사용자가 단추를 누른 직후가 아니면 브라우저가 막을 수 있다.
 * 그래서 두 길을 둔다. 조용히 시도(interactive: false)해 보고, 안 되면 화면이
 * "드라이브 연결" 단추를 보이고 그 클릭에서 다시(interactive: true) 받는다.
 */

import { doc, getDoc, setDoc } from 'firebase/firestore';

import { getFirebase } from './firebase.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const TOKEN_KEY = 'paperwork.driveToken';
const ROOT_NAME = 'paperwork';
const PDF_NAME = 'pdf';

/** 토큰이 없고 조용히 받을 수도 없을 때. 화면이 이것을 보고 "드라이브 연결" 단추를 낸다. */
export class NeedsConnect extends Error {
  constructor(message = '드라이브 연결이 필요합니다.') {
    super(message);
    this.name = 'NeedsConnect';
  }
}

let hintEmail = null;
let token = loadToken();
let folders = null;

/** 로그인한 계정. 토큰 팝업에서 같은 계정을 먼저 고르게 한다. */
export function setDriveAccount(email) {
  hintEmail = email;
}

function loadToken() {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed.expiresAt > Date.now() + 60_000 ? parsed : null;
  } catch {
    return null;
  }
}

function storeToken(value) {
  token = value;
  try {
    if (value) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* 세션 저장소가 막혀 있으면 메모리에만 둔다 */
  }
}

export function isConnected() {
  return !!token && token.expiresAt > Date.now() + 60_000;
}

function gis() {
  return window.google?.accounts?.oauth2 ?? null;
}

/**
 * 토큰을 받는다. 있으면 그대로, 없으면 GIS에 요청한다.
 * interactive가 false면 팝업 없이(prompt: 'none') 시도하고, 안 되면 NeedsConnect를 던진다.
 */
export function requestToken({ interactive }) {
  if (isConnected()) return Promise.resolve(token.accessToken);

  const oauth2 = gis();
  if (!oauth2) {
    return Promise.reject(new Error('Google 스크립트가 아직 실리지 않았습니다. 잠시 뒤 다시 시도해 주세요.'));
  }

  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: import.meta.env.VITE_GOOGLE_CLIENT_ID,
      scope: SCOPE,
      hint: hintEmail ?? undefined,
      callback: (response) => {
        if (response.error) {
          reject(interactive ? new Error(`드라이브 연결 실패: ${response.error}`) : new NeedsConnect());
          return;
        }
        storeToken({
          accessToken: response.access_token,
          expiresAt: Date.now() + Number(response.expires_in ?? 3600) * 1000,
        });
        resolve(response.access_token);
      },
      error_callback: () => reject(interactive ? new Error('드라이브 연결 창이 닫혔거나 막혔습니다.') : new NeedsConnect()),
    });
    client.requestAccessToken({ prompt: interactive ? '' : 'none' });
  });
}

export function disconnect() {
  storeToken(null);
  folders = null;
}

/** Drive API 호출. 401이면 토큰을 버리고 조용히 한 번 다시 받아 재시도한다. */
async function call(url, options = {}, retry = true) {
  const accessToken = await requestToken({ interactive: false });
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.headers ?? {}), Authorization: `Bearer ${accessToken}` },
  });
  if (response.status === 401 && retry) {
    storeToken(null);
    return call(url, options, false);
  }
  if (!response.ok) {
    let detail = '';
    try { detail = (await response.json()).error?.message ?? ''; } catch { /* 본문이 없을 수 있다 */ }
    throw new Error(`Drive ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  return response;
}

async function findFolder(name, parentId) {
  const q = [
    `name = '${name.replace(/'/g, "\\'")}'`,
    "mimeType = 'application/vnd.google-apps.folder'",
    'trashed = false',
    `'${parentId}' in parents`,
  ].join(' and ');
  const url = `${API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1`;
  const data = await (await call(url)).json();
  return data.files?.[0]?.id ?? null;
}

async function createFolder(name, parentId) {
  const response = await call(`${API}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] }),
  });
  return (await response.json()).id;
}

async function folderExists(id) {
  try {
    const data = await (await call(`${API}/files/${id}?fields=id,trashed`)).json();
    return !data.trashed;
  } catch {
    return false;
  }
}

/**
 * `paperwork/pdf/` 폴더. 처음 한 번 만들고 Firestore settings/drive에 id를 적어 둔다.
 * 두 기기가 같은 폴더를 써야 하므로 브라우저가 아니라 Firestore에 둔다.
 */
export async function ensureFolders() {
  if (folders) return folders;
  const { db } = getFirebase();
  const ref = doc(db, 'settings', 'drive');
  const snapshot = await getDoc(ref);
  const saved = snapshot.exists() ? snapshot.data() : {};

  let rootId = saved.rootFolderId ?? null;
  let pdfId = saved.pdfFolderId ?? null;

  if (!rootId || !(await folderExists(rootId))) {
    rootId = (await findFolder(ROOT_NAME, 'root')) ?? (await createFolder(ROOT_NAME, 'root'));
    pdfId = null;
  }
  if (!pdfId || !(await folderExists(pdfId))) {
    pdfId = (await findFolder(PDF_NAME, rootId)) ?? (await createFolder(PDF_NAME, rootId));
  }

  if (rootId !== saved.rootFolderId || pdfId !== saved.pdfFolderId) {
    await setDoc(ref, { rootFolderId: rootId, pdfFolderId: pdfId, at: Date.now() }, { merge: true });
  }
  folders = { rootId, pdfId };
  return folders;
}

const FILE_FIELDS = 'id,name,size,md5Checksum,mimeType';

/** PDF를 `paperwork/pdf/`에 올린다. { id, name, size, md5Checksum, mimeType } */
export async function uploadPdf(file) {
  const { pdfId } = await ensureFolders();
  const boundary = `paperwork${Date.now()}`;
  const metadata = JSON.stringify({ name: file.name, mimeType: 'application/pdf', parents: [pdfId] });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
    `--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`,
    file,
    `\r\n--${boundary}--`,
  ]);
  const response = await call(`${UPLOAD}/files?uploadType=multipart&fields=${FILE_FIELDS}`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return normalizeMeta(await response.json());
}

export async function fileMeta(driveId) {
  const response = await call(`${API}/files/${driveId}?fields=${FILE_FIELDS}`);
  return normalizeMeta(await response.json());
}

function normalizeMeta(data) {
  return {
    id: data.id,
    name: data.name,
    size: Number(data.size ?? 0),
    checksum: data.md5Checksum ?? null,
    mimeType: data.mimeType ?? 'application/pdf',
  };
}

/** 파일 바이트. 큰 파일은 몇 초 걸린다. */
export async function downloadFile(driveId) {
  const response = await call(`${API}/files/${driveId}?alt=media`);
  return response.arrayBuffer();
}

function loadPicker() {
  return new Promise((resolve, reject) => {
    const gapi = window.gapi;
    if (!gapi) {
      reject(new Error('Google Picker 스크립트가 아직 실리지 않았습니다. 잠시 뒤 다시 시도해 주세요.'));
      return;
    }
    if (window.google?.picker) {
      resolve();
      return;
    }
    gapi.load('picker', { callback: resolve, onerror: () => reject(new Error('Picker를 불러오지 못했습니다.')) });
  });
}

/**
 * 드라이브에 이미 있는 PDF를 고른다. 고른 파일은 drive.file 범위에서 이 앱이 읽을 수 있게 된다.
 * 고르지 않고 닫으면 null.
 */
export async function pickPdf() {
  const apiKey = import.meta.env.VITE_GOOGLE_PICKER_API_KEY || import.meta.env.VITE_FIREBASE_API_KEY;
  const accessToken = await requestToken({ interactive: true });
  await loadPicker();
  const { picker } = window.google;

  return new Promise((resolve) => {
    const view = new picker.DocsView(picker.ViewId.DOCS).setMimeTypes('application/pdf').setIncludeFolders(true);
    const builder = new picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(accessToken)
      .setDeveloperKey(apiKey)
      .setLocale('ko')
      .setCallback((data) => {
        if (data.action === picker.Action.PICKED) {
          const file = data.docs?.[0];
          resolve(file ? { id: file.id, name: file.name } : null);
        } else if (data.action === picker.Action.CANCEL) {
          resolve(null);
        }
      });
    // drive.file 범위에서 고른 파일에 접근하려면 앱 id(프로젝트 번호)가 필요하다. Firebase의 messagingSenderId가 그 번호다.
    const appId = import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID;
    if (appId) builder.setAppId(appId);
    builder.build().setVisible(true);
  });
}
