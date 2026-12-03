import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rootPackagePath = path.join(rootDir, 'package.json');
const electronPackagePath = path.join(rootDir, 'electron', 'package.json');
const publicVersionPath = path.join(rootDir, 'public', 'version.json');

const rootPackage = JSON.parse(fs.readFileSync(rootPackagePath, 'utf8'));
const version = String(rootPackage.version || '').trim();
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  throw new Error(`Root package.json does not contain a valid app version: ${version || '(empty)'}`);
}

const electronPackage = JSON.parse(fs.readFileSync(electronPackagePath, 'utf8'));
if (electronPackage.version !== version) {
  electronPackage.version = version;
  fs.writeFileSync(electronPackagePath, `${JSON.stringify(electronPackage, null, 2)}\n`, 'utf8');
}

const publicVersion = JSON.parse(fs.readFileSync(publicVersionPath, 'utf8'));
if (publicVersion.version !== version) {
  publicVersion.version = version;
  fs.writeFileSync(publicVersionPath, `${JSON.stringify(publicVersion, null, 2)}\n`, 'utf8');
}

console.log(`Synchronized web, Electron, and Android version metadata to ${version}.`);
