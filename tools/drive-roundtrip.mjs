// Coder harness: real Google Drive round trip for Photo Vault 96.
// Run ONLY with a test account token supplied by Sultan:
//   PV96_DRIVE_TOKEN=<oauth access token> node tools/drive-roundtrip.mjs
// Uploads one random-name encrypted blob to appDataFolder, lists,
// downloads, byte-compares, deletes, and confirms it is gone.
// No real photo is used; the payload is random bytes with a PV96 magic.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createDriveSync } = require('../public/drive-sync.js');

const token = process.env.PV96_DRIVE_TOKEN;
if (!token) {
  console.error('PV96_DRIVE_TOKEN is not set. Sultan: connect storage in the app with the test account, then supply its access token to this coder harness. Nothing was uploaded.');
  process.exit(2);
}
const drive = createDriveSync({ accessToken: token });
const name = `${crypto.randomUUID()}.pv96`;
const payload = new Uint8Array(1024 * 1024 + 123);
crypto.getRandomValues(payload);
payload.set([0x50, 0x56, 0x39, 0x36], 0); // PV96 magic
const uploaded = await drive.uploadBlobResumable(name, new Blob([payload]), { chunkBytes: 256 * 1024 });
console.log('uploaded', uploaded.id, name);
const listed = await drive.listBlobs();
if (!listed.some(f => f.id === uploaded.id && f.name === name)) throw new Error('uploaded blob not listed');
const downloaded = new Uint8Array(await drive.downloadBlob(uploaded.id));
if (downloaded.length !== payload.length || downloaded.some((b, i) => b !== payload[i])) throw new Error('downloaded bytes differ');
console.log('download byte-identical', downloaded.length);
await drive.deleteBlob(uploaded.id);
const after = await drive.listBlobs();
if (after.some(f => f.id === uploaded.id)) throw new Error('blob still listed after delete');
console.log('deleted and confirmed gone. Drive round trip PASS');
